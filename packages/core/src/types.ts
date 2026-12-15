export type CellValue = string | number | boolean | Date | null | undefined;

export type ColumnType = 'text' | 'number' | 'date' | 'boolean';

export type Aggregation = 'sum' | 'avg' | 'min' | 'max' | 'count';

export type Pin = 'left' | 'right';

export interface ColumnDef<T> {
  id: string;
  header: string;
  /** Reads the cell's value from a row. Used for display, sorting, filtering and grouping. */
  value: (row: T) => CellValue;
  /** Drives the default comparator, filter syntax, editor parsing and alignment. Default `text`. */
  type?: ColumnType;
  width?: number;
  minWidth?: number;
  maxWidth?: number;
  pin?: Pin;
  sortable?: boolean;
  filterable?: boolean;
  /** Shows a select filter with these options instead of a free-text filter. */
  filterOptions?: readonly string[];
  /** Aggregates this column's values on group rows. */
  aggregate?: Aggregation;
  /** Formats a value for display. `row` is null on group rows (aggregates). */
  format?: (value: CellValue, row: T | null) => string;
  editable?: boolean;
  /** Converts editor text into a value. Defaults to parsing by `type`. */
  parse?: (input: string) => CellValue;
  /** Returns an error message, or null if the value is valid. */
  validate?: (value: CellValue, row: T) => string | null;
  resizable?: boolean;
}

export interface SortRule {
  columnId: string;
  desc: boolean;
}

export interface CellPosition {
  /** Visible row index. -1 is the header row. */
  row: number;
  /** Index into all visible columns (left, center, right). */
  col: number;
}

export interface EditState {
  rowId: string;
  columnId: string;
  draft: string;
  error: string | null;
}

export interface GridState {
  sorting: SortRule[];
  /** Raw filter text per column, interpreted by the column type. */
  filters: Record<string, string>;
  /** Column ids to group by, outermost first. */
  grouping: string[];
  /** Keys of collapsed group rows. Groups are expanded by default. */
  collapsed: ReadonlySet<string>;
  selection: ReadonlySet<string>;
  selectionAnchor: string | null;
  columnWidths: Record<string, number>;
  columnPins: Record<string, Pin | null>;
  focus: CellPosition | null;
  editing: EditState | null;
}

export type SelectionMode = 'none' | 'single' | 'multi';

export interface EditEvent<T> {
  row: T;
  rowId: string;
  columnId: string;
  value: CellValue;
}

export interface GridOptions<T> {
  data: readonly T[];
  columns: readonly ColumnDef<T>[];
  getRowId: (row: T) => string;
  rowHeight?: number;
  overscanRows?: number;
  overscanColumns?: number;
  selection?: SelectionMode;
  initialState?: Partial<GridState>;
  /** Called when an edit is committed. The grid doesn't mutate data; update it and call setOptions. */
  onEdit?: (event: EditEvent<T>) => void;
  onSelectionChange?: (selected: ReadonlySet<string>) => void;
}

export interface Viewport {
  width: number;
  height: number;
  scrollTop: number;
  scrollLeft: number;
}
