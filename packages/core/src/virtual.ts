/**
 * Browsers cap element heights (about 16.7M px in Chrome; Firefox is lower). Past this height
 * the scroll space is compressed: the scrollbar maps proportionally onto the real content.
 */
export const MAX_SCROLL_HEIGHT = 8_000_000;

export interface VerticalWindow {
  /** First rendered row (inclusive). */
  start: number;
  /** Last rendered row (exclusive). */
  end: number;
  /** Height of the scrollable body element. */
  scrollHeight: number;
  /** Subtract from a row's real top (index × rowHeight) to get its rendered top. */
  offset: number;
}

export function verticalWindow(
  rowCount: number,
  rowHeight: number,
  viewportHeight: number,
  scrollTop: number,
  overscan: number,
): VerticalWindow {
  const realHeight = rowCount * rowHeight;
  const scrollHeight = Math.min(realHeight, MAX_SCROLL_HEIGHT);
  const virtualTop = toVirtualTop(scrollTop, realHeight, scrollHeight, viewportHeight);

  const first = Math.floor(virtualTop / rowHeight);
  const last = Math.ceil((virtualTop + viewportHeight) / rowHeight);
  return {
    start: Math.max(0, first - overscan),
    end: Math.min(rowCount, last + overscan),
    scrollHeight,
    offset: virtualTop - scrollTop,
  };
}

function toVirtualTop(
  scrollTop: number,
  realHeight: number,
  scrollHeight: number,
  viewport: number,
) {
  const clamped = Math.max(0, Math.min(scrollTop, Math.max(0, scrollHeight - viewport)));
  if (realHeight <= scrollHeight) return clamped;
  const maxScroll = scrollHeight - viewport;
  return maxScroll > 0 ? (clamped / maxScroll) * (realHeight - viewport) : 0;
}

/** The scrollTop that shows real content offset `virtualTop` at the top of the viewport. */
export function scrollTopFor(
  virtualTop: number,
  realHeight: number,
  scrollHeight: number,
  viewport: number,
): number {
  if (realHeight <= scrollHeight) return virtualTop;
  const realMax = realHeight - viewport;
  return realMax > 0 ? (virtualTop / realMax) * (scrollHeight - viewport) : 0;
}

/** Left offset of each column plus the total width, as a prefix-sum array of length n + 1. */
export function prefixOffsets(widths: readonly number[]): number[] {
  const offsets = new Array<number>(widths.length + 1);
  offsets[0] = 0;
  for (let i = 0; i < widths.length; i++) offsets[i + 1] = offsets[i]! + widths[i]!;
  return offsets;
}

/** Index of the column containing position x (binary search over prefix offsets). */
function columnAt(offsets: readonly number[], x: number): number {
  let lo = 0;
  let hi = offsets.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (offsets[mid]! <= x) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export function horizontalWindow(
  offsets: readonly number[],
  viewportWidth: number,
  scrollLeft: number,
  overscan: number,
): { start: number; end: number } {
  const count = offsets.length - 1;
  if (count <= 0) return { start: 0, end: 0 };
  const first = columnAt(offsets, Math.max(0, scrollLeft));
  const last = columnAt(offsets, Math.max(0, scrollLeft + viewportWidth - 1));
  return { start: Math.max(0, first - overscan), end: Math.min(count, last + 1 + overscan) };
}
