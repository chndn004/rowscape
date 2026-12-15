# 1. Headless core, DOM behavior in core, thin adapters

- **Status:** Accepted
- **Date:** 2026-12-15

## Context

Rowscape ships React and Angular adapters. Grids have a lot of behavior: virtualization, keyboard
navigation, focus management, selection, editing, resizing. Implementing it twice means two sets
of bugs and two behaviors that slowly drift apart.

## Decision

Three layers, each depending only on the one below:

1. **`Grid` (core, no DOM):** state, the row model pipeline, and a **view model**:
   exactly which columns and rows to render, their positions, focus, selection and edit state.
   Pure TypeScript, unit-tested in Node.
2. **`connectGrid(grid, element)` (core, DOM, no framework):** measures the viewport, handles
   scrolling, keyboard input, focus syncing, and delegated pointer/input events. It reads
   `data-rs-*` attributes from the markup, for example `data-rs-action="sort"`.
3. **Adapters (React, Angular):** render the view model as markup and nothing else. Neither adapter
   has an event handler of its own.

The markup and CSS classes are a contract shared by both adapters, with one stylesheet
(`@chandan-labs/grid/styles.css`).

## Consequences

- **Parity by construction.** The same Playwright suite runs against both demos (26 tests).
  The Angular adapter passed all 13 tests the first time it ran, because no behavior was rewritten.
- A new adapter (Vue, Svelte, Web Components) is roughly 300 lines of templates.
- Custom cells are framework-native: `renderCell` in React, `<ng-template rsCell>` in Angular.
- The markup contract is public API: renaming a `data-rs-*` attribute is a breaking change.
