import {
  connectGrid,
  type ColumnView,
  type DataRowView,
  type Grid,
  type GridView,
  type RowView,
} from '@chandan-labs/grid';
import { useEffect, useRef, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';

export interface CellRenderContext<T> {
  column: ColumnView<T>;
  row: DataRowView<T>;
  /** The formatted text the grid would show. */
  text: string;
}

export interface DataGridProps<T> {
  grid: Grid<T>;
  /** Accessible name for the grid. */
  'aria-label': string;
  className?: string;
  style?: CSSProperties;
  /** Custom cell content. Return undefined to use the default text. */
  renderCell?: (context: CellRenderContext<T>) => ReactNode;
  /** Shown when no rows match the filters. */
  emptyMessage?: ReactNode;
}

// Controlled checkboxes need an onChange; the grid handles the event via connectGrid.
const handledByGrid = () => {};
const HEADER_ROWS = 2;

/**
 * Renders a Rowscape grid. All behavior (scrolling, keyboard, selection, editing) comes from
 * `connectGrid` in @chandan-labs/grid, so this component only maps the view model to markup.
 */
export function DataGrid<T>({
  grid,
  'aria-label': ariaLabel,
  className,
  style,
  renderCell,
  emptyMessage = 'No rows match the current filters.',
}: DataGridProps<T>) {
  const view = useSyncExternalStore(grid.subscribe, grid.getView, grid.getView);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => connectGrid(grid, rootRef.current!), [grid]);

  const noFocus = view.focus === null;
  const tabIndexFor = (row: number, col: number) =>
    (view.focus?.row === row && view.focus.col === col) || (noFocus && row === -1 && col === 0)
      ? 0
      : -1;

  const cellProps = (row: number, column: ColumnView<T>, extraClass = '') => ({
    'aria-colindex': column.index + 1,
    'data-rs-row': row,
    'data-rs-col': column.index,
    'data-focused': view.focus?.row === row && view.focus.col === column.index ? 'true' : undefined,
    tabIndex: tabIndexFor(row, column.index),
    className: `rs-cell${column.align === 'end' ? ' rs-align-end' : ''}${extraClass}`,
    style: { width: column.width, left: column.pin === null ? column.left : undefined },
  });

  return (
    <>
      <div
        ref={rootRef}
        role="grid"
        aria-label={ariaLabel}
        aria-rowcount={view.rowCount + HEADER_ROWS}
        aria-colcount={view.columnCount}
        aria-multiselectable={view.selectionMode === 'multi' || undefined}
        className={`rs-grid${className ? ` ${className}` : ''}`}
        style={style}
      >
        <div className="rs-head" role="rowgroup" style={{ width: view.totalWidth }}>
          <Row view={view} index={1} className="rs-header-row">
            {(column) => (
              <div
                key={column.id}
                role="columnheader"
                aria-sort={column.sortable ? sortAria(column) : undefined}
                aria-keyshortcuts={column.resizable ? 'Alt+ArrowLeft Alt+ArrowRight' : undefined}
                {...cellProps(-1, column, ' rs-header-cell')}
              >
                <HeaderContent view={view} column={column} />
              </div>
            )}
          </Row>
          <Row view={view} index={2} className="rs-filter-row">
            {(column) => (
              <div
                key={column.id}
                role="gridcell"
                aria-colindex={column.index + 1}
                className="rs-cell rs-filter-cell"
                style={{ width: column.width, left: column.pin === null ? column.left : undefined }}
              >
                {column.filterable && <FilterInput column={column} />}
              </div>
            )}
          </Row>
        </div>

        <div
          className="rs-body"
          role="rowgroup"
          style={{ height: view.bodyHeight, width: view.totalWidth }}
        >
          {view.rows.map((row) => (
            <Row
              key={row.key}
              view={view}
              index={row.index + HEADER_ROWS + 1}
              className={row.kind === 'group' ? 'rs-group-row' : ''}
              style={{ top: row.top, height: view.rowHeight }}
              selected={
                row.kind === 'data' && view.selectionMode !== 'none' ? row.selected : undefined
              }
              expanded={row.kind === 'group' ? row.expanded : undefined}
            >
              {(column) => (
                <div
                  key={column.id}
                  role="gridcell"
                  {...cellProps(row.index, column, cellClass(view, row, column))}
                >
                  <CellContent
                    grid={grid}
                    view={view}
                    row={row}
                    column={column}
                    renderCell={renderCell}
                  />
                </div>
              )}
            </Row>
          ))}
          {view.rowCount === 0 && <div className="rs-empty">{emptyMessage}</div>}
        </div>
      </div>
      <p className="rs-visually-hidden" aria-live="polite">
        {view.matchingRowCount === view.totalRowCount
          ? `${view.totalRowCount} rows`
          : `${view.matchingRowCount} of ${view.totalRowCount} rows match the filters`}
        {view.selectionCount > 0 ? `, ${view.selectionCount} selected` : ''}
      </p>
    </>
  );
}

function Row<T>({
  view,
  index,
  className,
  style,
  selected,
  expanded,
  children,
}: {
  view: GridView<T>;
  index: number;
  className: string;
  style?: CSSProperties;
  selected?: boolean;
  expanded?: boolean;
  children: (column: ColumnView<T>) => ReactNode;
}) {
  return (
    <div
      role="row"
      aria-rowindex={index}
      aria-selected={selected}
      aria-expanded={expanded}
      className={`rs-row ${className}`}
      style={{ ...style, width: view.totalWidth }}
    >
      {view.leftWidth > 0 && (
        <div className="rs-section rs-left" style={{ width: view.leftWidth }}>
          {view.left.map(children)}
        </div>
      )}
      <div className="rs-section rs-center" style={{ width: view.centerWidth }}>
        {view.center.map(children)}
      </div>
      {view.rightWidth > 0 && (
        <div className="rs-section rs-right" style={{ width: view.rightWidth }}>
          {view.right.map(children)}
        </div>
      )}
    </div>
  );
}

function sortAria<T>(column: ColumnView<T>) {
  return column.sort === 'asc' ? 'ascending' : column.sort === 'desc' ? 'descending' : 'none';
}

function cellClass<T>(view: GridView<T>, row: RowView<T>, column: ColumnView<T>) {
  if (column.kind === 'select') return ' rs-select-cell';
  if (column.kind === 'group') return ' rs-group-cell';
  const editing = view.editing;
  return row.kind === 'data' && editing?.rowId === row.id && editing.columnId === column.id
    ? ' rs-editing'
    : '';
}

function HeaderContent<T>({ view, column }: { view: GridView<T>; column: ColumnView<T> }) {
  if (column.kind === 'select') {
    return (
      <input
        type="checkbox"
        data-rs-action="select-all"
        aria-label="Select all rows"
        tabIndex={-1}
        checked={view.allSelected}
        ref={(el) => {
          if (el) el.indeterminate = view.someSelected;
        }}
        onChange={handledByGrid}
      />
    );
  }
  return (
    <>
      {column.sortable ? (
        <button
          type="button"
          className="rs-sort-button"
          data-rs-action="sort"
          data-rs-column={column.id}
          tabIndex={-1}
        >
          <span className="rs-cell-text">{column.header}</span>
          {column.sort && (
            <span className="rs-sort-indicator" aria-hidden="true">
              {column.sort === 'asc' ? '▲' : '▼'}
              {column.sortIndex}
            </span>
          )}
        </button>
      ) : (
        <span className="rs-cell-text">{column.header}</span>
      )}
      {column.resizable && (
        <span
          className="rs-resizer"
          data-rs-action="resize"
          data-rs-column={column.id}
          aria-hidden="true"
        />
      )}
    </>
  );
}

function FilterInput<T>({ column }: { column: ColumnView<T> }) {
  const common = {
    className: 'rs-filter-input',
    'data-rs-action': 'filter',
    'data-rs-column': column.id,
    'aria-label': `Filter ${column.header}`,
    'aria-invalid': column.filterError ? true : undefined,
    title: column.filterError ?? undefined,
    defaultValue: column.filter,
  };
  if (column.filterOptions) {
    return (
      <select {...common}>
        <option value="">All</option>
        {column.filterOptions.map((option) => (
          <option key={option}>{option}</option>
        ))}
      </select>
    );
  }
  const placeholder =
    column.type === 'number' ? '>100, 5..10' : column.type === 'date' ? '>2026-01-01' : 'Filter…';
  return <input {...common} type="text" placeholder={placeholder} autoComplete="off" />;
}

function CellContent<T>({
  grid,
  view,
  row,
  column,
  renderCell,
}: {
  grid: Grid<T>;
  view: GridView<T>;
  row: RowView<T>;
  column: ColumnView<T>;
  renderCell?: (context: CellRenderContext<T>) => ReactNode;
}) {
  if (column.kind === 'select') {
    return row.kind === 'data' ? (
      <input
        type="checkbox"
        data-rs-action="select-row"
        data-rs-row-id={row.id}
        aria-label="Select row"
        tabIndex={-1}
        checked={row.selected}
        onChange={handledByGrid}
      />
    ) : null;
  }

  if (column.kind === 'group') {
    if (row.kind !== 'group') return null;
    return (
      <>
        <span style={{ width: row.depth * 16, flex: 'none' }} />
        <button
          type="button"
          className="rs-group-toggle"
          data-rs-action="toggle-group"
          data-rs-group={row.key}
          aria-expanded={row.expanded}
          aria-label={`${row.expanded ? 'Collapse' : 'Expand'} ${row.label}`}
          tabIndex={-1}
        >
          ▶
        </button>
        <span className="rs-cell-text">{row.label}</span>
        <span className="rs-group-count">({row.count.toLocaleString()})</span>
      </>
    );
  }

  const editing = view.editing;
  if (row.kind === 'data' && editing?.rowId === row.id && editing.columnId === column.id) {
    const errorId = `rs-edit-error-${column.id}`;
    return (
      <>
        <input
          key={`${row.id}:${column.id}`}
          className="rs-editor"
          data-rs-action="editor"
          aria-label={`Edit ${column.header}`}
          aria-invalid={editing.error ? true : undefined}
          aria-describedby={editing.error ? errorId : undefined}
          defaultValue={editing.draft}
          autoComplete="off"
        />
        {editing.error && (
          <span id={errorId} className="rs-edit-error" role="alert">
            {editing.error}
          </span>
        )}
      </>
    );
  }

  const text = grid.cellText(column, row);
  if (row.kind === 'data' && renderCell) {
    const custom = renderCell({ column, row, text });
    if (custom !== undefined) return <>{custom}</>;
  }
  return <span className="rs-cell-text">{text}</span>;
}
