import type { ClientProjects } from './integration-store.ts';
import { defaultTenant } from './tenancy.ts';

const author = 'Unfold demo';

const brief = `This is an illustrative project. Nothing here ran and nobody paid for it.

The order service computes what a customer pays: prices, discounts, taxes and refunds.

- Amounts are whole cents. Never add or compare them as floating-point numbers.
- A change to a total comes with a test that uses the example from the ticket.
- Leave the public response format alone unless the task asks for it. The checkout reads it.`;

const terms = `# Terms

Order: what a customer bought in one checkout.
Order line: one product in an order, with its quantity and price.
Total: the sum of the order lines after discounts, including tax.
Refund: money returned for an order that was already paid.
`;

const demoWork = [{ id: '105', minutesAgo: 95 }, { id: '102', minutesAgo: 70 }, { id: '103', minutesAgo: 180 }, { id: '101', minutesAgo: 1400 }, { id: '114', minutesAgo: 3000 }];

/** Gives the demo one labelled example project with a few of the demo's Work Items, unless it has a project a person can start from already. */
export function seedDemoProject(projects: ClientProjects, at: string): void {
  if (projects.list(defaultTenant).some(project => !project.isDefault)) return;
  const project = projects.create(defaultTenant, 'Order service (example)', { goal: 'Customers see the right total on every order, and support stops correcting them by hand.', brief, targets: ['order-service'], team: 'delivery', budgetUsd: 5 }, author, at);
  projects.putFile(project.id, 'terms.md', Buffer.from(terms), author, at);
  for (const { id, minutesAgo } of demoWork) projects.recordWork(project.id, id, { by: author, at: new Date(Date.parse(at) - minutesAgo * 60_000).toISOString() });
}
