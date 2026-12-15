// Benchmarks the built package (dist/), i.e. exactly what users install.
// Usage: pnpm bench   (prints a Markdown table)

import { createGrid } from '../dist/index.js';

/** Deterministic PRNG so every run benchmarks the same data. */
function mulberry32(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const COUNTRIES = [
  'France',
  'Germany',
  'India',
  'Japan',
  'Brazil',
  'Canada',
  'Kenya',
  'Spain',
  'Mexico',
  'Norway',
];

function orders(count) {
  const rand = mulberry32(42);
  return Array.from({ length: count }, (_, id) => ({
    id,
    customer: `Customer ${Math.floor(rand() * count)}`,
    country: COUNTRIES[Math.floor(rand() * COUNTRIES.length)],
    amount: Math.round(rand() * 100_000) / 100,
    date: new Date(2024, 0, 1 + Math.floor(rand() * 900)),
  }));
}

const columns = [
  { id: 'customer', header: 'Customer', value: (o) => o.customer },
  { id: 'country', header: 'Country', value: (o) => o.country },
  { id: 'amount', header: 'Amount', value: (o) => o.amount, type: 'number', aggregate: 'sum' },
  { id: 'date', header: 'Date', value: (o) => o.date, type: 'date' },
];

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/** Runs `setup` (untimed) then `fn` (timed); reports the median of `runs` after one warm-up. */
function measure(runs, setup, fn) {
  const times = [];
  for (let i = 0; i <= runs; i++) {
    const ctx = setup();
    const start = performance.now();
    fn(ctx);
    const elapsed = performance.now() - start;
    if (i > 0) times.push(elapsed);
  }
  return median(times);
}

const fmt = (ms) => (ms < 1 ? `${(ms * 1000).toFixed(0)} µs` : `${ms.toFixed(1)} ms`);
const rows = [];

for (const size of [100_000, 1_000_000]) {
  const data = orders(size);
  const fresh = () => {
    // A new grid each run, so caches from a previous run don't hide the real cost.
    const grid = createGrid({ data, columns, getRowId: (o) => String(o.id) });
    grid.setViewport({ width: 1200, height: 800, headerHeight: 72 });
    return grid;
  };
  const runs = size > 100_000 ? 5 : 9;
  const results = {};

  results['Sort by number'] = measure(runs, fresh, (g) => {
    g.toggleSort('amount');
    g.getView();
  });
  results['Sort by text, 10 distinct values'] = measure(runs, fresh, (g) => {
    g.toggleSort('country');
    g.getView();
  });
  results['Sort by text, mostly unique values'] = measure(Math.min(runs, 3), fresh, (g) => {
    g.toggleSort('customer');
    g.getView();
  });
  results['Filter by number range'] = measure(runs, fresh, (g) => {
    g.setFilter('amount', '100..500');
    g.getView();
  });
  results['Group by country + sum'] = measure(runs, fresh, (g) => {
    g.setGrouping(['country']);
    const view = g.getView();
    const amount = view.center.find((c) => c.id === 'amount');
    for (const row of view.rows) g.cellText(amount, row);
  });

  // One scroll frame on an already-sorted grid: what runs on every scroll event.
  const scrolling = fresh();
  scrolling.toggleSort('amount');
  scrolling.getView();
  let top = 0;
  results['Render one scroll frame'] = measure(
    200,
    () => scrolling,
    (g) => {
      top = (top + 9973) % 7_000_000;
      g.setViewport({ scrollTop: top });
      g.getView();
    },
  );

  for (const [name, ms] of Object.entries(results)) {
    rows.push({ name, size, ms });
  }
}

const names = [...new Set(rows.map((r) => r.name))];
console.log(`\nNode ${process.version}, ${process.platform}/${process.arch}\n`);
console.log('| Operation | 100k rows | 1M rows |');
console.log('| --- | ---: | ---: |');
for (const name of names) {
  const at = (size) => fmt(rows.find((r) => r.name === name && r.size === size).ms);
  console.log(`| ${name} | ${at(100_000)} | ${at(1_000_000)} |`);
}
