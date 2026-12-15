import type { CellValue, ColumnType } from './types.js';
import { compareText, toNumber } from './values.js';

/** Integer rank per data row (NaN for empty values), plus how many distinct ranks there are. */
export interface SortKeys {
  ranks: Float64Array;
  size: number;
}

const SIMPLE_TEXT = /^[A-Za-z0-9 ]*$/;

/**
 * Sort key that orders letters/digits/spaces the same way as the collator
 * (case-insensitive, numbers compared by value), using fast native string comparison.
 */
export function naturalKey(value: string): string {
  const lower = value.toLowerCase();
  if (!HAS_DIGIT.test(lower)) return lower;
  return lower.replace(/\d+/g, (digits) => digits.replace(/^0+(?=\d)/, '').padStart(20, '0'));
}

const HAS_DIGIT = /\d/;

/** Text cells → integer ranks for low-cardinality columns: rank each distinct value once. */
function rankDistinctText(values: readonly CellValue[], simple: boolean): SortKeys {
  const distinct = new Map<string, number>();
  for (const v of values) {
    if (v !== null && v !== undefined && v !== '') distinct.set(String(v), 0);
  }
  const strings = [...distinct.keys()];
  if (simple) {
    const keys = strings.map(naturalKey);
    const order = strings.map((_, i) => i);
    order.sort((a, b) => (keys[a]! < keys[b]! ? -1 : keys[a]! > keys[b]! ? 1 : 0));
    order.forEach((i, rank) => distinct.set(strings[i]!, rank));
  } else {
    strings.sort(compareText).forEach((s, rank) => distinct.set(s, rank));
  }

  const ranks = new Float64Array(values.length);
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    ranks[i] = v === null || v === undefined || v === '' ? Number.NaN : distinct.get(String(v))!;
  }
  return { ranks, size: distinct.size };
}

/**
 * Text cells → integer ranks for high-cardinality columns (e.g. names). Skips the Map of distinct
 * values: hashing ~1M fresh strings costs more than sorting rows by natural key directly.
 */
function rankRowsText(values: readonly CellValue[]): SortKeys {
  const ranks = new Float64Array(values.length).fill(Number.NaN);
  const keys = new Array<string>(values.length);
  const order: number[] = [];
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v === null || v === undefined || v === '') continue;
    keys[i] = naturalKey(String(v));
    order.push(i);
  }
  order.sort((a, b) => (keys[a]! < keys[b]! ? -1 : keys[a]! > keys[b]! ? 1 : a - b));

  let rank = -1;
  let previous: string | undefined;
  for (const i of order) {
    if (keys[i] !== previous) {
      rank++;
      previous = keys[i];
    }
    ranks[i] = rank;
  }
  return { ranks, size: rank + 1 };
}

/** Estimates whether most values are distinct, from a sample. */
function mostlyDistinct(values: readonly CellValue[]): boolean {
  const sample = new Set<CellValue>();
  const step = Math.max(1, Math.floor(values.length / 1000));
  let seen = 0;
  for (let i = 0; i < values.length; i += step, seen++) sample.add(values[i]);
  return seen > 100 && sample.size / seen > 0.5;
}

/**
 * Converts a column into integer ranks, one per data row; equal values share a rank.
 *
 * Text is compared once per distinct value instead of once per row comparison, which matters
 * for columns like "country". Numbers, dates and booleans are ranked with native typed-array
 * sorting. Ranks let sortIndices pack keys into numbers and sort without a JS comparator.
 */
export function sortKeys(values: readonly CellValue[], type: ColumnType): SortKeys {
  if (type === 'text') {
    const simple = values.every(
      (v) =>
        v === null || v === undefined || (SIMPLE_TEXT.test(String(v)) && String(v).length < 200),
    );
    return simple && mostlyDistinct(values)
      ? rankRowsText(values)
      : rankDistinctText(values, simple);
  }

  const ranks = new Float64Array(values.length);

  const numbers = new Float64Array(values.length);
  let present = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    const n = v === null || v === undefined ? Number.NaN : toNumber(v);
    numbers[i] = n;
    if (!Number.isNaN(n)) present++;
  }

  // Sorted unique values (native numeric sort, no comparator).
  const sorted = new Float64Array(present);
  let k = 0;
  for (const n of numbers) if (!Number.isNaN(n)) sorted[k++] = n;
  sorted.sort();
  let unique = 0;
  for (let i = 0; i < sorted.length; i++) {
    if (i === 0 || sorted[i] !== sorted[unique - 1]) sorted[unique++] = sorted[i]!;
  }
  const rankOf = new Map<number, number>();
  for (let i = 0; i < unique; i++) rankOf.set(sorted[i]!, i);

  for (let i = 0; i < numbers.length; i++) {
    const n = numbers[i]!;
    ranks[i] = Number.isNaN(n) ? Number.NaN : rankOf.get(n)!;
  }
  return { ranks, size: unique };
}

export interface SortSpec {
  keys: SortKeys;
  desc: boolean;
}

/**
 * Sorts row indices by one or more columns. Stable (ties keep data order); empty values always
 * go last, in either direction.
 *
 * Fast path: each row's ranks and its index are packed into one float64
 * (`((r1 · n2 + r2) · …) · 2^b + index`) and sorted with the native TypedArray sort, with no
 * JS comparator calls. Falls back to a comparator when the packed key would exceed 2^53.
 */
export function sortIndices(indices: readonly number[], specs: readonly SortSpec[]): number[] {
  if (specs.length === 0) return indices.slice();

  const maxIndex = indices.reduce((max, i) => (i > max ? i : max), 0);
  const indexSpace = 2 ** Math.ceil(Math.log2(maxIndex + 2));
  // Each column needs size + 1 slots: one per rank plus one for "empty" (sorted last).
  const keySpace = specs.reduce((product, s) => product * (s.keys.size + 1), 1);

  if (keySpace * indexSpace <= Number.MAX_SAFE_INTEGER) {
    const packed = new Float64Array(indices.length);
    for (let j = 0; j < indices.length; j++) {
      const i = indices[j]!;
      let key = 0;
      for (const { keys, desc } of specs) {
        const r = keys.ranks[i]!;
        const slot = Number.isNaN(r) ? keys.size : desc ? keys.size - 1 - r : r;
        key = key * (keys.size + 1) + slot;
      }
      packed[j] = key * indexSpace + i;
    }
    packed.sort();
    const out = new Array<number>(packed.length);
    for (let j = 0; j < packed.length; j++) out[j] = packed[j]! % indexSpace;
    return out;
  }

  const out = indices.slice();
  out.sort((a, b) => {
    for (const { keys, desc } of specs) {
      const ka = keys.ranks[a]!;
      const kb = keys.ranks[b]!;
      const aEmpty = Number.isNaN(ka);
      const bEmpty = Number.isNaN(kb);
      if (aEmpty || bEmpty) {
        if (aEmpty !== bEmpty) return aEmpty ? 1 : -1;
        continue;
      }
      if (ka !== kb) return desc ? kb - ka : ka - kb;
    }
    return a - b;
  });
  return out;
}
