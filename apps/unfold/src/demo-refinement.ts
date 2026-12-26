import { createHash } from 'node:crypto';
import type { RefinementStore } from './refinement/store.ts';
import type { Evidence, Refinement, Story } from './refinement/types.ts';
import { defaultTenant } from './tenancy.ts';

const author = 'Unfold demo';
const page = 'src/pages/Visits.tsx';
const notes = 'conversation.txt';
const files: Record<string, string> = {
  [page]: `const visits = [
  { time: '08:30', client: 'Bakery Noord', technician: 'Sam' },
  { time: '10:00', client: 'Hotel aan Zee', technician: null },
];

export default function Visits() {
  return <main>
    <h1>Visits of today</h1>
    <button>Give to a technician</button>
    <aside>Weather: sunny, 21 degrees</aside>
  </main>;
}
`,
  [notes]: `This conversation is made up for the demo.

Client: Every morning somebody finds out too late that nobody goes to a client. I want to see that at eight.
Agency: And when a technician is ill?
Client: Then the planner gives the visit to somebody else, and that person has to know at once.
Client: The hours go to our bookkeeping every night. We type them over now, that takes me an hour a day.
`,
};
const said = (path: string, quote: string): Evidence => ({ path, quote });

const story = (id: string, epicId: string, title: string, more: Partial<Story>): Story => ({
  id, epicId, title, role: 'planner', want: '', soThat: '', value: { outcome: '', basis: 'assumed' }, kind: 'crud', worth: 'must', clarity: 'clear', size: 'normal', acceptance: [], outOfScope: [], systems: [], covers: [],
  evidence: [], assumes: [], dependsOn: [], state: 'proposed', version: 1, outdated: false, written: true, changedBy: '', approvedBy: '', workItemId: '', ...more,
});

/** Gives the demo one labelled example of a prototype that became Stories. The example was written by hand; no model was called for it. */
export function seedDemoRefinement(store: RefinementStore, at: string): void {
  if (store.list([defaultTenant]).length) return;
  const refinement: Refinement = {
    id: 'rf-0000000de300', tenant: defaultTenant, projectId: '', name: 'Visit planner (example)', client: 'Example client', language: 'en', brief: '', stage: 'stories', work: null, failure: null,
    materials: Object.entries(files).map(([path, content]) => ({ path, origin: path === notes ? 'context' as const : 'prototype' as const, kind: 'text' as const, mediaType: 'text/plain', bytes: Buffer.byteLength(content), sha256: createHash('sha256').update(content).digest('hex'), addedBy: author, addedAt: at })),
    skipped: [], unread: [],
    facts: [{ id: 'f-1', says: 'The hours go to the bookkeeping every night.', kind: 'decided', evidence: [said(notes, 'The hours go to our bookkeeping every night.')] }],
    essence: {
      purpose: 'Planners see at eight which client nobody goes to, and give that visit to somebody. The hours reach the bookkeeping without typing them over.',
      people: [{ name: 'Planner', needs: 'One list of today that shows what goes wrong first' }, { name: 'Technician', needs: 'To know at once when a visit is theirs' }],
      core: ['A planner sees which visit has no technician', 'A planner gives a visit to a technician, who hears it at once', 'Hours reach the bookkeeping by themselves'],
      screens: [{ id: 's-1', name: 'Visits of today', does: 'Shows every visit with its technician', evidence: [said(page, 'Visits of today')] }],
      hidden: [
        { id: 'h-1', what: 'A message to the technician', why: 'The client said that person has to know at once.', evidence: [said(notes, 'that person has to know at once')] },
        { id: 'h-2', what: 'Hours to the bookkeeping', why: 'They type them over now.', evidence: [said(notes, 'We type them over now')] },
      ],
      setAside: [{ id: 'x-1', what: 'Weather', why: 'It is on the screen, but nobody asked for it.', evidence: [said(page, 'Weather: sunny, 21 degrees')], keep: false }],
    },
    questions: [
      { id: 'q-1', ask: 'Which bookkeeping package do the hours go to?', why: 'The link depends on it.', proposal: 'The package they use now, through its own interface', options: ['The package they use now, through its own interface', 'A file every night'], weight: 'high', evidence: [said(notes, 'The hours go to our bookkeeping every night.')], state: 'for_client', answer: '', answeredBy: author },
      { id: 'q-2', ask: 'How does a technician hear about a visit?', why: 'It decides whether an app is needed.', proposal: 'By text message', options: ['By text message', 'By mail'], weight: 'normal', evidence: [], state: 'answered', answer: 'By text message', answeredBy: author },
    ],
    epics: [{ id: 'e-1', title: 'The day', outcome: 'A planner starts at eight and knows where somebody is missing.' }, { id: 'e-2', title: 'Hours', outcome: 'Nobody types hours over any more.' }],
    stories: [
      story('st-1', 'e-1', 'Visits: list of today', { want: 'to see the visits of today with those without a technician first', soThat: 'no client waits for nobody', value: { outcome: 'Fewer clients nobody goes to', basis: 'client' }, acceptance: ['A visit without a technician stands at the top', 'Every visit shows its time, client and technician', 'A day without visits says so'], covers: ['s-1'], evidence: [said(page, 'Visits of today'), said(notes, 'I want to see that at eight')], state: 'approved', approvedBy: author }),
      story('st-2', 'e-1', 'Visits: give to a technician', { want: 'to give a visit to another technician', soThat: 'the client is helped when somebody is ill', value: { outcome: 'An ill technician no longer means a missed visit', basis: 'client' }, kind: 'logic', acceptance: ['A technician who already has a visit at that time cannot be chosen', 'The technician gets a text message with the time and the client', 'When the message fails the planner sees it'], outOfScope: ['Dividing the visits automatically'], covers: ['h-1'], evidence: [said(notes, 'the planner gives the visit to somebody else')], assumes: ['q-2'], dependsOn: ['st-1'] }),
      story('st-3', 'e-2', 'Hours: to the bookkeeping every night', { role: 'owner', want: 'the hours of the day to go to the bookkeeping', soThat: 'nobody types them over', value: { outcome: 'An hour a day less typing', basis: 'client' }, kind: 'external-write', size: 'large', clarity: 'partly', acceptance: ['The hours of yesterday are in the bookkeeping at seven', 'Sending twice does not count hours twice', 'What the bookkeeping refuses is on a list with the reason'], systems: ['Bookkeeping'], covers: ['h-2'], evidence: [said(notes, 'that takes me an hour a day')], assumes: ['q-1'] }),
    ],
    readAt: at, model: '', use: { calls: 0, inputTokens: 0, outputTokens: 0 }, example: true, createdAt: at, createdBy: author, updatedAt: at, updatedBy: author,
  };
  store.save(refinement);
  for (const [path, content] of Object.entries(files)) store.putFile(refinement.id, path, Buffer.from(content));
}
