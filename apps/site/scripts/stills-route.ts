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
  /** What a phone shows, when that differs. */
  narrow?: Part;
  /** What a person does on the screen before the part is there. */
  arrange?: (page: Page) => Promise<void>;
}

/** Where in Unfold's demo each feature page's picture stands. */
export const STILLS_ROUTE: Readonly<Record<DemoStillId, Stop>> = {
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
  review: { screen: 'work/105', part: '.work-look-first', until: '.work-words', closed: true },
  budget: { screen: 'work/110', part: '#work-decision' },
  results: { screen: 'agents/results', part: 'table.results' },
  'switch-models': {
    screen: 'agents/team',
    part: 'section.team-agents',
    narrow: { part: 'li.team-seat >> nth=1' },
  },
  refine: { screen: 'refine/rf-0000000de300', part: '#epic-e-1' },
  record: {
    screen: 'activity',
    part: '#activity-feed',
    until: '#activity-feed li.activity-event >> nth=5',
  },
};
