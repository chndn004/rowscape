import {
  horizontalWindow,
  MAX_SCROLL_HEIGHT,
  prefixOffsets,
  scrollTopFor,
  verticalWindow,
} from './virtual.js';

describe('verticalWindow', () => {
  it('renders the visible rows plus overscan', () => {
    const win = verticalWindow(1000, 30, 300, 600, 2);
    expect(win).toEqual({ start: 18, end: 32, scrollHeight: 30_000, offset: 0 });
  });

  it('clamps to the data', () => {
    expect(verticalWindow(5, 30, 300, 0, 3)).toMatchObject({ start: 0, end: 5 });
    expect(verticalWindow(0, 30, 300, 0, 3)).toMatchObject({ start: 0, end: 0, scrollHeight: 0 });
  });

  it('compresses scroll space past the browser height limit, keeping every row reachable', () => {
    const rows = 1_000_000;
    const rowHeight = 32; // 32M px of content
    const viewport = 600;

    const top = verticalWindow(rows, rowHeight, viewport, 0, 0);
    expect(top.scrollHeight).toBe(MAX_SCROLL_HEIGHT);
    expect(top.start).toBe(0);

    const bottom = verticalWindow(rows, rowHeight, viewport, MAX_SCROLL_HEIGHT - viewport, 0);
    expect(bottom.end).toBe(rows);
    // The last row's rendered position ends exactly at the bottom of the viewport.
    const lastTop = (rows - 1) * rowHeight - bottom.offset;
    expect(lastTop + rowHeight).toBeCloseTo(MAX_SCROLL_HEIGHT, 0);
  });

  it('maps a content position back to a scrollTop (for scrolling a row into view)', () => {
    const realHeight = 32_000_000;
    const target = 16_000_000;
    const scrollTop = scrollTopFor(target, realHeight, MAX_SCROLL_HEIGHT, 600);
    const win = verticalWindow(1_000_000, 32, 600, scrollTop, 0);
    expect(scrollTop + win.offset).toBeCloseTo(target, 0);
  });
});

describe('horizontalWindow', () => {
  const offsets = prefixOffsets([100, 200, 50, 150, 100]); // 0,100,300,350,500,600

  it('finds the columns overlapping the viewport', () => {
    // x 120–319 overlaps column 1 (100–300) and column 2 (300–350).
    expect(horizontalWindow(offsets, 200, 120, 0)).toEqual({ start: 1, end: 3 });
    expect(horizontalWindow(offsets, 100, 0, 0)).toEqual({ start: 0, end: 1 });
  });

  it('adds overscan within bounds', () => {
    // x 310–409 overlaps columns 2 and 3; one column of overscan on each side.
    expect(horizontalWindow(offsets, 100, 310, 1)).toEqual({ start: 1, end: 5 });
    expect(horizontalWindow(offsets, 1000, 0, 2)).toEqual({ start: 0, end: 5 });
  });
});
