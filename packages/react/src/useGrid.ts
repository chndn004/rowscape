import { createGrid, type Grid, type GridOptions, type GridView } from '@chandan-labs/grid';
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';

/**
 * Creates a grid once and keeps its options in sync.
 *
 * Callbacks (`getRowId`, `onEdit`, `onSelectionChange`) can be inline functions: the grid calls
 * the latest ones through stable wrappers. `data` and `columns` must keep their identity between
 * renders unless they actually change (keep them in state or `useMemo`), because a new array
 * invalidates the grid's cached sort keys and re-renders it.
 */
export function useGrid<T>(options: GridOptions<T>): Grid<T> {
  const latest = useRef(options);
  useLayoutEffect(() => {
    latest.current = options;
  });

  // The wrappers read `latest` when the grid calls them, which can be during render (getView
  // computes row ids). That's safe: these callbacks are pure or event-driven, and `latest` is at
  // most one commit behind.
  /* eslint-disable react-hooks/refs */
  const [grid] = useState(() =>
    createGrid<T>({
      ...options,
      getRowId: (row) => latest.current.getRowId(row),
      onEdit: (event) => latest.current.onEdit?.(event),
      onSelectionChange: (selected) => latest.current.onSelectionChange?.(selected),
    }),
  );
  /* eslint-enable react-hooks/refs */

  const { data, columns, selection, rowHeight } = options;
  useLayoutEffect(() => {
    grid.setOptions({ data, columns, selection, rowHeight });
  }, [grid, data, columns, selection, rowHeight]);

  return grid;
}

/** Subscribes to the grid's view model, e.g. for toolbars showing row or selection counts. */
export function useGridView<T>(grid: Grid<T>): GridView<T> {
  return useSyncExternalStore(grid.subscribe, grid.getView, grid.getView);
}
