import { act, render, screen, within } from '@testing-library/react';
import { useEffect } from 'react';
import { DataGrid } from './DataGrid.js';
import { useGrid, useGridView } from './useGrid.js';
import type { ColumnDef } from '@chandan-labs/grid';

interface Fruit {
  id: string;
  name: string;
  price: number;
}

const fruits: Fruit[] = [
  { id: '1', name: 'Apple', price: 1.2 },
  { id: '2', name: 'Banana', price: 0.5 },
  { id: '3', name: 'Cherry', price: 3 },
];

const columns: ColumnDef<Fruit>[] = [
  { id: 'name', header: 'Name', value: (f) => f.name },
  { id: 'price', header: 'Price', value: (f) => f.price, type: 'number' },
];

let latest: ReturnType<typeof useGrid<Fruit>> | null = null;

function Harness({
  renderPrice = false,
  onGrid,
}: {
  renderPrice?: boolean;
  onGrid: (grid: ReturnType<typeof useGrid<Fruit>>) => void;
}) {
  // Inline getRowId on purpose: it must not cause a render loop.
  const grid = useGrid({ data: fruits, columns, getRowId: (f) => f.id, selection: 'multi' });
  const view = useGridView(grid);
  useEffect(() => {
    onGrid(grid);
  }, [grid, onGrid]);
  return (
    <>
      <output>{view.matchingRowCount} rows</output>
      <DataGrid
        grid={grid}
        aria-label="Fruit"
        renderCell={({ column, text }) =>
          renderPrice && column.id === 'price' ? <b>{`$${text}`}</b> : undefined
        }
      />
    </>
  );
}

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

function renderGrid(props?: { renderPrice?: boolean }) {
  const result = render(<Harness {...props} onGrid={(g) => (latest = g)} />);
  // jsdom has no layout, so give the grid a viewport explicitly.
  act(() => latest!.setViewport({ width: 800, height: 400, headerHeight: 80 }));
  return result;
}

describe('DataGrid', () => {
  it('renders an accessible grid with header and data rows', () => {
    renderGrid();
    const grid = screen.getByRole('grid', { name: 'Fruit' });
    expect(grid).toHaveAttribute('aria-rowcount', '5');
    expect(grid).toHaveAttribute('aria-multiselectable', 'true');
    expect(within(grid).getByRole('columnheader', { name: 'Price' })).toHaveAttribute(
      'aria-sort',
      'none',
    );
    expect(within(grid).getByText('Banana')).toBeInTheDocument();
    expect(within(grid).getByRole('checkbox', { name: 'Select all rows' })).toBeInTheDocument();
  });

  it('re-renders from grid state changes, including the useGridView hook', () => {
    renderGrid();
    act(() => latest!.setFilter('name', 'an'));
    expect(screen.getByText('1 rows')).toBeInTheDocument();
    expect(screen.queryByText('Apple')).not.toBeInTheDocument();
  });

  it('marks sorted headers', () => {
    renderGrid();
    act(() => latest!.toggleSort('price', false));
    expect(screen.getByRole('columnheader', { name: /Price/ })).toHaveAttribute(
      'aria-sort',
      'ascending',
    );
  });

  it('uses custom cell renderers', () => {
    renderGrid({ renderPrice: true });
    expect(screen.getByText('$1.2')).toBeInTheDocument();
  });

  it('gives exactly one cell a tab stop', () => {
    const { container } = renderGrid();
    expect(container.querySelectorAll('[role="grid"] [tabindex="0"]')).toHaveLength(1);
    act(() => latest!.focusCell({ row: 1, col: 1 }));
    const stops = container.querySelectorAll('[role="grid"] [tabindex="0"]');
    expect(stops).toHaveLength(1);
    expect(stops[0]).toHaveAttribute('data-rs-row', '1');
  });
});
