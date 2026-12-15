import type { CellValue, ColumnDef } from './types.js';
import { toNumber } from './values.js';

export type CompiledFilter = { test: (value: CellValue) => boolean } | { error: string };

const RANGE = /^(-?[\d.,]+|\d{4}-\d{2}-\d{2})\s*\.\.\s*(-?[\d.,]+|\d{4}-\d{2}-\d{2})$/;
const COMPARISON = /^(>=|<=|>|<|=)?\s*(-?[\d.,]+|\d{4}-\d{2}-\d{2})$/;

function parseOperand(text: string, isDate: boolean): number {
  if (isDate) {
    const t = new Date(`${text}T00:00:00`).getTime();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(t)) return Number.NaN;
    return t;
  }
  return Number(text.replace(/,/g, ''));
}

const DAY = 24 * 60 * 60 * 1000;

/**
 * Compiles a column's filter text once, so filtering a million rows is one cheap call per row.
 *
 * - text: case-insensitive "contains" (or exact match when the column has filterOptions)
 * - number / date: `>100`, `<=5`, `10..20`, `=7` or `7` (dates as YYYY-MM-DD)
 * - boolean: yes / no
 *
 * Returns null when the filter is empty.
 */
export function compileFilter<T>(column: ColumnDef<T>, raw: string): CompiledFilter | null {
  const text = raw.trim();
  if (text === '') return null;
  const type = column.type ?? 'text';

  if (column.filterOptions) {
    const wanted = text.toLowerCase();
    return { test: (v) => v !== null && v !== undefined && String(v).toLowerCase() === wanted };
  }

  if (type === 'text') {
    const needle = text.toLowerCase();
    return {
      test: (v) => v !== null && v !== undefined && String(v).toLowerCase().includes(needle),
    };
  }

  if (type === 'boolean') {
    const t = text.toLowerCase();
    if (['yes', 'true', 'y', '1'].includes(t)) return { test: (v) => v === true };
    if (['no', 'false', 'n', '0'].includes(t)) return { test: (v) => v === false };
    return { error: 'Use yes or no' };
  }

  const isDate = type === 'date';
  const example = isDate ? '>2026-01-01 or 2026-01-01..2026-03-31' : '>100, <=5 or 10..20';

  const range = RANGE.exec(text);
  if (range) {
    const min = parseOperand(range[1]!, isDate);
    // A date range includes its whole last day.
    const max = parseOperand(range[2]!, isDate) + (isDate ? DAY - 1 : 0);
    if (Number.isNaN(min) || Number.isNaN(max)) return { error: `Try ${example}` };
    return {
      test: (v) => {
        const n = toNumber(v);
        return n >= min && n <= max;
      },
    };
  }

  const cmp = COMPARISON.exec(text);
  if (!cmp) return { error: `Try ${example}` };
  const operand = parseOperand(cmp[2]!, isDate);
  if (Number.isNaN(operand)) return { error: `Try ${example}` };

  switch (cmp[1] ?? '=') {
    case '>':
      return { test: (v) => toNumber(v) > (isDate ? operand + DAY - 1 : operand) };
    case '>=':
      return { test: (v) => toNumber(v) >= operand };
    case '<':
      return { test: (v) => toNumber(v) < operand };
    case '<=':
      return { test: (v) => toNumber(v) <= (isDate ? operand + DAY - 1 : operand) };
    default:
      // For dates, "=" matches the whole day.
      return isDate
        ? {
            test: (v) => {
              const n = toNumber(v);
              return n >= operand && n < operand + DAY;
            },
          }
        : { test: (v) => toNumber(v) === operand };
  }
}

/** Returns the indices of rows that pass every filter, in data order. */
export function filterIndices(
  rowCount: number,
  filters: ReadonlyArray<{ values: readonly CellValue[]; test: (value: CellValue) => boolean }>,
): number[] {
  const out: number[] = [];
  outer: for (let i = 0; i < rowCount; i++) {
    for (const f of filters) {
      if (!f.test(f.values[i])) continue outer;
    }
    out.push(i);
  }
  return out;
}
