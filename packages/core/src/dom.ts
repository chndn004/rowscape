import type { Grid } from './grid.js';

/**
 * Connects a rendered grid element to its Grid: viewport measuring, scrolling, keyboard, focus,
 * and delegated pointer/input events. Adapters only render markup with `data-rs-*` attributes,
 * so every framework gets identical behavior.
 *
 * Markup contract:
 * - root: `.rs-grid` (the scroll container), containing `.rs-head`
 * - cells: `data-rs-row` (visible row index, -1 for header) and `data-rs-col` (column index)
 * - controls: `data-rs-action` = sort | resize | filter | select-row | select-all | toggle-group | editor,
 *   plus `data-rs-column` (column id), `data-rs-row-id` or `data-rs-group` where relevant
 *
 * Returns a function that disconnects everything.
 */
export function connectGrid<T>(grid: Grid<T>, root: HTMLElement): () => void {
  const cleanups: Array<() => void> = [];
  const on = <K extends keyof HTMLElementEventMap>(
    type: K,
    handler: (event: HTMLElementEventMap[K]) => void,
    options?: AddEventListenerOptions,
  ) => {
    root.addEventListener(type, handler, options);
    cleanups.push(() => root.removeEventListener(type, handler, options));
  };

  // --- Viewport -------------------------------------------------------------

  const measure = () => {
    const head = root.querySelector<HTMLElement>('.rs-head');
    grid.setViewport({
      width: root.clientWidth,
      height: root.clientHeight,
      headerHeight: head?.offsetHeight ?? 0,
      scrollTop: root.scrollTop,
      scrollLeft: root.scrollLeft,
    });
  };
  const resizeObserver = new ResizeObserver(measure);
  resizeObserver.observe(root);
  cleanups.push(() => resizeObserver.disconnect());

  on('scroll', () => grid.setViewport({ scrollTop: root.scrollTop, scrollLeft: root.scrollLeft }), {
    passive: true,
  });

  grid.setScrollHandler(({ top, left }) => {
    if (top !== undefined) root.scrollTop = top;
    if (left !== undefined) root.scrollLeft = left;
    grid.setViewport({ scrollTop: root.scrollTop, scrollLeft: root.scrollLeft });
  });
  cleanups.push(() => grid.setScrollHandler(null));

  // --- Keyboard -------------------------------------------------------------

  on('keydown', (event) => {
    const target = event.target as HTMLElement;
    if (target.closest('[data-rs-action="filter"]')) return;
    if (
      grid.handleKey({
        key: event.key,
        shiftKey: event.shiftKey,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
      })
    ) {
      event.preventDefault();
    }
  });

  // --- Pointer ------------------------------------------------------------------

  const cellOf = (target: EventTarget | null) =>
    (target as HTMLElement | null)?.closest<HTMLElement>('[data-rs-col]') ?? null;
  const position = (cell: HTMLElement) => ({
    row: Number(cell.dataset['rsRow']),
    col: Number(cell.dataset['rsCol']),
  });

  on('mousedown', (event) => {
    const cell = cellOf(event.target);
    if (
      !cell ||
      (event.target as HTMLElement).closest(
        '[data-rs-action="filter"], [data-rs-action="editor"], [data-rs-action="resize"]',
      )
    ) {
      return;
    }
    grid.focusCell(position(cell), { scroll: false });
  });

  on('click', (event) => {
    const target = event.target as HTMLElement;
    const action = target.closest<HTMLElement>('[data-rs-action]');
    switch (action?.dataset['rsAction']) {
      case 'sort':
        grid.toggleSort(action.dataset['rsColumn']!, event.shiftKey);
        return;
      case 'toggle-group':
        grid.toggleGroup(action.dataset['rsGroup']!);
        return;
      case 'select-row':
        grid.toggleRowSelected(action.dataset['rsRowId']!);
        return;
      case 'select-all':
        grid.toggleAllSelected();
        return;
      case 'filter':
      case 'editor':
      case 'resize':
        return;
    }
    const cell = cellOf(target);
    if (cell) {
      const { row } = position(cell);
      if (row >= 0) grid.clickRow(row, event);
    }
  });

  on('dblclick', (event) => {
    const cell = cellOf(event.target);
    if (!cell) return;
    const pos = position(cell);
    if (pos.row >= 0) grid.startEdit(pos);
  });

  // Column resizing by dragging the header edge.
  on('pointerdown', (event) => {
    const handle = (event.target as HTMLElement).closest<HTMLElement>('[data-rs-action="resize"]');
    if (!handle || event.button !== 0) return;
    event.preventDefault();
    const columnId = handle.dataset['rsColumn']!;
    const startX = event.clientX;
    const startWidth = handle.parentElement!.getBoundingClientRect().width;
    handle.setPointerCapture(event.pointerId);
    const move = (e: PointerEvent) =>
      grid.setColumnWidth(columnId, startWidth + e.clientX - startX);
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  });

  // --- Inputs (filters and the cell editor) ------------------------------------

  on('input', (event) => {
    const input = event.target as HTMLInputElement | HTMLSelectElement;
    const action = input.dataset['rsAction'];
    if (action === 'filter') grid.setFilter(input.dataset['rsColumn']!, input.value);
    else if (action === 'editor') grid.setDraft(input.value);
  });

  on('change', (event) => {
    // <select> filters fire change (and input) on selection.
    const input = event.target as HTMLSelectElement;
    if (input.tagName === 'SELECT' && input.dataset['rsAction'] === 'filter') {
      grid.setFilter(input.dataset['rsColumn']!, input.value);
    }
  });

  on(
    'blur',
    (event) => {
      // Clicking away commits the edit, like a spreadsheet.
      if ((event.target as HTMLElement).dataset['rsAction'] === 'editor') grid.commitEdit();
    },
    { capture: true },
  );

  // --- Focus sync ----------------------------------------------------------------

  // Virtualization unmounts the focused cell when it scrolls out of the rendered window, and the
  // browser then moves focus to <body>. Remember that the grid had focus so it can be restored
  // to the new focused cell; a pointer press outside the grid releases it.
  let gridHasFocus = false;
  on('focusin', () => {
    gridHasFocus = true;
  });
  on('focusout', (event) => {
    const next = event.relatedTarget as Node | null;
    if (next && !root.contains(next)) gridHasFocus = false;
  });
  const onDocumentPointerDown = (event: PointerEvent) => {
    if (!root.contains(event.target as Node)) gridHasFocus = false;
  };
  document.addEventListener('pointerdown', onDocumentPointerDown, true);
  cleanups.push(() => document.removeEventListener('pointerdown', onDocumentPointerDown, true));

  // Keys pressed while focus fell to <body> still belong to the grid.
  const onDocumentKeyDown = (event: KeyboardEvent) => {
    if (
      !gridHasFocus ||
      (event.target !== document.body && event.target !== document.documentElement)
    )
      return;
    if (grid.handleKey(event)) event.preventDefault();
  };
  document.addEventListener('keydown', onDocumentKeyDown);
  cleanups.push(() => document.removeEventListener('keydown', onDocumentKeyDown));

  // After a state change the framework re-renders; on the next frame, move DOM focus to the
  // focused cell (or the editor) if the grid has focus.
  let frame = 0;
  let previousEditing = false;
  const syncFocus = () => {
    frame = 0;
    const { focus, editing } = grid.getState();
    const active = document.activeElement as HTMLElement | null;
    const focusLost = !active || active === document.body;
    const focusInGrid = (!!active && root.contains(active)) || (gridHasFocus && focusLost);

    if (editing) {
      const editor = root.querySelector<HTMLInputElement>('[data-rs-action="editor"]');
      if (editor && active !== editor) {
        editor.focus({ preventScroll: true });
        // Opened with Enter/F2/double-click: select the value. Opened by typing: caret at the end.
        if (editor.value.length > 1) editor.select();
        else editor.setSelectionRange(editor.value.length, editor.value.length);
      }
      previousEditing = true;
      return;
    }

    if (!focus || (!focusInGrid && !previousEditing)) {
      previousEditing = false;
      return;
    }
    previousEditing = false;
    if (active?.closest('[data-rs-action="filter"]')) return;
    const cell = root.querySelector<HTMLElement>(
      `[data-rs-row="${focus.row}"][data-rs-col="${focus.col}"]`,
    );
    if (cell && active !== cell) cell.focus({ preventScroll: true });
  };
  cleanups.push(
    grid.subscribe(() => {
      if (!frame) frame = requestAnimationFrame(syncFocus);
    }),
  );
  cleanups.push(() => cancelAnimationFrame(frame));

  measure();
  return () => {
    for (const cleanup of cleanups) cleanup();
  };
}
