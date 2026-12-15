import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  contentChildren,
  Directive,
  effect,
  inject,
  input,
  signal,
  TemplateRef,
  viewChild,
  type ElementRef,
} from '@angular/core';
import {
  connectGrid,
  type ColumnView,
  type DataRowView,
  type Grid,
  type GridView,
  type RowView,
} from '@chandan-labs/grid';

export interface CellTemplateContext<T> {
  /** The row's data. */
  $implicit: T;
  row: DataRowView<T>;
  column: ColumnView<T>;
  /** The formatted text the grid would show. */
  text: string;
}

/**
 * Custom content for one column's data cells:
 * `<ng-template rsCell="status" [rsCellOf]="grid" let-order let-text="text">…</ng-template>`
 *
 * `rsCellOf` is optional; pass the grid to type `let-` variables under strict templates.
 */
@Directive({ selector: 'ng-template[rsCell]' })
export class RsCellTemplate<T = unknown> {
  readonly columnId = input.required<string>({ alias: 'rsCell' });
  /** Only used for type inference of the template context. */
  readonly of = input<Grid<T>>(undefined as unknown as Grid<T>, { alias: 'rsCellOf' });
  readonly template = inject<TemplateRef<CellTemplateContext<T>>>(TemplateRef);

  static ngTemplateContextGuard<T>(
    _dir: RsCellTemplate<T>,
    _ctx: unknown,
  ): _ctx is CellTemplateContext<T> {
    return true;
  }
}

interface Section<T> {
  className: string;
  width: number;
  columns: ColumnView<T>[];
}

const HEADER_ROWS = 2;

/**
 * Renders a Rowscape grid. All behavior (scrolling, keyboard, selection, editing) comes from
 * `connectGrid` in @chandan-labs/grid, so this component only maps the view model to markup.
 * The markup matches the React adapter, so both share one stylesheet and one e2e suite.
 */
@Component({
  selector: 'rs-data-grid',
  imports: [NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display: contents' },
  templateUrl: './data-grid.html',
})
export class RsDataGrid<T> {
  readonly grid = input.required<Grid<T>>();
  readonly ariaLabel = input.required<string>();
  readonly gridClass = input<string>('');
  readonly emptyMessage = input('No rows match the current filters.');

  private readonly cellTemplates = contentChildren(RsCellTemplate);
  private readonly root = viewChild<ElementRef<HTMLElement>>('root');

  protected readonly view = signal<GridView<T> | null>(null);
  protected readonly headerRows = HEADER_ROWS;

  protected readonly sections = computed<Section<T>[]>(() => {
    const v = this.view();
    if (!v) return [];
    return [
      { className: 'rs-left', width: v.leftWidth, columns: v.left },
      { className: 'rs-center', width: v.centerWidth, columns: v.center },
      { className: 'rs-right', width: v.rightWidth, columns: v.right },
    ].filter((s) => s.className === 'rs-center' || s.width > 0);
  });

  protected readonly templates = computed(() => {
    const map = new Map<string, TemplateRef<CellTemplateContext<T>>>();
    for (const t of this.cellTemplates()) {
      map.set(t.columnId(), t.template as unknown as TemplateRef<CellTemplateContext<T>>);
    }
    return map;
  });

  constructor() {
    effect((onCleanup) => {
      const grid = this.grid();
      this.view.set(grid.getView());
      onCleanup(grid.subscribe(() => this.view.set(grid.getView())));
    });

    effect((onCleanup) => {
      const element = this.root()?.nativeElement;
      if (element) onCleanup(connectGrid(this.grid(), element));
    });
  }

  protected tabIndex(view: GridView<T>, row: number, col: number): number {
    const focus = view.focus;
    return (focus?.row === row && focus.col === col) || (!focus && row === -1 && col === 0)
      ? 0
      : -1;
  }

  protected isFocused(view: GridView<T>, row: number, col: number): string | null {
    return view.focus?.row === row && view.focus.col === col ? 'true' : null;
  }

  protected cellClass(view: GridView<T>, row: RowView<T> | null, column: ColumnView<T>): string {
    let cls = column.align === 'end' ? 'rs-cell rs-align-end' : 'rs-cell';
    if (!row) return `${cls} rs-header-cell`;
    if (column.kind === 'select') return `${cls} rs-select-cell`;
    if (column.kind === 'group') return `${cls} rs-group-cell`;
    if (this.isEditing(view, row, column)) cls += ' rs-editing';
    return cls;
  }

  protected left(column: ColumnView<T>): number | null {
    return column.pin === null ? column.left : null;
  }

  protected sortAria(column: ColumnView<T>): string | null {
    if (!column.sortable) return null;
    return column.sort === 'asc' ? 'ascending' : column.sort === 'desc' ? 'descending' : 'none';
  }

  protected isEditing(view: GridView<T>, row: RowView<T>, column: ColumnView<T>): boolean {
    return (
      row.kind === 'data' && view.editing?.rowId === row.id && view.editing.columnId === column.id
    );
  }

  protected asData(row: RowView<T>): DataRowView<T> {
    return row as DataRowView<T>;
  }

  protected text(column: ColumnView<T>, row: RowView<T>): string {
    return this.grid().cellText(column, row);
  }

  protected placeholder(column: ColumnView<T>): string {
    return column.type === 'number'
      ? '>100, 5..10'
      : column.type === 'date'
        ? '>2026-01-01'
        : 'Filter…';
  }

  protected status(view: GridView<T>): string {
    const base =
      view.matchingRowCount === view.totalRowCount
        ? `${view.totalRowCount} rows`
        : `${view.matchingRowCount} of ${view.totalRowCount} rows match the filters`;
    return view.selectionCount > 0 ? `${base}, ${view.selectionCount} selected` : base;
  }
}
