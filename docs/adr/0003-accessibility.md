# 3. Accessibility: the ARIA grid pattern, with virtualization

- **Status:** Accepted
- **Date:** 2026-12-15

## Context

Virtualized grids are often inaccessible: rows that aren't rendered don't exist for assistive
technology, and focus is lost when the focused cell scrolls out of the DOM.

## Decision

Follow the [WAI-ARIA grid pattern](https://www.w3.org/WAI/ARIA/apg/patterns/grid/):

- `role="grid"` with `aria-rowcount` / `aria-colcount` for the **full** size, and
  `aria-rowindex` / `aria-colindex` on rendered rows and cells, so screen readers announce
  "row 51,204 of 100,002" correctly even though only ~30 rows exist in the DOM.
- **One tab stop** (roving `tabindex`): the grid is a single stop in the page's tab order, and
  arrow keys move inside it. Sort buttons, checkboxes and resize handles are `tabindex="-1"`;
  their actions have keyboard equivalents on the cell (Enter to sort, Space to select,
  Alt+←/→ to resize).
- `aria-sort` on headers, `aria-selected` on rows, `aria-expanded` on group rows,
  `aria-multiselectable` on the grid.
- Edit errors use `role="alert"` and `aria-describedby`; invalid filters use `aria-invalid`.
- A polite live region announces "N of M rows match the filters, K selected".

**Focus survives virtualization.** When the focused cell scrolls out of the rendered window, the
browser moves focus to `<body>` and further key presses would go nowhere. `connectGrid` remembers
that the grid had focus, routes keys pressed on `<body>` back to the grid, and restores focus to the
newly focused cell after it renders. A pointer press outside the grid releases it. An e2e test
covers this (Ctrl+End through 100k rows, then Ctrl+Home).

## Consequences

- Keyboard users can do everything mouse users can, including editing, selection and resizing.
- Group rows use `aria-expanded` on a `grid` rather than switching to `treegrid`; adopting
  `treegrid` semantics when grouping is on the roadmap.
