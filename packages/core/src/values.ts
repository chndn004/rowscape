import type { CellValue, ColumnDef, ColumnType } from './types.js';

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function toNumber(value: CellValue): number {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  return Number.NaN;
}

/** Orders values of one type; null/undefined/NaN always sort last. */
export function compareValues(a: CellValue, b: CellValue, type: ColumnType): number {
  const aEmpty = a === null || a === undefined || (typeof a === 'number' && Number.isNaN(a));
  const bEmpty = b === null || b === undefined || (typeof b === 'number' && Number.isNaN(b));
  if (aEmpty || bEmpty) return aEmpty === bEmpty ? 0 : aEmpty ? 1 : -1;
  if (type === 'text') return collator.compare(String(a), String(b));
  return toNumber(a) - toNumber(b);
}

export function compareText(a: string, b: string): number {
  return collator.compare(a, b);
}

const numberFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

export function defaultFormat(value: CellValue): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : dateFormat.format(value);
  if (typeof value === 'number') return Number.isFinite(value) ? numberFormat.format(value) : '';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return value;
}

export function formatCell<T>(column: ColumnDef<T>, value: CellValue, row: T | null): string {
  return column.format ? column.format(value, row) : defaultFormat(value);
}

/** Text shown in the editor when editing starts. Unformatted, so it round-trips through parse. */
export function editText(value: CellValue): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date)
    return Number.isNaN(value.getTime()) ? '' : value.toISOString().slice(0, 10);
  return String(value);
}

export class ParseError extends Error {}

/** Parses editor input by column type. Throws ParseError with a user-facing message. */
export function parseInput(input: string, type: ColumnType): CellValue {
  const text = input.trim();
  switch (type) {
    case 'number': {
      if (text === '') return null;
      const n = Number(text.replace(/,/g, ''));
      if (!Number.isFinite(n)) throw new ParseError('Enter a number');
      return n;
    }
    case 'date': {
      if (text === '') return null;
      const d = new Date(`${text}T00:00:00`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(d.getTime())) {
        throw new ParseError('Use the format YYYY-MM-DD');
      }
      return d;
    }
    case 'boolean': {
      const t = text.toLowerCase();
      if (['yes', 'true', '1', 'y'].includes(t)) return true;
      if (['no', 'false', '0', 'n', ''].includes(t)) return false;
      throw new ParseError('Enter yes or no');
    }
    default:
      return input;
  }
}
