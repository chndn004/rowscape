import { Component, computed, signal } from '@angular/core';
import {
  createGrid,
  RsCellTemplate,
  RsDataGrid,
  type EditEvent,
  type GridView,
} from '@chandan-labs/grid-angular';
import {
  applyEdit,
  generateOrders,
  GROUPINGS,
  orderColumns,
  STATUSES,
  type Order,
} from 'demo-data';

const SIZES: Record<string, number> = {
  '1,000': 1_000,
  '100,000': 100_000,
  '1,000,000': 1_000_000,
};

@Component({
  selector: 'app-root',
  imports: [RsDataGrid, RsCellTemplate],
  template: `
    <div class="page">
      <header class="hero">
        <div>
          <h1>Rowscape <span class="tag">Angular</span></h1>
          <p>
            The same headless engine as the React demo, rendered by the Angular adapter with signals
            and OnPush. Virtualized rows and columns, multi-sort, filters, grouping with aggregates,
            selection and inline editing, all from the keyboard.
          </p>
        </div>
        <nav aria-label="Demos">
          <a href="https://github.com/chndn004/rowscape">GitHub</a>
          <a href="../">React demo</a>
        </nav>
      </header>

      <section class="toolbar" aria-label="Grid options">
        <label>
          Rows
          <select (change)="changeSize($any($event.target).value)">
            @for (label of sizeLabels; track label) {
              <option [selected]="label === size()">{{ label }}</option>
            }
          </select>
        </label>
        <label>
          Group by
          <select (change)="changeGrouping($any($event.target).value)">
            @for (name of groupingNames; track name) {
              <option [selected]="name === grouping()">{{ name }}</option>
            }
          </select>
        </label>
        @if (grouping() !== 'None') {
          <button type="button" class="btn" (click)="grid.expandAll()">Expand all</button>
          <button type="button" class="btn" (click)="grid.collapseAll()">Collapse all</button>
        }
        <button
          type="button"
          class="btn btn-ghost"
          [disabled]="view().selectionCount === 0"
          (click)="grid.clearSelection()"
        >
          Clear selection
        </button>
        <p class="stats" aria-hidden="true">{{ stats() }}</p>
      </section>

      <rs-data-grid [grid]="grid" ariaLabel="Orders" gridClass="orders-grid">
        <ng-template rsCell="status" [rsCellOf]="grid" let-order let-text="text">
          <span [class]="'status status-' + order.status.toLowerCase()">{{ text }}</span>
        </ng-template>
        <ng-template rsCell="priority" [rsCellOf]="grid" let-order>
          @if (order.priority) {
            <span class="priority">★ Priority</span>
          }
        </ng-template>
      </rs-data-grid>

      <details class="help">
        <summary>Keyboard shortcuts and filter syntax</summary>
        <ul>
          <li>
            <kbd>Arrows</kbd>, <kbd>Home</kbd>/<kbd>End</kbd>, <kbd>PgUp</kbd>/<kbd>PgDn</kbd>,
            <kbd>Ctrl</kbd>+<kbd>Home</kbd>/<kbd>End</kbd>: move between cells
          </li>
          <li>
            Header: <kbd>Enter</kbd> sorts (<kbd>Shift</kbd>+<kbd>Enter</kbd> adds to the sort),
            <kbd>Alt</kbd>+<kbd>←</kbd>/<kbd>→</kbd> resizes
          </li>
          <li>
            <kbd>Enter</kbd>, <kbd>F2</kbd> or typing edits a cell; <kbd>Enter</kbd>/<kbd>Tab</kbd>
            saves, <kbd>Esc</kbd> cancels
          </li>
          <li>
            <kbd>Space</kbd> selects a row, <kbd>Ctrl</kbd>+<kbd>A</kbd> selects all,
            <kbd>Shift</kbd>+click selects a range
          </li>
          <li>
            Number filters: <code>&gt;100</code>, <code>&lt;=5</code>, <code>10..20</code>. Dates:
            <code>&gt;2026-01-01</code>. Status values: {{ statuses }}.
          </li>
        </ul>
      </details>
    </div>
  `,
})
export class App {
  protected readonly sizeLabels = Object.keys(SIZES);
  protected readonly groupingNames = Object.keys(GROUPINGS);
  protected readonly statuses = STATUSES.join(', ');
  protected readonly size = signal('100,000');
  protected readonly grouping = signal('None');
  private readonly generationMs = signal<number | null>(null);
  private data = generateOrders(SIZES['100,000']!);

  protected readonly grid = createGrid<Order>({
    data: this.data,
    columns: orderColumns,
    getRowId: (o) => o.id,
    selection: 'multi',
    onEdit: (edit: EditEvent<Order>) => {
      this.data = applyEdit(this.data, edit.rowId, edit.columnId, edit.value);
      this.grid.setOptions({ data: this.data });
    },
  });

  protected readonly view = signal<GridView<Order>>(this.grid.getView());
  protected readonly stats = computed(() => {
    const v = this.view();
    let text = `${v.matchingRowCount.toLocaleString()} of ${v.totalRowCount.toLocaleString()} rows`;
    if (v.selectionCount > 0) text += ` · ${v.selectionCount.toLocaleString()} selected`;
    const ms = this.generationMs();
    if (ms !== null) text += ` · generated in ${ms} ms`;
    return text;
  });

  constructor() {
    this.grid.subscribe(() => this.view.set(this.grid.getView()));
  }

  protected changeSize(label: string) {
    const start = performance.now();
    this.data = generateOrders(SIZES[label] ?? 100_000);
    this.grid.setOptions({ data: this.data });
    this.generationMs.set(Math.round(performance.now() - start));
    this.size.set(label);
  }

  protected changeGrouping(name: string) {
    this.grouping.set(name);
    this.grid.setGrouping(GROUPINGS[name] ?? []);
  }
}
