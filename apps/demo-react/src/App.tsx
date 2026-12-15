import { Button } from '@chandan-labs/ui';
import { DataGrid, useGrid, useGridView, type EditEvent } from '@chandan-labs/grid-react';
import {
  applyEdit,
  generateOrders,
  GROUPINGS,
  orderColumns,
  STATUSES,
  type Order,
} from 'demo-data';
import { useCallback, useMemo, useState } from 'react';

const SIZES = { '1,000': 1_000, '100,000': 100_000, '1,000,000': 1_000_000 } as const;
type SizeLabel = keyof typeof SIZES;

const getRowId = (o: Order) => o.id;

export function App() {
  const [size, setSize] = useState<SizeLabel>('100,000');
  const [data, setData] = useState(() => generateOrders(SIZES['100,000']));
  const [generationMs, setGenerationMs] = useState<number | null>(null);
  const [grouping, setGrouping] = useState('None');

  const onEdit = useCallback((edit: EditEvent<Order>) => {
    setData((current) => applyEdit(current, edit.rowId, edit.columnId, edit.value));
  }, []);

  const grid = useGrid({ data, columns: orderColumns, getRowId, selection: 'multi', onEdit });
  const view = useGridView(grid);

  const changeSize = (label: SizeLabel) => {
    const start = performance.now();
    setData(generateOrders(SIZES[label]));
    setGenerationMs(Math.round(performance.now() - start));
    setSize(label);
  };

  const changeGrouping = (name: string) => {
    setGrouping(name);
    grid.setGrouping(GROUPINGS[name] ?? []);
  };

  const statusSummary = useMemo(() => STATUSES.join(', '), []);

  return (
    <div className="page">
      <header className="hero">
        <div>
          <h1>
            Rowscape <span className="tag">React</span>
          </h1>
          <p>
            A headless data grid engine with React and Angular adapters. Virtualized rows and
            columns, multi-sort, filters, grouping with aggregates, selection and inline editing,
            all from the keyboard.
          </p>
        </div>
        <nav aria-label="Demos">
          <a href="https://github.com/chndn004/rowscape">GitHub</a>
          <a href="angular/">Angular demo</a>
        </nav>
      </header>

      <section className="toolbar" aria-label="Grid options">
        <label>
          Rows
          <select value={size} onChange={(e) => changeSize(e.target.value as SizeLabel)}>
            {Object.keys(SIZES).map((label) => (
              <option key={label}>{label}</option>
            ))}
          </select>
        </label>
        <label>
          Group by
          <select value={grouping} onChange={(e) => changeGrouping(e.target.value)}>
            {Object.keys(GROUPINGS).map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        {grouping !== 'None' && (
          <>
            <Button size="sm" variant="outline" onClick={() => grid.expandAll()}>
              Expand all
            </Button>
            <Button size="sm" variant="outline" onClick={() => grid.collapseAll()}>
              Collapse all
            </Button>
          </>
        )}
        <Button
          size="sm"
          variant="ghost"
          disabled={view.selectionCount === 0}
          onClick={() => grid.clearSelection()}
        >
          Clear selection
        </Button>
        <p className="stats" aria-hidden="true">
          {view.matchingRowCount.toLocaleString()} of {view.totalRowCount.toLocaleString()} rows
          {view.selectionCount > 0 && ` · ${view.selectionCount.toLocaleString()} selected`}
          {generationMs !== null && ` · generated in ${generationMs} ms`}
        </p>
      </section>

      <DataGrid
        grid={grid}
        aria-label="Orders"
        className="orders-grid"
        renderCell={({ column, row, text }) =>
          column.id === 'status' ? (
            <span className={`status status-${row.row.status.toLowerCase()}`}>{text}</span>
          ) : column.id === 'priority' ? (
            row.row.priority ? (
              <span className="priority">★ Priority</span>
            ) : null
          ) : undefined
        }
      />

      <details className="help">
        <summary>Keyboard shortcuts and filter syntax</summary>
        <ul>
          <li>
            <kbd>Arrows</kbd>, <kbd>Home</kbd>/<kbd>End</kbd>, <kbd>PgUp</kbd>/<kbd>PgDn</kbd>,{' '}
            <kbd>Ctrl</kbd>+<kbd>Home</kbd>/<kbd>End</kbd>: move between cells
          </li>
          <li>
            Header: <kbd>Enter</kbd> sorts (<kbd>Shift</kbd>+<kbd>Enter</kbd> adds to the sort),{' '}
            <kbd>Alt</kbd>+<kbd>←</kbd>/<kbd>→</kbd> resizes
          </li>
          <li>
            <kbd>Enter</kbd>, <kbd>F2</kbd> or typing edits a cell (Customer, Status, Qty, Unit
            price); <kbd>Enter</kbd>/<kbd>Tab</kbd> saves, <kbd>Esc</kbd> cancels
          </li>
          <li>
            <kbd>Space</kbd> selects a row, <kbd>Ctrl</kbd>+<kbd>A</kbd> selects all,{' '}
            <kbd>Shift</kbd>+click selects a range
          </li>
          <li>
            Number filters: <code>&gt;100</code>, <code>&lt;=5</code>, <code>10..20</code>. Dates:{' '}
            <code>&gt;2026-01-01</code>. Status values: {statusSummary}.
          </li>
        </ul>
      </details>
    </div>
  );
}
