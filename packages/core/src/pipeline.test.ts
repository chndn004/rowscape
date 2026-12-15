import { compileFilter, filterIndices } from './filter.js';
import { aggregate, buildGroups, flattenGroups } from './group.js';
import { sortIndices, sortKeys } from './sort.js';
import type { CellValue, ColumnDef } from './types.js';
import { compareValues, parseInput, ParseError } from './values.js';

const col = (patch: Partial<ColumnDef<unknown>> = {}): ColumnDef<unknown> => ({
  id: 'c',
  header: 'C',
  value: () => null,
  ...patch,
});

function matches(column: ColumnDef<unknown>, text: string, values: CellValue[]) {
  const f = compileFilter(column, text);
  if (!f || 'error' in f) throw new Error(`expected a valid filter for ${text}`);
  return values.filter((v) => f.test(v));
}

describe('compareValues', () => {
  it('sorts text naturally and case-insensitively', () => {
    const list = ['item 10', 'Item 2', 'item 1'];
    expect(list.sort((a, b) => compareValues(a, b, 'text'))).toEqual([
      'item 1',
      'Item 2',
      'item 10',
    ]);
  });

  it('puts empty values last', () => {
    expect(compareValues(null, 1, 'number')).toBeGreaterThan(0);
    expect(compareValues(1, undefined, 'number')).toBeLessThan(0);
  });
});

describe('parseInput', () => {
  it('parses by column type', () => {
    expect(parseInput('1,250.5', 'number')).toBe(1250.5);
    expect(parseInput('yes', 'boolean')).toBe(true);
    expect((parseInput('2026-03-04', 'date') as Date).getDate()).toBe(4);
  });

  it('throws a readable error for invalid input', () => {
    expect(() => parseInput('abc', 'number')).toThrow(ParseError);
    expect(() => parseInput('03/04/2026', 'date')).toThrow('YYYY-MM-DD');
  });
});

describe('compileFilter', () => {
  it('returns null for an empty filter', () => {
    expect(compileFilter(col(), '   ')).toBeNull();
  });

  it('matches text case-insensitively by substring', () => {
    expect(matches(col(), 'ran', ['France', 'Iran', 'Spain', null])).toEqual(['France', 'Iran']);
  });

  it('matches options exactly', () => {
    expect(
      matches(col({ filterOptions: ['Open', 'Reopened'] }), 'open', ['Open', 'Reopened']),
    ).toEqual(['Open']);
  });

  it('supports number comparisons and ranges', () => {
    const n = col({ type: 'number' });
    const values = [1, 5, 10, 20, null];
    expect(matches(n, '>5', values)).toEqual([10, 20]);
    expect(matches(n, '<=5', values)).toEqual([1, 5]);
    expect(matches(n, '5..10', values)).toEqual([5, 10]);
    expect(matches(n, '10', values)).toEqual([10]);
    expect(matches(n, '1,000..2,000', [1500, 999])).toEqual([1500]);
  });

  it('treats dates as whole days', () => {
    const d = col({ type: 'date' });
    const morning = new Date('2026-03-04T08:00:00');
    const evening = new Date('2026-03-04T21:00:00');
    const nextDay = new Date('2026-03-05T01:00:00');
    expect(matches(d, '2026-03-04', [morning, evening, nextDay])).toEqual([morning, evening]);
    expect(matches(d, '>2026-03-04', [evening, nextDay])).toEqual([nextDay]);
    expect(matches(d, '2026-03-01..2026-03-04', [evening, nextDay])).toEqual([evening]);
  });

  it('reports invalid expressions instead of hiding every row', () => {
    expect(compileFilter(col({ type: 'number' }), '>>5')).toEqual({
      error: expect.stringContaining('Try'),
    });
    expect(compileFilter(col({ type: 'boolean' }), 'maybe')).toEqual({ error: 'Use yes or no' });
  });

  it('applies every filter (AND)', () => {
    const a = [1, 2, 3, 4];
    const b = ['x', 'y', 'x', 'x'];
    const result = filterIndices(4, [
      { values: a, test: (v) => (v as number) > 1 },
      { values: b, test: (v) => v === 'x' },
    ]);
    expect(result).toEqual([2, 3]);
  });
});

describe('sorting', () => {
  it('rank-encodes text so equal strings get equal keys', () => {
    const { ranks, size } = sortKeys(['b', 'a', 'b', null, ''], 'text');
    expect([...ranks.slice(0, 3)]).toEqual([1, 0, 1]);
    expect(Number.isNaN(ranks[3]!)).toBe(true);
    expect(Number.isNaN(ranks[4]!)).toBe(true);
    expect(size).toBe(2);
  });

  it('ranks numbers and dates, with equal values sharing a rank', () => {
    expect([...sortKeys([3.5, -1, 3.5, 10], 'number').ranks]).toEqual([1, 0, 1, 2]);
    const d = (day: number) => new Date(2026, 0, day);
    expect([...sortKeys([d(3), d(1), null], 'date').ranks.slice(0, 2)]).toEqual([1, 0]);
  });

  it('sorts by several keys, stably, with empties last in both directions', () => {
    const team = sortKeys(['b', 'a', 'b', 'a', null], 'text');
    const score = sortKeys([3, 1, 2, 2, 5], 'number');
    const indices = [0, 1, 2, 3, 4];

    expect(
      sortIndices(indices, [
        { keys: team, desc: false },
        { keys: score, desc: true },
      ]),
    ).toEqual([3, 1, 0, 2, 4]);
    expect(sortIndices(indices, [{ keys: team, desc: true }])).toEqual([0, 2, 1, 3, 4]);
  });

  // Both fast paths: per-row natural keys (mostly unique values) and ranked distinct values.
  it.each([
    ['mostly unique values', 2000, 8],
    ['few distinct values', 5000, 2],
  ])('orders plain text like the locale collator (%s)', (_label, count, maxLength) => {
    let seed = 7;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const alphabet = 'abcXYZ019 ';
    const strings = Array.from({ length: count }, () =>
      Array.from(
        { length: 1 + Math.floor(rand() * maxLength) },
        () => alphabet[Math.floor(rand() * alphabet.length)],
      ).join(''),
    );
    const { ranks } = sortKeys(strings, 'text');
    const order = strings.map((_, i) => i).sort((a, b) => ranks[a]! - ranks[b]! || a - b);

    // Each adjacent pair must also be in order (or equal) according to the collator.
    for (let i = 1; i < order.length; i++) {
      const prev = strings[order[i - 1]!]!;
      const next = strings[order[i]!]!;
      expect(compareValues(prev, next, 'text'), `${prev} before ${next}`).toBeLessThanOrEqual(0);
    }
  });

  it('falls back to the collator for accents and punctuation', () => {
    const { ranks } = sortKeys(['Zoë', 'zoe', 'Émile', 'eve'], 'text');
    const order = [0, 1, 2, 3].sort((a, b) => ranks[a]! - ranks[b]!);
    expect(order.map((i) => ['Zoë', 'zoe', 'Émile', 'eve'][i])).toEqual([
      'Émile',
      'eve',
      'Zoë',
      'zoe',
    ]);
  });

  it('uses the comparator fallback when packed keys would overflow, with the same result', () => {
    // Three columns of ~200k distinct values each can't be packed into 2^53.
    const n = 200_000;
    const a = sortKeys(
      Array.from({ length: n }, (_, i) => (i * 7919) % n),
      'number',
    );
    const b = sortKeys(
      Array.from({ length: n }, (_, i) => (i * 104729) % n),
      'number',
    );
    const c = sortKeys(
      Array.from({ length: n }, (_, i) => i % 3),
      'number',
    );
    const indices = Array.from({ length: n }, (_, i) => i);
    const result = sortIndices(indices, [
      { keys: c, desc: false },
      { keys: a, desc: true },
      { keys: b, desc: false },
    ]);
    for (let i = 1; i < 2000; i++) {
      const [p, q] = [result[i - 1]!, result[i]!];
      const cmp = c.ranks[p]! - c.ranks[q]! || a.ranks[q]! - a.ranks[p]!;
      expect(cmp).toBeLessThanOrEqual(0);
    }
  });

  it('keeps data order without sort rules', () => {
    expect(sortIndices([2, 0, 1], [])).toEqual([2, 0, 1]);
  });
});

describe('grouping', () => {
  const region = ['EU', 'US', 'EU', 'US', 'EU', null];
  const country = ['FR', 'US', 'DE', 'US', 'FR', 'XX'];
  const amount = [10, 20, 30, 40, 50, 60];
  const levels = [
    { columnId: 'region', values: region, type: 'text' as const, desc: false },
    { columnId: 'country', values: country, type: 'text' as const, desc: false },
  ];

  it('builds nested groups ordered by value, with empty groups last', () => {
    const groups = buildGroups([0, 1, 2, 3, 4, 5], levels);
    expect(groups.map((g) => [g.value, g.rows])).toEqual([
      ['EU', [0, 2, 4]],
      ['US', [1, 3]],
      [null, [5]],
    ]);
    expect(groups[0]!.children!.map((g) => [g.key, g.rows])).toEqual([
      ['region=EU/country=DE', [2]],
      ['region=EU/country=FR', [0, 4]],
    ]);
  });

  it('reverses group order when the grouped column is sorted descending', () => {
    const groups = buildGroups([0, 1, 2], [{ ...levels[0]!, desc: true }]);
    expect(groups.map((g) => g.value)).toEqual(['US', 'EU']);
  });

  it('flattens to visible rows and hides collapsed groups', () => {
    const groups = buildGroups([0, 1, 2, 3], [levels[0]!]);
    const flat = flattenGroups(groups, new Set(['region=US']));
    expect(flat.map((r) => (typeof r === 'number' ? r : r.key))).toEqual([
      'region=EU',
      0,
      2,
      'region=US',
    ]);
  });

  it('aggregates numbers and skips empty values', () => {
    expect(aggregate('sum', [0, 2, 4], amount, 'number')).toBe(90);
    expect(aggregate('avg', [0, 2, 4], amount, 'number')).toBe(30);
    expect(aggregate('max', [0, 1], amount, 'number')).toBe(20);
    expect(aggregate('count', [0, 1, 2], amount, 'number')).toBe(3);
    expect(aggregate('sum', [0], [null], 'number')).toBeNull();
  });
});
