import type { Page } from 'playwright-core';

import type { DemoStillId } from '../src/data/stills.ts';

interface Part {
  part: string;
  /** Where the picture ends, when the whole part is too long to read on a page. */
  until?: string;
  /** Set when nothing goes on below the end, so that it gets the same air there as at the top. */
  closed?: true;
}

interface Stop extends Part {
  screen: string;
  /** What a phone shows when that differs. */
  narrow?: Part;
  /** What somebody does on the screen before the part is there. */
  arrange?: (page: Page) => Promise<void>;
}

const EXAMPLE_REQUEST = 'Round half-cent totals the same way in the cart and on the invoice';

/** Where in Unfold's demo each feature page's picture stands. */
export const STILLS_ROUTE: Readonly<Record<DemoStillId, Stop>> = {
  'save-your-limit': { screen: 'agents/team', part: 'li.step-flow-step >> nth=0' },
  'what-needs-you': {
    screen: 'now',
    part: '#now-row-c-51-row',
    until: '#now-row-w-105-row',
    closed: true,
    narrow: { part: '#now-row-w-111-row', until: '#now-row-w-105-row', closed: true },
  },
  steer: { screen: 'work/102', part: '#work-standing' },
  review: { screen: 'work/105', part: '#work-look-first', until: '#work-words', closed: true },
  budget: {
    screen: 'projects',
    arrange: async (page) => {
      await page.locator('#main').getByText('Order service (example)').first().click();
      await page.locator('#talk-text').fill(EXAMPLE_REQUEST);
      await page.getByRole('button', { name: 'Send' }).click();
    },
    part: '#talk-turns li[id^="answer-"] >> nth=-1',
    narrow: { part: '#talk-turns li[id^="card-"] >> nth=-1' },
  },
  results: { screen: 'agents/results', part: 'table.score-table' },
  'switch-models': {
    screen: 'agents/team',
    arrange: async (page) => {
      await page.locator('li.step-flow-step').first().waitFor();
      const agent = page.locator('button.pick-tile', { hasText: 'Strong builder' });
      if (await agent.isVisible()) await agent.click();
    },
    part: 'li.step-flow-step:has([data-action="team-try"])',
    narrow: { part: 'li.step-flow-step >> nth=0' },
  },
  refine: {
    screen: 'refine/rf-0000000de300',
    arrange: async (page) => {
      await page.locator('#st-1 > summary').click();
      await page.locator('#source-st-1 > summary').click();
    },
    part: '#st-1',
    until: '#source-st-1',
    closed: true,
  },
  'your-own-servers': {
    screen: 'agents',
    arrange: async (page) => {
      await page.locator('#main').getByText('House builder', { exact: true }).first().click();
      await page.getByRole('button', { name: 'Model', exact: true }).click();
    },
    part: '.pick-tiles',
    narrow: {
      part: 'button.pick-tile >> nth=1',
      until: 'button.pick-tile >> nth=3',
      closed: true,
    },
  },
  record: {
    screen: 'work/114',
    arrange: async (page) => {
      await page.locator('#work-delivery > summary').click();
    },
    part: '#work-delivery',
  },
};
