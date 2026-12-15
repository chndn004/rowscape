import { compileFilter, filterIndices } from './filter.js';
import {
  aggregate,
  allGroupKeys,
  buildGroups,
  flattenGroups,
  type FlatRow,
  type GroupNode,
} from './group.js';
import { sortIndices, sortKeys, type SortKeys } from './sort.js';
import type {
  CellPosition,
  CellValue,
  ColumnDef,
  ColumnType,
  EditState,
  GridOptions,
  GridState,
  Pin,
  SelectionMode,
  SortRule,
  Viewport,
} from './types.js';
import { editText, formatCell, ParseError, parseInput } from './values.js';
import { horizontalWindow, prefixOffsets, scrollTopFor, verticalWindow } from './virtual.js';

export const SELECT_COLUMN_ID = '__select';
export const GROUP_COLUMN_ID = '__group';

const DEFAULT_WIDTH = 150;
const MIN_WIDTH = 48;

export type ColumnKind = 'data' | 'select' | 'group';

export interface ColumnView<T> {
  id: string;
  kind: ColumnKind;
  header: string;
  def: ColumnDef<T> | null;
  /** Position among all visible columns (left, center, right). Used for aria-colindex and focus. */
  index: number;
  width: number;
  /** Offset from the start of the column's section. */
  left: number;
  pin: Pin | null;
  type: ColumnType;
  align: 'start' | 'end';
  sort: 'asc' | 'desc' | null;
  /** 1-based position in a multi-column sort, or null. */
  sortIndex: number | null;
  filter: string;
  filterError: string | null;
  filterOptions: readonly string[] | null;
  sortable: boolean;
  filterable: boolean;
  resizable: boolean;
  editable: boolean;
}

export interface DataRowView<T> {
  kind: 'data';
  key: string;
  id: string;
  /** Position in the visible row list. Used for aria-rowindex and focus. */
  index: number;
  /** Rendered top within the body, in px. */
  top: number;
  row: T;
  depth: number;
  selected: boolean;
}

export interface GroupRowView {
  kind: 'group';
  key: string;
  index: number;
  top: number;
  depth: number;
  columnId: string;
  label: string;
  count: number;
  expanded: boolean;
}

export type RowView<T> = DataRowView<T> | GroupRowView;

export interface GridView<T> {
  left: ColumnView<T>[];
  /** Only the center columns inside the horizontal window are included. */
  center: ColumnView<T>[];
  right: ColumnView<T>[];
  columnCount: number;
  rows: RowView<T>[];
  /** Visible rows, including group rows. */
  rowCount: number;
  /** Data rows that pass the filters. */
  matchingRowCount: number;
  totalRowCount: number;
  rowHeight: number;
  bodyHeight: number;
  leftWidth: number;
  centerWidth: number;
  rightWidth: number;
  totalWidth: number;
  focus: CellPosition | null;
  editing: EditState | null;
  selectionMode: SelectionMode;
  selectionCount: number;
  allSelected: boolean;
  someSelected: boolean;
  sorting: readonly SortRule[];
  grouping: readonly string[];
}

export interface KeyInput {
  key: string;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
}

interface ResolvedColumn<T> {
  id: string;
  kind: ColumnKind;
  def: ColumnDef<T> | null;
  header: string;
  width: number;
  pin: Pin | null;
}

const emptyState = (): GridState => ({
  sorting: [],
  filters: {},
  grouping: [],
  collapsed: new Set(),
  selection: new Set(),
  selectionAnchor: null,
  columnWidths: {},
  columnPins: {},
  focus: null,
  editing: null,
});

/**
 * Framework-agnostic grid state and row model. Adapters render `getView()`, forward DOM events
 * to the action methods, and re-render when `subscribe` fires.
 */
export class Grid<T> {
  private options: Required<Omit<GridOptions<T>, 'initialState' | 'onEdit' | 'onSelectionChange'>> &
    Pick<GridOptions<T>, 'onEdit' | 'onSelectionChange'>;
  private state: GridState;
  private viewport: Viewport & { headerHeight: number } = {
    width: 0,
    height: 0,
    scrollTop: 0,
    scrollLeft: 0,
    headerHeight: 0,
  };

  private readonly listeners = new Set<() => void>();
  private view: GridView<T> | null = null;
  private scrollHandler: ((position: { top?: number; left?: number }) => void) | null = null;

  // Per-data caches. Cleared whenever data or columns change.
  private dataVersion = 0;
  private valueCache = new Map<string, CellValue[]>();
  private keyCache = new Map<string, SortKeys>();
  private memo = new Map<string, { key: string; value: unknown }>();

  constructor(options: GridOptions<T>) {
    this.options = {
      rowHeight: 36,
      overscanRows: 6,
      overscanColumns: 2,
      selection: 'none',
      ...options,
    };
    this.state = { ...emptyState(), ...options.initialState };
  }

  // ---------------------------------------------------------------------------
  // Subscription

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getState(): Readonly<GridState> {
    return this.state;
  }

  /** The current view model. The same object is returned until something changes. */
  getView = (): GridView<T> => {
    this.view ??= this.buildView();
    return this.view;
  };

  setOptions(options: Partial<GridOptions<T>>) {
    const dataChanged = options.data !== undefined && options.data !== this.options.data;
    const columnsChanged =
      options.columns !== undefined && options.columns !== this.options.columns;
    if (dataChanged || columnsChanged) {
      this.dataVersion++;
      this.valueCache.clear();
      this.keyCache.clear();
    }
    // Undefined values keep the current option (and its default).
    const defined = Object.fromEntries(Object.entries(options).filter(([, v]) => v !== undefined));
    this.options = { ...this.options, ...defined };
    this.changed();
  }

  setViewport(viewport: Partial<Viewport> & { headerHeight?: number }) {
    const next = { ...this.viewport, ...viewport };
    const v = this.viewport;
    if (
      next.width === v.width &&
      next.height === v.height &&
      next.scrollTop === v.scrollTop &&
      next.scrollLeft === v.scrollLeft &&
      next.headerHeight === v.headerHeight
    ) {
      return;
    }
    this.viewport = next;
    this.changed();
  }

  /** Adapters register how to scroll their container when focus moves off-screen. */
  setScrollHandler(handler: ((position: { top?: number; left?: number }) => void) | null) {
    this.scrollHandler = handler;
  }

  // ---------------------------------------------------------------------------
  // Sorting, filtering, grouping

  /** Cycles ascending → descending → off. With `additive`, adds to a multi-column sort. */
  toggleSort(columnId: string, additive = false) {
    const existing = this.state.sorting.find((s) => s.columnId === columnId);
    let next: SortRule[];
    if (!existing) {
      const rule = { columnId, desc: false };
      next = additive ? [...this.state.sorting, rule] : [rule];
    } else if (!existing.desc) {
      const rule = { columnId, desc: true };
      next = additive
        ? this.state.sorting.map((s) => (s.columnId === columnId ? rule : s))
        : [rule];
    } else {
      next = additive ? this.state.sorting.filter((s) => s.columnId !== columnId) : [];
    }
    this.update({ sorting: next });
  }

  setSorting(sorting: SortRule[]) {
    this.update({ sorting });
  }

  setFilter(columnId: string, text: string) {
    this.update({ filters: { ...this.state.filters, [columnId]: text }, focus: this.clampFocus() });
  }

  setGrouping(grouping: string[]) {
    this.update({ grouping, collapsed: new Set(), focus: null });
  }

  toggleGroup(key: string) {
    const collapsed = new Set(this.state.collapsed);
    if (collapsed.has(key)) collapsed.delete(key);
    else collapsed.add(key);
    this.update({ collapsed });
  }

  expandAll() {
    this.update({ collapsed: new Set() });
  }

  collapseAll() {
    this.update({ collapsed: new Set(allGroupKeys(this.groups())) });
  }

  // ---------------------------------------------------------------------------
  // Columns

  setColumnWidth(columnId: string, width: number) {
    const def = this.options.columns.find((c) => c.id === columnId);
    const min = def?.minWidth ?? MIN_WIDTH;
    const max = def?.maxWidth ?? 1000;
    const clamped = Math.round(Math.min(max, Math.max(min, width)));
    this.update({ columnWidths: { ...this.state.columnWidths, [columnId]: clamped } });
  }

  setColumnPin(columnId: string, pin: Pin | null) {
    this.update({ columnPins: { ...this.state.columnPins, [columnId]: pin } });
  }

  // ---------------------------------------------------------------------------
  // Selection

  /** Row click: plain click selects one row, Ctrl/⌘ toggles, Shift selects a range. */
  clickRow(
    rowIndex: number,
    modifiers: { shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean } = {},
  ) {
    const mode = this.options.selection;
    const id = this.dataRowId(rowIndex);
    if (mode === 'none' || id === null) return;

    if (mode === 'single') {
      this.setSelection(new Set([id]), id);
      return;
    }

    const additive = modifiers.ctrlKey || modifiers.metaKey;
    const anchorIndex = this.state.selectionAnchor
      ? this.indexOfRowId(this.state.selectionAnchor)
      : -1;

    if (modifiers.shiftKey && anchorIndex !== -1) {
      const next = additive ? new Set(this.state.selection) : new Set<string>();
      const [from, to] = anchorIndex < rowIndex ? [anchorIndex, rowIndex] : [rowIndex, anchorIndex];
      for (let i = from; i <= to; i++) {
        const rid = this.dataRowId(i);
        if (rid !== null) next.add(rid);
      }
      this.setSelection(next, this.state.selectionAnchor);
    } else if (additive) {
      this.toggleRowSelected(id);
    } else {
      this.setSelection(new Set([id]), id);
    }
  }

  toggleRowSelected(id: string) {
    if (this.options.selection === 'none') return;
    if (this.options.selection === 'single') {
      this.setSelection(this.state.selection.has(id) ? new Set() : new Set([id]), id);
      return;
    }
    const next = new Set(this.state.selection);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.setSelection(next, id);
  }

  /** Selects every row that passes the filters, or clears the selection if all are selected. */
  toggleAllSelected() {
    if (this.options.selection !== 'multi') return;
    const view = this.getView();
    if (view.allSelected) {
      this.setSelection(new Set(), null);
      return;
    }
    const { data, getRowId } = this.options;
    const next = new Set(this.state.selection);
    for (const i of this.filtered()) next.add(getRowId(data[i]!));
    this.setSelection(next, this.state.selectionAnchor);
  }

  clearSelection() {
    this.setSelection(new Set(), null);
  }

  // ---------------------------------------------------------------------------
  // Focus and keyboard

  focusCell(position: CellPosition, options: { scroll?: boolean } = {}) {
    const focus = this.clamp(position);
    if (options.scroll !== false) this.scrollIntoView(focus);
    this.update({ focus });
  }

  /**
   * Handles a key press for the grid (ARIA grid keyboard model). Returns true when the key was
   * used, so the adapter can call preventDefault().
   */
  handleKey(input: KeyInput): boolean {
    const { key } = input;
    const mod = input.ctrlKey || input.metaKey;

    if (this.state.editing) {
      if (key === 'Enter') this.commitEdit(input.shiftKey ? 'up' : 'down');
      else if (key === 'Tab') this.commitEdit(input.shiftKey ? 'left' : 'right');
      else if (key === 'Escape') this.cancelEdit();
      else return false;
      return true;
    }

    const focus = this.state.focus;
    const columns = this.resolvedColumns();
    const rowCount = this.flat().length;
    if (!focus) {
      if (key.startsWith('Arrow') || key === 'Home' || key === 'End') {
        this.focusCell({ row: rowCount > 0 ? 0 : -1, col: 0 });
        return true;
      }
      return false;
    }

    const lastCol = columns.length - 1;
    const pageRows = Math.max(
      1,
      Math.floor(this.bodyViewportHeight() / this.options.rowHeight) - 1,
    );
    const move = (row: number, col: number) => {
      this.focusCell({ row, col });
      return true;
    };

    // Header row
    if (focus.row === -1) {
      const column = columns[focus.col];
      if ((key === 'Enter' || key === ' ') && column?.def && column.def.sortable !== false) {
        this.toggleSort(column.id, input.shiftKey);
        return true;
      }
      if (input.altKey && (key === 'ArrowLeft' || key === 'ArrowRight') && column?.def) {
        const step = key === 'ArrowLeft' ? -16 : 16;
        this.setColumnWidth(column.id, column.width + step);
        return true;
      }
    }

    switch (key) {
      case 'ArrowUp':
        return move(Math.max(-1, focus.row - 1), focus.col);
      case 'ArrowDown':
        return move(Math.min(rowCount - 1, focus.row + 1), focus.col);
      case 'ArrowLeft':
        return move(focus.row, Math.max(0, focus.col - 1));
      case 'ArrowRight':
        return move(focus.row, Math.min(lastCol, focus.col + 1));
      case 'Home':
        return move(mod ? 0 : focus.row, 0);
      case 'End':
        return move(mod ? rowCount - 1 : focus.row, lastCol);
      case 'PageUp':
        return move(Math.max(0, focus.row - pageRows), focus.col);
      case 'PageDown':
        return move(Math.min(rowCount - 1, focus.row + pageRows), focus.col);
    }

    if (focus.row < 0) return false;
    const entry = this.flat()[focus.row];
    if (entry === undefined) return false;

    if (typeof entry !== 'number') {
      if (key !== 'Enter' && key !== ' ') return false;
      this.toggleGroup(entry.key);
      return true;
    }

    if (key === ' ' && this.options.selection !== 'none') {
      this.toggleRowSelected(this.options.getRowId(this.options.data[entry]!));
      return true;
    }
    if (mod && key.toLowerCase() === 'a' && this.options.selection === 'multi') {
      this.toggleAllSelected();
      return true;
    }
    if (key === 'Enter' || key === 'F2') {
      return this.startEdit(focus);
    }
    // Typing a character on an editable cell starts editing with that character.
    if (key.length === 1 && !mod && !input.altKey) {
      return this.startEdit(focus, key);
    }
    return false;
  }

  // ---------------------------------------------------------------------------
  // Editing

  /** Starts editing a cell. Returns false if the cell isn't editable. */
  startEdit(position: CellPosition, initialText?: string): boolean {
    const entry = this.flat()[position.row];
    const column = this.resolvedColumns()[position.col];
    if (typeof entry !== 'number' || !column?.def?.editable) return false;
    const row = this.options.data[entry]!;
    this.update({
      focus: position,
      editing: {
        rowId: this.options.getRowId(row),
        columnId: column.id,
        draft: initialText ?? editText(column.def.value(row)),
        error: null,
      },
    });
    return true;
  }

  setDraft(draft: string) {
    if (!this.state.editing) return;
    this.update({ editing: { ...this.state.editing, draft, error: null } });
  }

  /** Validates and commits the edit through `onEdit`. Stays in edit mode if the value is invalid. */
  commitEdit(move: 'up' | 'down' | 'left' | 'right' | null = null): boolean {
    const editing = this.state.editing;
    if (!editing) return false;
    const def = this.options.columns.find((c) => c.id === editing.columnId);
    const index = this.indexOfRowId(editing.rowId);
    const dataIndex = this.flat()[index];
    if (!def || typeof dataIndex !== 'number') {
      this.update({ editing: null });
      return false;
    }
    const row = this.options.data[dataIndex]!;

    let value: CellValue;
    try {
      value = def.parse ? def.parse(editing.draft) : parseInput(editing.draft, def.type ?? 'text');
    } catch (error) {
      const message = error instanceof ParseError ? error.message : 'Invalid value';
      this.update({ editing: { ...editing, error: message } });
      return false;
    }
    const error = def.validate?.(value, row) ?? null;
    if (error) {
      this.update({ editing: { ...editing, error } });
      return false;
    }

    const focus = this.state.focus;
    this.update({ editing: null });
    this.options.onEdit?.({ row, rowId: editing.rowId, columnId: def.id, value });

    if (focus && move) {
      const delta = { up: [-1, 0], down: [1, 0], left: [0, -1], right: [0, 1] }[move];
      this.focusCell({ row: focus.row + delta[0]!, col: focus.col + delta[1]! });
    }
    return true;
  }

  cancelEdit() {
    if (this.state.editing) this.update({ editing: null });
  }

  // ---------------------------------------------------------------------------
  // Cell content

  /** Display text for a cell. */
  cellText(column: ColumnView<T>, row: RowView<T>): string {
    if (row.kind === 'group') {
      if (column.kind === 'group') return row.label;
      const def = column.def;
      if (!def?.aggregate) return '';
      // Cached per group and column: rendering runs on every scroll frame, and a group can hold
      // hundreds of thousands of rows.
      const aggregates = this.cached(
        'aggregates',
        this.groupKey(),
        () => new Map<string, string>(),
      );
      const cacheKey = `${row.key}|${def.id}`;
      let text = aggregates.get(cacheKey);
      if (text === undefined) {
        const node = this.flat()[row.index] as GroupNode;
        const value = aggregate(def.aggregate, node.rows, this.values(def.id), column.type);
        text = def.aggregate === 'count' ? String(value ?? '') : formatCell(def, value, null);
        aggregates.set(cacheKey, text);
      }
      return text;
    }
    if (!column.def) return '';
    return formatCell(column.def, column.def.value(row.row), row.row);
  }

  // ---------------------------------------------------------------------------
  // Internals: row model

  private values(columnId: string): CellValue[] {
    let values = this.valueCache.get(columnId);
    if (!values) {
      const def = this.options.columns.find((c) => c.id === columnId);
      values = def ? this.options.data.map((row) => def.value(row)) : [];
      this.valueCache.set(columnId, values);
    }
    return values;
  }

  private keys(columnId: string): SortKeys {
    let keys = this.keyCache.get(columnId);
    if (!keys) {
      const def = this.options.columns.find((c) => c.id === columnId);
      keys = sortKeys(this.values(columnId), def?.type ?? 'text');
      this.keyCache.set(columnId, keys);
    }
    return keys;
  }

  /** Recomputes a pipeline stage only when its inputs change. */
  private cached<V>(name: string, key: string, compute: () => V): V {
    const hit = this.memo.get(name);
    if (hit && hit.key === key) return hit.value as V;
    const value = compute();
    this.memo.set(name, { key, value });
    return value;
  }

  private compiledFilters() {
    const out: Array<{ columnId: string; test: (v: CellValue) => boolean }> = [];
    const errors: Record<string, string> = {};
    for (const [columnId, text] of Object.entries(this.state.filters)) {
      const def = this.options.columns.find((c) => c.id === columnId);
      if (!def) continue;
      const compiled = compileFilter(def, text);
      if (!compiled) continue;
      if ('error' in compiled) errors[columnId] = compiled.error;
      else out.push({ columnId, test: compiled.test });
    }
    return { filters: out, errors };
  }

  private filterKey() {
    return `${this.dataVersion}|${JSON.stringify(this.state.filters)}`;
  }

  private filtered(): number[] {
    return this.cached('filtered', this.filterKey(), () => {
      const { filters } = this.compiledFilters();
      const count = this.options.data.length;
      if (filters.length === 0) return Array.from({ length: count }, (_, i) => i);
      return filterIndices(
        count,
        filters.map((f) => ({ values: this.values(f.columnId), test: f.test })),
      );
    });
  }

  private sortKey() {
    return `${this.filterKey()}|${JSON.stringify(this.state.sorting)}`;
  }

  private sorted(): number[] {
    return this.cached('sorted', this.sortKey(), () =>
      sortIndices(
        this.filtered(),
        this.state.sorting
          .filter((s) => this.options.columns.some((c) => c.id === s.columnId))
          .map((s) => ({ keys: this.keys(s.columnId), desc: s.desc })),
      ),
    );
  }

  private groupKey() {
    return `${this.sortKey()}|${this.state.grouping.join(',')}`;
  }

  private groups(): GroupNode[] {
    return this.cached('groups', this.groupKey(), () => {
      const levels = this.state.grouping.flatMap((columnId) => {
        const def = this.options.columns.find((c) => c.id === columnId);
        if (!def) return [];
        const desc = this.state.sorting.find((s) => s.columnId === columnId)?.desc ?? false;
        return [{ columnId, values: this.values(columnId), type: def.type ?? 'text', desc }];
      });
      return buildGroups(this.sorted(), levels);
    });
  }

  private flat(): FlatRow[] {
    if (this.state.grouping.length === 0) return this.sorted();
    return this.cached('flat', `${this.groupKey()}|${[...this.state.collapsed].join(',')}`, () =>
      flattenGroups(this.groups(), this.state.collapsed),
    );
  }

  private dataRowId(rowIndex: number): string | null {
    const entry = this.flat()[rowIndex];
    return typeof entry === 'number' ? this.options.getRowId(this.options.data[entry]!) : null;
  }

  private indexOfRowId(id: string): number {
    const { data, getRowId } = this.options;
    return this.flat().findIndex((e) => typeof e === 'number' && getRowId(data[e]!) === id);
  }

  // ---------------------------------------------------------------------------
  // Internals: columns and layout

  private resolvedColumns(): ResolvedColumn<T>[] {
    const synthetic: ResolvedColumn<T>[] = [];
    if (this.options.selection === 'multi') {
      synthetic.push({
        id: SELECT_COLUMN_ID,
        kind: 'select',
        def: null,
        header: 'Select',
        width: 44,
        pin: 'left',
      });
    }
    if (this.state.grouping.length > 0) {
      const headers = this.state.grouping
        .map((id) => this.options.columns.find((c) => c.id === id)?.header)
        .filter(Boolean);
      synthetic.push({
        id: GROUP_COLUMN_ID,
        kind: 'group',
        def: null,
        header: headers.join(' › '),
        width: this.state.columnWidths[GROUP_COLUMN_ID] ?? 260,
        pin: 'left',
      });
    }

    const data = this.options.columns.map((def): ResolvedColumn<T> => {
      const pin =
        def.id in this.state.columnPins ? this.state.columnPins[def.id]! : (def.pin ?? null);
      return {
        id: def.id,
        kind: 'data',
        def,
        header: def.header,
        width: this.state.columnWidths[def.id] ?? def.width ?? DEFAULT_WIDTH,
        pin,
      };
    });

    const all = [...synthetic, ...data];
    return [
      ...all.filter((c) => c.pin === 'left'),
      ...all.filter((c) => c.pin === null),
      ...all.filter((c) => c.pin === 'right'),
    ];
  }

  private bodyViewportHeight() {
    return Math.max(0, this.viewport.height - this.viewport.headerHeight);
  }

  private clamp(position: CellPosition): CellPosition {
    const rows = this.flat().length;
    const cols = this.resolvedColumns().length;
    return {
      row: Math.max(-1, Math.min(rows - 1, position.row)),
      col: Math.max(0, Math.min(cols - 1, position.col)),
    };
  }

  private clampFocus(): CellPosition | null {
    return this.state.focus ? { row: -1, col: this.state.focus.col } : null;
  }

  private scrollIntoView(position: CellPosition) {
    if (!this.scrollHandler) return;
    const scroll: { top?: number; left?: number } = {};
    const { rowHeight } = this.options;
    const bodyHeight = this.bodyViewportHeight();

    if (position.row >= 0 && bodyHeight > 0) {
      const realHeight = this.flat().length * rowHeight;
      const win = verticalWindow(
        this.flat().length,
        rowHeight,
        bodyHeight,
        this.viewport.scrollTop,
        0,
      );
      const virtualTop = this.viewport.scrollTop + win.offset;
      const rowTop = position.row * rowHeight;
      let target: number | null = null;
      if (rowTop < virtualTop) target = rowTop;
      else if (rowTop + rowHeight > virtualTop + bodyHeight)
        target = rowTop + rowHeight - bodyHeight;
      if (target !== null) {
        scroll.top = Math.round(scrollTopFor(target, realHeight, win.scrollHeight, bodyHeight));
      }
    }

    const columns = this.resolvedColumns();
    const column = columns[position.col];
    if (column && column.pin === null) {
      const center = columns.filter((c) => c.pin === null);
      const sideWidth = columns.filter((c) => c.pin !== null).reduce((sum, c) => sum + c.width, 0);
      const offsets = prefixOffsets(center.map((c) => c.width));
      const i = center.indexOf(column);
      const visible = this.viewport.width - sideWidth;
      const { scrollLeft } = this.viewport;
      if (offsets[i]! < scrollLeft) scroll.left = offsets[i]!;
      else if (offsets[i + 1]! > scrollLeft + visible) scroll.left = offsets[i + 1]! - visible;
    }

    if (scroll.top !== undefined || scroll.left !== undefined) this.scrollHandler(scroll);
  }

  // ---------------------------------------------------------------------------
  // Internals: view model

  private buildView(): GridView<T> {
    const { rowHeight, overscanRows, overscanColumns, data, getRowId, selection } = this.options;
    const columns = this.resolvedColumns();
    const flat = this.flat();
    const { errors } = this.compiledFilters();
    const sorting = this.state.sorting;

    const toView = (c: ResolvedColumn<T>, index: number, left: number): ColumnView<T> => {
      const sortIdx = sorting.findIndex((s) => s.columnId === c.id);
      const type = c.def?.type ?? 'text';
      return {
        id: c.id,
        kind: c.kind,
        header: c.header,
        def: c.def,
        index,
        width: c.width,
        left,
        pin: c.pin,
        type,
        align: type === 'number' ? 'end' : 'start',
        sort: sortIdx === -1 ? null : sorting[sortIdx]!.desc ? 'desc' : 'asc',
        sortIndex: sortIdx === -1 || sorting.length < 2 ? null : sortIdx + 1,
        filter: this.state.filters[c.id] ?? '',
        filterError: errors[c.id] ?? null,
        filterOptions: c.def?.filterOptions ?? null,
        sortable: c.kind === 'data' && c.def?.sortable !== false,
        filterable: c.kind === 'data' && c.def?.filterable !== false,
        resizable: c.kind !== 'select' && c.def?.resizable !== false,
        editable: c.kind === 'data' && c.def?.editable === true,
      };
    };

    const sectionViews = (pin: Pin | null) => {
      const list: ColumnView<T>[] = [];
      let left = 0;
      columns.forEach((c, index) => {
        if (c.pin !== pin) return;
        list.push(toView(c, index, left));
        left += c.width;
      });
      return list;
    };

    const left = sectionViews('left');
    const right = sectionViews('right');
    const centerAll = sectionViews(null);
    const leftWidth = left.reduce((s, c) => s + c.width, 0);
    const rightWidth = right.reduce((s, c) => s + c.width, 0);
    const offsets = prefixOffsets(centerAll.map((c) => c.width));
    const centerWidth = offsets[offsets.length - 1]!;
    const hWin = horizontalWindow(
      offsets,
      Math.max(0, this.viewport.width - leftWidth - rightWidth),
      this.viewport.scrollLeft,
      overscanColumns,
    );

    const vWin = verticalWindow(
      flat.length,
      rowHeight,
      this.bodyViewportHeight(),
      this.viewport.scrollTop,
      overscanRows,
    );
    const rows: RowView<T>[] = [];
    for (let i = vWin.start; i < vWin.end; i++) {
      const entry = flat[i]!;
      const top = i * rowHeight - vWin.offset;
      if (typeof entry === 'number') {
        const row = data[entry]!;
        const id = getRowId(row);
        rows.push({
          kind: 'data',
          key: id,
          id,
          index: i,
          top,
          row,
          depth: this.state.grouping.length,
          selected: this.state.selection.has(id),
        });
      } else {
        const def = this.options.columns.find((c) => c.id === entry.columnId);
        const value = def ? formatCell(def, entry.value, null) : String(entry.value ?? '');
        rows.push({
          kind: 'group',
          key: entry.key,
          index: i,
          top,
          depth: entry.depth,
          columnId: entry.columnId,
          label: value === '' ? '(empty)' : value,
          count: entry.rows.length,
          expanded: !this.state.collapsed.has(entry.key),
        });
      }
    }

    const selectedMatching = this.selectedMatchingCount();
    const matching = this.filtered().length;

    return {
      left,
      center: centerAll.slice(hWin.start, hWin.end),
      right,
      columnCount: columns.length,
      rows,
      rowCount: flat.length,
      matchingRowCount: matching,
      totalRowCount: data.length,
      rowHeight,
      bodyHeight: vWin.scrollHeight,
      leftWidth,
      centerWidth,
      rightWidth,
      totalWidth: leftWidth + centerWidth + rightWidth,
      focus: this.state.focus,
      editing: this.state.editing,
      selectionMode: selection,
      selectionCount: this.state.selection.size,
      allSelected: matching > 0 && selectedMatching === matching,
      someSelected: selectedMatching > 0 && selectedMatching < matching,
      sorting,
      grouping: this.state.grouping,
    };
  }

  private selectedMatchingCount(): number {
    if (this.state.selection.size === 0) return 0;
    return this.cached('selectedMatching', `${this.filterKey()}|${this.selectionVersion}`, () => {
      const { data, getRowId } = this.options;
      let count = 0;
      for (const i of this.filtered()) if (this.state.selection.has(getRowId(data[i]!))) count++;
      return count;
    });
  }

  private selectionVersion = 0;

  private setSelection(selection: Set<string>, anchor: string | null) {
    this.selectionVersion++;
    this.update({ selection, selectionAnchor: anchor });
    this.options.onSelectionChange?.(selection);
  }

  private update(patch: Partial<GridState>) {
    this.state = { ...this.state, ...patch };
    this.changed();
  }

  private changed() {
    this.view = null;
    for (const listener of this.listeners) listener();
  }
}

export function createGrid<T>(options: GridOptions<T>): Grid<T> {
  return new Grid(options);
}
