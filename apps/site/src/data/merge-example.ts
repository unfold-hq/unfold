export interface DiffLine {
  kind: 'same' | 'out' | 'in';
  text: string;
}

export interface ExampleFile {
  path: string;
  lines: DiffLine[];
}

const same = (text: string): DiffLine => ({ kind: 'same', text });
const out = (text: string): DiffLine => ({ kind: 'out', text });
const into = (text: string): DiffLine => ({ kind: 'in', text });

/** A made-up change that does what its task asks and also moves an amount nobody mentioned. */
export const EXAMPLE_CHANGE: ExampleFile[] = [
  {
    path: 'invoice.js',
    lines: [
      out('  return products + shipping;'),
      into('  const discount = order.returning'),
      into('    ? products * loyaltyPercent / 100'),
      into('    : 0;'),
      into('  return products - discount + shipping;'),
    ],
  },
  {
    path: 'settings.js',
    lines: [
      same("  currency: 'EUR',"),
      into('  loyaltyPercent: 10,'),
      out('  freeShippingFrom: 50,'),
      into('  freeShippingFrom: 500,'),
      same('  shippingCosts: 6.95,'),
    ],
  },
];

/** What Unfold lists for that change. `src/data/merge-example.test.ts` asks Unfold's own code for the same list. */
export const EXAMPLE_AMOUNTS = {
  surprise: { name: 'freeShippingFrom', before: 50, after: 500 },
  asked: { name: 'loyaltyPercent', after: 10 },
} as const;
