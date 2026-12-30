import type { Page } from 'playwright-core';

import type { DemoStillId } from '../src/data/stills.ts';

interface Part {
  part: string;
  /** Where the picture ends, when the whole part is too long to read on a page. */
  until?: string;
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
export const STILLS_ROUTE: Readonly<Record<DemoStillId, Stop>> =
  {
    'save-your-limit': {
      screen: 'agents/team',
      part: 'li.team-seat >> nth=0',
      until: 'li.team-seat >> nth=0',
    },
    'what-needs-you': {
      screen: 'now',
      part: 'section.now-waiting:not(.now-course)',
      until: '.now-group:nth-child(2) ul.now-list > li >> nth=1',
      narrow: {
        part: '.now-group:nth-child(2) ul.now-list > li >> nth=1',
        until: '.now-group:nth-child(2) ul.now-list > li >> nth=2',
      },
    },
    steer: { screen: 'work/102', part: 'section.work-off-course' },
    review: { screen: 'work/105', part: '.work-look-first' },
    budget: {
      screen: 'projects',
      arrange: async (page) => {
        await page.getByText('Order service (example)').first().click();
        await page.locator('#talk-text').fill(EXAMPLE_REQUEST);
        await page.getByRole('button', { name: 'Send' }).click();
      },
      part: '.talk-offer >> nth=-1',
    },
    results: { screen: 'agents/results', part: 'table.results' },
    'switch-models': {
      screen: 'agents/team',
      arrange: (page) => page.getByText('Strong builder', { exact: true }).first().click(),
      part: 'li.team-seat:has(.team-trial-actions)',
    },
    refine: {
      screen: 'refine/rf-0000000de300',
      arrange: async (page) => {
        await page.locator('#st-1 > summary').click();
        await page.locator('#source-st-1 > summary').click();
      },
      part: '#st-1',
      until: '#source-st-1',
    },
    'your-own-servers': {
      screen: 'agents',
      arrange: async (page) => {
        await page.getByText('House builder', { exact: true }).first().click();
        await page.getByRole('tab', { name: 'Model' }).click();
      },
      part: '.part-cards',
    },
    record: { screen: 'work/114', part: 'section.work-delivery' },
  };
