<h1 align="center">Rowscape</h1>

<p align="center">
  A fast, accessible data grid for <b>React</b> and <b>Angular</b>, built on one headless engine.<br/>
  100k+ rows · virtualized rows and columns · sorting · filtering · grouping · selection · editing
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@chandan-labs/grid-react"><img src="https://img.shields.io/npm/v/@chandan-labs/grid-react.svg?label=grid-react&logo=npm" alt="npm: @chandan-labs/grid-react"/></a>
  <a href="https://www.npmjs.com/package/@chandan-labs/grid-angular"><img src="https://img.shields.io/npm/v/@chandan-labs/grid-angular.svg?label=grid-angular&logo=npm" alt="npm: @chandan-labs/grid-angular"/></a>
  <a href="https://github.com/chndn004/rowscape/actions/workflows/ci.yml"><img src="https://github.com/chndn004/rowscape/actions/workflows/ci.yml/badge.svg" alt="CI"/></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT license"/></a>
</p>

<p align="center">
  <a href="https://chndn004.github.io/rowscape/"><b>React demo</b></a> ·
  <a href="https://chndn004.github.io/rowscape/angular/"><b>Angular demo</b></a> ·
  <a href="#benchmarks">Benchmarks</a> ·
  <a href="./docs/adr">Architecture decisions</a>
</p>

<p align="center"><sub>Rowscape is published as <code>@chandan-labs/grid</code>, <code>@chandan-labs/grid-react</code> and <code>@chandan-labs/grid-angular</code>.</sub></p>

---

## Features

- **Virtualized rows and columns.** About 30 rows are in the DOM whether you have 1,000 or 1,000,000.
  Past the browser's maximum element height, scroll space is compressed so every row stays reachable.
- **Multi-column sorting** (Shift+click), stable, with empty values always last.
- **Filters with a small syntax:** text contains, option lists, `>100`, `<=5`, `10..20`,
  `>2026-01-01`. Invalid filters are flagged instead of hiding every row.
- **Grouping** on several levels, with `sum`, `avg`, `min`, `max` and `count` aggregates, and
  expand/collapse.
- **Row selection:** single or multi, Ctrl/⌘+click, Shift+click ranges, select-all for filtered rows.
- **Inline editing** with parsing and validation by type. Errors keep the editor open.
- **Pinned columns** on either side, and **column resizing** by mouse or keyboard.
- **Accessible:** the ARIA grid pattern with a single tab stop, full keyboard support, and
  focus that survives virtualization ([ADR 0003](./docs/adr/0003-accessibility.md)).
- **Themeable** with CSS variables. Uses [`@chandan-labs/ui`](https://github.com/chndn004/ui) design
  tokens automatically when they're on the page, and supports dark mode.

## Quick start

### React

```bash
npm install @chandan-labs/grid-react
```

```tsx
import '@chandan-labs/grid-react/styles.css';
import { DataGrid, useGrid, type ColumnDef } from '@chandan-labs/grid-react';

const columns: ColumnDef<Order>[] = [
  { id: 'id', header: 'Order', value: (o) => o.id, pin: 'left' },
  { id: 'customer', header: 'Customer', value: (o) => o.customer, editable: true },
  { id: 'total', header: 'Total', value: (o) => o.total, type: 'number', aggregate: 'sum' },
];

function Orders({ orders }: { orders: Order[] }) {
  const grid = useGrid({ data: orders, columns, getRowId: (o) => o.id, selection: 'multi' });
  return <DataGrid grid={grid} aria-label="Orders" style={{ height: 600 }} />;
}
```

### Angular

```bash
npm install @chandan-labs/grid-angular
```

```ts
import { Component } from '@angular/core';
import { createGrid, RsCellTemplate, RsDataGrid } from '@chandan-labs/grid-angular';

@Component({
  imports: [RsDataGrid, RsCellTemplate],
  template: `
    <rs-data-grid [grid]="grid" ariaLabel="Orders">
      <ng-template rsCell="status" [rsCellOf]="grid" let-order let-text="text">
        <span class="badge">{{ text }}</span>
      </ng-template>
    </rs-data-grid>
  `,
})
export class OrdersComponent {
  // `orders` and `columns` as in the React example.
  grid = createGrid({ data: orders, columns, getRowId: (o) => o.id, selection: 'multi' });
}
```

Add `@chandan-labs/grid-angular/styles.css` to your app's `styles`.

## Architecture

```mermaid
flowchart TB
  subgraph core["@chandan-labs/grid (no framework)"]
    G["Grid<br/>state · filter → sort → group → flatten<br/>view model"]
    D["connectGrid()<br/>scroll · keyboard · focus · pointer events"]
    D --> G
  end
  R["@chandan-labs/grid-react<br/>renders the view model"] --> G
  A["@chandan-labs/grid-angular<br/>renders the view model"] --> G
  R -. "markup with data-rs-*" .-> D
  A -. "markup with data-rs-*" .-> D
```

All behavior lives in the core. The adapters only turn the view model into markup, so both
frameworks behave identically: **one Playwright suite runs against both demos**
([ADR 0001](./docs/adr/0001-headless-core-thin-adapters.md)).

| Package                      | Description                                                              |
| ---------------------------- | ------------------------------------------------------------------------ |
| `@chandan-labs/grid`         | Engine, DOM behavior (`connectGrid`) and the shared stylesheet           |
| `@chandan-labs/grid-react`   | `<DataGrid>`, `useGrid`, `useGridView`, `renderCell`                     |
| `@chandan-labs/grid-angular` | `<rs-data-grid>`, `<ng-template rsCell>`, standalone, signals and OnPush |

## Benchmarks

`pnpm bench` measures the built package on generated orders data. Each value is the median of
several runs on a fresh grid, so caches don't hide the real cost.

| Operation                          | 100k rows |  1M rows |
| ---------------------------------- | --------: | -------: |
| Sort by number                     |   34.4 ms | 323.6 ms |
| Sort by text, 10 distinct values   |   18.6 ms | 207.8 ms |
| Sort by text, mostly unique values |   95.6 ms |   1.28 s |
| Filter by number range             |    2.7 ms |  37.0 ms |
| Group by country + sum             |    8.7 ms |  89.8 ms |
| Render one scroll frame            |     13 µs |    22 µs |

<sub>Node 24, Apple Silicon (arm64). Numbers vary by machine; run `pnpm bench` to reproduce.</sub>

In the browser, the e2e suite flings through 100k rows and checks frame times: **p95 ≈ 17–21 ms**
(one 60 Hz frame) for both adapters.

How it's fast ([ADR 0002](./docs/adr/0002-performance.md)):

- Rows flow through the pipeline as **indices**, and every stage is **cached by its inputs**.
- Sort columns become **integer ranks**; ranks and row index are **packed into one float64** and
  sorted with the native TypedArray sort, with no JavaScript comparator calls.
- Text uses a **natural sort key** instead of `Intl.Collator` when it's safe (tested to give the
  same order), and skips string hashing for mostly-unique columns. This made 1M unique names sort
  3× faster (4.1 s → 1.3 s).

## Keyboard

| Keys                                   | Action                    |
| -------------------------------------- | ------------------------- |
| Arrows, Home/End, PageUp/PageDown      | Move between cells        |
| Ctrl+Home / Ctrl+End                   | First / last row          |
| Enter on a header (Shift: add to sort) | Sort                      |
| Alt+← / Alt+→ on a header              | Resize column             |
| Enter, F2 or start typing              | Edit cell                 |
| Enter / Tab (Shift: reverse)           | Save edit and move        |
| Escape                                 | Cancel edit               |
| Space                                  | Select row / expand group |
| Ctrl+A                                 | Select all matching rows  |

## Development

```bash
pnpm install
pnpm dev            # React demo on :5173
pnpm dev:angular    # Angular demo on :4201
pnpm test           # unit tests (core engine, React adapter)
pnpm e2e            # Playwright against both demos
pnpm bench          # performance benchmarks
```

## Roadmap

- Web Worker sorting/filtering for very large data sets
- Variable row heights
- Column reordering by drag and drop
- `treegrid` semantics when grouping
- Vue adapter

## License

[MIT](./LICENSE) © Chandan Chatterjee
