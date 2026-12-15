import type { ColumnDef } from '@chandan-labs/grid';

export interface Order {
  id: string;
  customer: string;
  country: string;
  region: string;
  product: string;
  category: string;
  status: Status;
  quantity: number;
  unitPrice: number;
  orderDate: Date;
  priority: boolean;
  rep: string;
}

export const STATUSES = ['Pending', 'Paid', 'Shipped', 'Delivered', 'Refunded'] as const;
export type Status = (typeof STATUSES)[number];

const COUNTRIES: Record<string, string[]> = {
  Europe: ['France', 'Germany', 'Spain', 'Norway', 'Poland', 'Italy'],
  Asia: ['India', 'Japan', 'Vietnam', 'Singapore', 'South Korea'],
  Americas: ['Brazil', 'Canada', 'Mexico', 'United States', 'Chile'],
  Africa: ['Kenya', 'Nigeria', 'Egypt', 'Ghana'],
  Oceania: ['Australia', 'New Zealand'],
};

const PRODUCTS: Array<[string, string, number]> = [
  ['Aurora Headphones', 'Audio', 199],
  ['Pulse Speaker', 'Audio', 79],
  ['Echo Earbuds', 'Audio', 129],
  ['Focus Desk Lamp', 'Office', 54],
  ['Slate Keyboard', 'Office', 129],
  ['Glide Mouse', 'Office', 49],
  ['Grove Plant', 'Home', 29],
  ['Brew Mug', 'Home', 24],
  ['Nomad Backpack', 'Travel', 119],
  ['Trail Bottle', 'Travel', 32],
];

const FIRST = [
  'Ada',
  'Grace',
  'Alan',
  'Linus',
  'Margaret',
  'Ken',
  'Barbara',
  'Dennis',
  'Frances',
  'Tim',
  'Radia',
  'Edsger',
];
const LAST = [
  'Lovelace',
  'Hopper',
  'Turing',
  'Torvalds',
  'Hamilton',
  'Thompson',
  'Liskov',
  'Ritchie',
  'Allen',
  'Berners',
  'Perlman',
  'Dijkstra',
];
const REPS = [
  'Amara Okafor',
  'Diego Ramos',
  'Mei Tanaka',
  'Priya Nair',
  'Lukas Weber',
  'Sofia Rossi',
];

/** Deterministic PRNG, so both demos (and the e2e tests) see identical data. */
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateOrders(count: number): Order[] {
  const rand = mulberry32(2026);
  const pick = <V>(list: readonly V[]) => list[Math.floor(rand() * list.length)]!;
  const regions = Object.keys(COUNTRIES);
  const start = new Date(2025, 0, 1).getTime();
  const day = 24 * 60 * 60 * 1000;

  return Array.from({ length: count }, (_, i): Order => {
    const region = pick(regions);
    const [product, category, price] = pick(PRODUCTS);
    return {
      id: `ORD-${String(i + 1).padStart(7, '0')}`,
      customer: `${pick(FIRST)} ${pick(LAST)}`,
      country: pick(COUNTRIES[region]!),
      region,
      product,
      category,
      status: pick(STATUSES),
      quantity: 1 + Math.floor(rand() * 20),
      unitPrice: Math.round(price * (0.85 + rand() * 0.3) * 100) / 100,
      orderDate: new Date(start + Math.floor(rand() * 700) * day),
      priority: rand() < 0.15,
      rep: pick(REPS),
    };
  });
}

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const dateFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' });
const money = (v: unknown) => (typeof v === 'number' ? currency.format(v) : '');

export const orderColumns: ColumnDef<Order>[] = [
  { id: 'id', header: 'Order', value: (o) => o.id, width: 130, pin: 'left' },
  {
    id: 'customer',
    header: 'Customer',
    value: (o) => o.customer,
    width: 170,
    editable: true,
    validate: (v) => (String(v ?? '').trim() ? null : 'Customer is required'),
  },
  {
    id: 'region',
    header: 'Region',
    value: (o) => o.region,
    width: 120,
    filterOptions: Object.keys(COUNTRIES),
  },
  { id: 'country', header: 'Country', value: (o) => o.country, width: 140 },
  { id: 'product', header: 'Product', value: (o) => o.product, width: 180 },
  {
    id: 'category',
    header: 'Category',
    value: (o) => o.category,
    width: 120,
    filterOptions: ['Audio', 'Office', 'Home', 'Travel'],
  },
  {
    id: 'status',
    header: 'Status',
    value: (o) => o.status,
    width: 120,
    filterOptions: STATUSES,
    editable: true,
    validate: (v) => (STATUSES.includes(v as Status) ? null : `Use one of: ${STATUSES.join(', ')}`),
  },
  {
    id: 'quantity',
    header: 'Qty',
    value: (o) => o.quantity,
    type: 'number',
    width: 90,
    aggregate: 'sum',
    editable: true,
    validate: (v) =>
      Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 1000
        ? null
        : 'Whole number from 1 to 1000',
  },
  {
    id: 'unitPrice',
    header: 'Unit price',
    value: (o) => o.unitPrice,
    type: 'number',
    width: 120,
    aggregate: 'avg',
    format: money,
    editable: true,
    validate: (v) => (typeof v === 'number' && v > 0 ? null : 'Price must be positive'),
  },
  {
    id: 'total',
    header: 'Total',
    value: (o) => Math.round(o.quantity * o.unitPrice * 100) / 100,
    type: 'number',
    width: 130,
    aggregate: 'sum',
    format: money,
  },
  {
    id: 'orderDate',
    header: 'Order date',
    value: (o) => o.orderDate,
    type: 'date',
    width: 140,
    aggregate: 'max',
    format: (v) => (v instanceof Date ? dateFormat.format(v) : ''),
  },
  { id: 'priority', header: 'Priority', value: (o) => o.priority, type: 'boolean', width: 100 },
  { id: 'rep', header: 'Sales rep', value: (o) => o.rep, width: 160 },
  {
    id: 'count',
    header: 'Orders',
    value: () => 1,
    type: 'number',
    width: 100,
    aggregate: 'count',
    filterable: false,
    sortable: false,
    pin: 'right',
    format: () => '',
  },
];

export const GROUPINGS: Record<string, string[]> = {
  None: [],
  Region: ['region'],
  'Region › Country': ['region', 'country'],
  Status: ['status'],
  Category: ['category'],
  'Sales rep': ['rep'],
};

export function applyEdit(
  data: readonly Order[],
  rowId: string,
  columnId: string,
  value: unknown,
): Order[] {
  return data.map((o) => (o.id === rowId ? { ...o, [columnId]: value } : o));
}
