import type { Aggregation, CellValue, ColumnType } from './types.js';
import { compareValues, toNumber } from './values.js';

export interface GroupNode {
  /** Unique path, e.g. `region=Europe/country=France`. Used for expand/collapse state. */
  key: string;
  columnId: string;
  value: CellValue;
  depth: number;
  /** Data row indices in this group, in sorted order. */
  rows: number[];
  /** Subgroups, or null at the innermost grouping level. */
  children: GroupNode[] | null;
}

export interface GroupLevel {
  columnId: string;
  values: readonly CellValue[];
  type: ColumnType;
  desc: boolean;
}

const valueKey = (v: CellValue) =>
  v instanceof Date ? String(v.getTime()) : v === null || v === undefined ? '' : String(v);

/**
 * Groups sorted row indices level by level. Rows keep their sorted order inside each group;
 * groups are ordered by their value (descending if that column is sorted descending).
 */
export function buildGroups(
  indices: readonly number[],
  levels: readonly GroupLevel[],
  depth = 0,
  parentKey = '',
): GroupNode[] {
  const level = levels[depth];
  if (!level) return [];

  const byKey = new Map<string, { value: CellValue; rows: number[] }>();
  for (const i of indices) {
    const value = level.values[i];
    const k = valueKey(value);
    let group = byKey.get(k);
    if (!group) {
      group = { value, rows: [] };
      byKey.set(k, group);
    }
    group.rows.push(i);
  }

  const groups = [...byKey.entries()].map(([k, { value, rows }]): GroupNode => {
    const key = `${parentKey}${parentKey ? '/' : ''}${level.columnId}=${k}`;
    return {
      key,
      columnId: level.columnId,
      value,
      depth,
      rows,
      children: depth + 1 < levels.length ? buildGroups(rows, levels, depth + 1, key) : null,
    };
  });

  groups.sort((a, b) => {
    const c = compareValues(a.value, b.value, level.type);
    // Empty groups stay last in either direction.
    const aEmpty = a.value === null || a.value === undefined || a.value === '';
    const bEmpty = b.value === null || b.value === undefined || b.value === '';
    if (aEmpty !== bEmpty) return aEmpty ? 1 : -1;
    return level.desc ? -c : c;
  });
  return groups;
}

/** A visible row: a data row index, or a group header. */
export type FlatRow = number | GroupNode;

/** Turns the group tree into the visible row list, skipping the contents of collapsed groups. */
export function flattenGroups(
  groups: readonly GroupNode[],
  collapsed: ReadonlySet<string>,
): FlatRow[] {
  const out: FlatRow[] = [];
  const walk = (nodes: readonly GroupNode[]) => {
    for (const node of nodes) {
      out.push(node);
      if (collapsed.has(node.key)) continue;
      if (node.children) walk(node.children);
      else for (const i of node.rows) out.push(i);
    }
  };
  walk(groups);
  return out;
}

export function allGroupKeys(groups: readonly GroupNode[]): string[] {
  const keys: string[] = [];
  const walk = (nodes: readonly GroupNode[]) => {
    for (const node of nodes) {
      keys.push(node.key);
      if (node.children) walk(node.children);
    }
  };
  walk(groups);
  return keys;
}

export function aggregate(
  kind: Aggregation,
  rows: readonly number[],
  values: readonly CellValue[],
  type: ColumnType,
): CellValue {
  if (kind === 'count') return rows.length;

  let sum = 0;
  let count = 0;
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const i of rows) {
    const n = toNumber(values[i]);
    if (Number.isNaN(n)) continue;
    sum += n;
    count++;
    if (n < min) min = n;
    if (n > max) max = n;
  }
  if (count === 0) return null;

  const result = kind === 'sum' ? sum : kind === 'avg' ? sum / count : kind === 'min' ? min : max;
  return type === 'date' && (kind === 'min' || kind === 'max') ? new Date(result) : result;
}
