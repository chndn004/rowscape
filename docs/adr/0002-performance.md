# 2. Performance techniques

- **Status:** Accepted
- **Date:** 2026-12-15

Every optimization here was driven by measurement (`pnpm bench`, and the e2e scroll test), and
several first attempts were reverted when the numbers didn't improve.

## Rendering: only what's visible

- **Rows and columns are virtualized.** Rows use fixed heights (O(1) range math); columns use
  prefix sums and binary search. About 30 rows × 12 columns are in the DOM for any data size.
- **One scroll container.** The header is `position: sticky` to the top and pinned sections are
  sticky to the sides, so nothing is synchronized in JavaScript on scroll.
- **Building a frame costs ~15 µs** with 100k or 1M rows, because the view model only touches
  visible rows.
- **Scroll compression.** Browsers cap element heights (~16.7M px in Chrome, less in Firefox), so
  1M rows × 36 px wouldn't fit. Past 8M px the scrollbar maps proportionally onto the content and
  rows are positioned relative to the viewport. Every row stays reachable (unit-tested).

## Row model: indices, cached stages

- **Rows move through the pipeline as numeric indices**, never copied objects. Without grouping,
  the visible row list is simply the sorted index array.
- **Stages are cached by their inputs:** filter → sort → group → flatten. Collapsing a group
  doesn't re-sort; changing the sort doesn't re-filter.
- **Column values and sort keys are cached per data array.** Re-sorting a column you sorted
  before is mostly free. Pass a new array to invalidate.
- **Filters are compiled once** (`>100`, `5..10`, `2026-01-01`) into predicates, then run once per row.
- **Group aggregates are cached per group.** Otherwise every scroll frame would re-sum groups of
  hundreds of thousands of rows.

## Sorting: ranks, packed into floats, sorted natively

1. **Every sort column becomes integer ranks.** Numbers: native `Float64Array` sort + a value→rank map.
   Text: see below.
2. **Ranks for all sort columns and the row index are packed into one float64**
   (`((r1 · n2 + r2) · …) · 2^b + index`) and sorted with the native TypedArray sort, so there are
   no JavaScript comparator calls. The index in the low bits makes the sort stable. If the packed
   key would exceed 2^53, a comparator sort is used instead (tested to give the same result).
3. **Text is ranked by the cheaper of two strategies:**
   - _Few distinct values_ (e.g. country): rank each distinct value once.
   - _Mostly unique values_ (e.g. names): sort rows by a natural sort key directly. Building a
     `Map` of a million fresh strings cost more (string hashing) than sorting them.
   - For text of letters, digits and spaces, a **natural sort key** (lowercase, zero-padded numbers)
     replaces `Intl.Collator` and is tested to give the same order. Anything with accents or
     punctuation uses the collator.

Result for 1M mostly-unique strings: 4.1 s → 1.3 s.

## Consequences

- Fixed row heights are required for O(1) row math (variable heights are on the roadmap).
- Sort/filter on 1M rows runs on the main thread (hundreds of ms). A Web Worker pipeline is the next
  step for very large data; the index-based design makes that a transferable `Uint32Array`.
