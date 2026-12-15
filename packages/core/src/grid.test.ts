import { createGrid, GROUP_COLUMN_ID, SELECT_COLUMN_ID, type Grid } from './grid.js';
import type { ColumnDef, GridOptions } from './types.js';

interface Person {
  id: string;
  name: string;
  team: string;
  age: number;
}

const people: Person[] = [
  { id: 'a', name: 'Ada', team: 'Core', age: 36 },
  { id: 'b', name: 'Grace', team: 'Infra', age: 45 },
  { id: 'c', name: 'Linus', team: 'Core', age: 28 },
  { id: 'd', name: 'Margaret', team: 'Infra', age: 33 },
  { id: 'e', name: 'Alan', team: 'Core', age: 41 },
];

const columns: ColumnDef<Person>[] = [
  {
    id: 'name',
    header: 'Name',
    value: (p) => p.name,
    editable: true,
    validate: (v) => (v ? null : 'Required'),
  },
  { id: 'team', header: 'Team', value: (p) => p.team, filterOptions: ['Core', 'Infra'] },
  {
    id: 'age',
    header: 'Age',
    value: (p) => p.age,
    type: 'number',
    aggregate: 'avg',
    editable: true,
  },
];

function setup(options: Partial<GridOptions<Person>> = {}) {
  const grid = createGrid<Person>({
    data: people,
    columns,
    getRowId: (p) => p.id,
    rowHeight: 30,
    ...options,
  });
  grid.setViewport({ width: 800, height: 330, headerHeight: 30, scrollTop: 0, scrollLeft: 0 });
  return grid;
}

const names = (grid: Grid<Person>) =>
  grid.getView().rows.map((r) => (r.kind === 'data' ? r.row.name : `[${r.label}]`));

describe('Grid view model', () => {
  it('exposes columns, rows and sizes', () => {
    const view = setup().getView();
    expect(view.center.map((c) => c.id)).toEqual(['name', 'team', 'age']);
    expect(view.rows).toHaveLength(5);
    expect(view.rowCount).toBe(5);
    expect(view.bodyHeight).toBe(150);
    expect(view.center.find((c) => c.id === 'age')?.align).toBe('end');
  });

  it('returns the same view object until something changes', () => {
    const grid = setup();
    const view = grid.getView();
    expect(grid.getView()).toBe(view);
    grid.toggleSort('age');
    expect(grid.getView()).not.toBe(view);
  });

  it('notifies subscribers', () => {
    const grid = setup();
    const listener = vi.fn();
    grid.subscribe(listener);
    grid.setFilter('name', 'a');
    expect(listener).toHaveBeenCalled();
  });

  it('only renders rows inside the viewport (plus overscan)', () => {
    const many = Array.from({ length: 10_000 }, (_, i) => ({
      id: `${i}`,
      name: `P${i}`,
      team: 'Core',
      age: i,
    }));
    const grid = setup({ data: many, overscanRows: 2 });
    expect(grid.getView().rows.length).toBe(12); // 300px body / 30px rows + 2 overscan
    grid.setViewport({ scrollTop: 30_000 });
    expect(grid.getView().rows[0]?.index).toBe(998);
  });
});

describe('sorting and filtering', () => {
  it('cycles ascending, descending, off', () => {
    const grid = setup();
    grid.toggleSort('age');
    expect(names(grid)).toEqual(['Linus', 'Margaret', 'Ada', 'Alan', 'Grace']);
    grid.toggleSort('age');
    expect(names(grid)[0]).toBe('Grace');
    grid.toggleSort('age');
    expect(names(grid)[0]).toBe('Ada');
  });

  it('supports multi-column sort with numbered indicators', () => {
    const grid = setup();
    grid.toggleSort('team');
    grid.toggleSort('age', true);
    expect(names(grid)).toEqual(['Linus', 'Ada', 'Alan', 'Margaret', 'Grace']);
    expect(grid.getView().center.map((c) => c.sortIndex)).toEqual([null, 1, 2]);
  });

  it('filters and reports invalid filter text without dropping rows', () => {
    const grid = setup();
    grid.setFilter('age', '>35');
    expect(grid.getView().matchingRowCount).toBe(3);
    grid.setFilter('age', '>>');
    expect(grid.getView().matchingRowCount).toBe(5);
    expect(grid.getView().center.find((c) => c.id === 'age')?.filterError).toMatch(/Try/);
  });
});

describe('grouping', () => {
  it('adds a pinned group column and group rows with aggregates', () => {
    const grid = setup();
    grid.setGrouping(['team']);
    const view = grid.getView();
    expect(view.left.map((c) => c.id)).toEqual([GROUP_COLUMN_ID]);
    expect(names(grid)).toEqual(['[Core]', 'Ada', 'Linus', 'Alan', '[Infra]', 'Grace', 'Margaret']);

    const coreRow = view.rows[0]!;
    const age = view.center.find((c) => c.id === 'age')!;
    expect(grid.cellText(age, coreRow)).toBe('35'); // avg(36, 28, 41)
    expect(grid.cellText(view.left[0]!, coreRow)).toBe('Core');
  });

  it('collapses and expands groups', () => {
    const grid = setup();
    grid.setGrouping(['team']);
    grid.toggleGroup('team=Core');
    expect(names(grid)).toEqual(['[Core]', '[Infra]', 'Grace', 'Margaret']);
    grid.collapseAll();
    expect(names(grid)).toEqual(['[Core]', '[Infra]']);
    grid.expandAll();
    expect(grid.getView().rowCount).toBe(7);
  });
});

describe('selection', () => {
  it('adds a pinned checkbox column in multi mode', () => {
    expect(
      setup({ selection: 'multi' })
        .getView()
        .left.map((c) => c.id),
    ).toEqual([SELECT_COLUMN_ID]);
  });

  it('supports click, Ctrl/⌘+click and Shift+click ranges', () => {
    const onSelectionChange = vi.fn();
    const grid = setup({ selection: 'multi', onSelectionChange });
    grid.clickRow(0);
    grid.clickRow(2, { metaKey: true });
    expect([...grid.getState().selection]).toEqual(['a', 'c']);
    grid.clickRow(4, { shiftKey: true });
    expect([...grid.getState().selection]).toEqual(['c', 'd', 'e']);
    expect(onSelectionChange).toHaveBeenCalledTimes(3);
  });

  it('selects all matching rows, then clears', () => {
    const grid = setup({ selection: 'multi' });
    grid.setFilter('team', 'Infra');
    grid.toggleAllSelected();
    expect(grid.getView()).toMatchObject({ allSelected: true, selectionCount: 2 });
    grid.toggleAllSelected();
    expect(grid.getView().selectionCount).toBe(0);
  });

  it('keeps one row at most in single mode', () => {
    const grid = setup({ selection: 'single' });
    grid.clickRow(0);
    grid.clickRow(1, { metaKey: true });
    expect([...grid.getState().selection]).toEqual(['b']);
  });
});

describe('keyboard navigation', () => {
  it('moves focus with arrows, Home/End and Ctrl+End', () => {
    const grid = setup();
    grid.focusCell({ row: 0, col: 0 });
    grid.handleKey({ key: 'ArrowDown' });
    grid.handleKey({ key: 'ArrowRight' });
    expect(grid.getState().focus).toEqual({ row: 1, col: 1 });
    grid.handleKey({ key: 'End' });
    expect(grid.getState().focus).toEqual({ row: 1, col: 2 });
    grid.handleKey({ key: 'End', ctrlKey: true });
    expect(grid.getState().focus).toEqual({ row: 4, col: 2 });
    grid.handleKey({ key: 'ArrowDown' });
    expect(grid.getState().focus).toEqual({ row: 4, col: 2 }); // clamped
  });

  it('sorts from the header row with Enter and resizes with Alt+arrows', () => {
    const grid = setup();
    grid.focusCell({ row: -1, col: 2 });
    expect(grid.handleKey({ key: 'Enter' })).toBe(true);
    expect(grid.getState().sorting).toEqual([{ columnId: 'age', desc: false }]);
    grid.handleKey({ key: 'ArrowRight', altKey: true });
    expect(grid.getView().center.find((c) => c.id === 'age')?.width).toBe(166);
  });

  it('asks the adapter to scroll the focused cell into view', () => {
    const many = Array.from({ length: 1000 }, (_, i) => ({
      id: `${i}`,
      name: `P${i}`,
      team: 'Core',
      age: i,
    }));
    const grid = setup({ data: many });
    const scroll = vi.fn();
    grid.setScrollHandler(scroll);
    grid.focusCell({ row: 50, col: 0 });
    expect(scroll).toHaveBeenCalledWith({ top: 51 * 30 - 300 });
  });

  it('toggles groups with Enter and selection with Space', () => {
    const grid = setup({ selection: 'multi' });
    grid.setGrouping(['team']);
    grid.focusCell({ row: 0, col: 0 });
    grid.handleKey({ key: 'Enter' });
    expect(grid.getView().rowCount).toBe(4);
    grid.focusCell({ row: 2, col: 2 });
    grid.handleKey({ key: ' ' });
    expect([...grid.getState().selection]).toEqual(['b']);
  });
});

describe('editing', () => {
  it('starts with Enter, commits with Enter and moves down', () => {
    const onEdit = vi.fn();
    const grid = setup({ onEdit });
    grid.focusCell({ row: 0, col: 2 });
    grid.handleKey({ key: 'Enter' });
    expect(grid.getState().editing).toMatchObject({ rowId: 'a', columnId: 'age', draft: '36' });
    grid.setDraft('37');
    grid.handleKey({ key: 'Enter' });
    expect(onEdit).toHaveBeenCalledWith({ row: people[0], rowId: 'a', columnId: 'age', value: 37 });
    expect(grid.getState()).toMatchObject({ editing: null, focus: { row: 1, col: 2 } });
  });

  it('starts editing by typing, replacing the value', () => {
    const grid = setup();
    grid.focusCell({ row: 0, col: 0 });
    grid.handleKey({ key: 'Z' });
    expect(grid.getState().editing?.draft).toBe('Z');
  });

  it('keeps the editor open with a message when input is invalid', () => {
    const onEdit = vi.fn();
    const grid = setup({ onEdit });
    grid.startEdit({ row: 0, col: 2 }, 'abc');
    expect(grid.commitEdit()).toBe(false);
    expect(grid.getState().editing?.error).toBe('Enter a number');

    grid.startEdit({ row: 0, col: 0 }, '');
    grid.commitEdit();
    expect(grid.getState().editing?.error).toBe('Required');
    expect(onEdit).not.toHaveBeenCalled();
  });

  it('cancels with Escape and refuses read-only cells', () => {
    const grid = setup();
    grid.startEdit({ row: 0, col: 0 });
    grid.handleKey({ key: 'Escape' });
    expect(grid.getState().editing).toBeNull();
    expect(grid.startEdit({ row: 0, col: 1 })).toBe(false);
  });
});

describe('columns', () => {
  it('clamps resized widths and moves pinned columns to their side', () => {
    const grid = setup();
    grid.setColumnWidth('name', 10);
    expect(grid.getView().center[0]?.width).toBe(48);
    grid.setColumnPin('age', 'right');
    const view = grid.getView();
    expect(view.right.map((c) => c.id)).toEqual(['age']);
    expect(view.rightWidth).toBe(150);
  });
});
