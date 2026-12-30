import { noTickets } from '../../views/refine-tickets.js';

const said = quote => [{ path: 'conversation.txt', quote }];
const story = (id, epicId, title, more = {}) => ({
  id, epicId, title, role: 'planner', want: 'to see what waits', soThat: 'no visit is forgotten', value: { outcome: 'No client waits for nothing', basis: 'client' },
  kind: 'crud', worth: 'must', clarity: 'clear', size: 'normal', acceptance: ['Visits without a technician come first', 'The list shows the visits of today', 'A click opens the visit'],
  outOfScope: ['A map'], systems: [], covers: ['s-1'], evidence: said('At eight I want to see which visit nobody goes to.'), assumes: [], dependsOn: [], state: 'approved', version: 1, outdated: false, written: true, changedBy: '', approvedBy: 'Sam', workItemId: '', ...more,
});

const stories = [
  story('st-1', 'e-1', 'Visits: list of today'),
  story('st-2', 'e-1', 'Visits: give to a technician', { dependsOn: ['st-1'], acceptance: ['The technician gets a message at once', 'The visit shows who goes'], assumes: ['q-2'] }),
  story('st-3', 'e-1', 'Visits: move to another day', { state: 'proposed', approvedBy: '', worth: 'should', dependsOn: ['st-2'], size: 'small' }),
  story('st-4', 'e-2', 'Hours: write down on the phone', { state: 'proposed', approvedBy: '', role: 'technician', clarity: 'partly', evidence: [], covers: [] }),
  story('st-5', 'e-2', 'Hours: to the bookkeeping every night', { kind: 'external-write', size: 'large', systems: ['the bookkeeping package'], assumes: ['q-1'], dependsOn: ['st-4'] }),
];
const titles = Object.fromEntries(stories.map(({ id, title }) => [id, title]));

/** One prototype a person is refining, far enough to show every step. */
export const refinement = {
  id: 'rf-0000000000aa', tenant: 'example', projectId: '', name: 'Visit planner', client: 'Example client', language: 'en', languageFrom: 'material', brief: '', stage: 'stories', work: null, failure: null, example: true,
  materials: [
    { path: 'conversation.txt', origin: 'context', kind: 'text', mediaType: 'text/plain', bytes: 18_230, addedAt: '2026-11-04T09:00:00Z' },
    { path: 'design/planning-board.png', origin: 'context', kind: 'picture', mediaType: 'image/png', bytes: 402_000, addedAt: '2026-11-04T09:00:00Z' },
    { path: 'prototype/index.html', origin: 'prototype', kind: 'text', mediaType: 'text/html', bytes: 64_000, addedAt: '2026-11-04T09:00:00Z' },
  ],
  skipped: [{ path: 'prototype/node_modules', why: 'Installed packages are left out.' }], unread: [],
  facts: [{ id: 'f-1', says: 'Hours reach the bookkeeping without typing them over.', kind: 'decided', evidence: said('Nobody should type them over any more.') }],
  essence: {
    purpose: 'Planners see at eight which visit nobody goes to, and give it to somebody. The hours reach the bookkeeping without typing them over.',
    people: [{ name: 'Planner', needs: 'Sees at eight where somebody is missing' }, { name: 'Technician', needs: 'Knows where to go' }],
    core: ['A planner sees which visit has no technician', 'A planner gives a visit to a technician, who hears it at once'],
    screens: [{ id: 's-1', name: 'Today', does: 'All visits of the day in one list', evidence: said('One list, not three.') }, { id: 's-2', name: 'Settings', does: 'Opening hours', evidence: [] }],
    hidden: [{ id: 'h-1', what: 'A message to the technician', why: 'The client said that person has to know at once.', evidence: said('He has to know straight away.') }],
    setAside: [{ id: 'a-1', what: 'Weather', why: 'It is on the screen, but nobody asked for it.', evidence: [], keep: false }],
  },
  questions: [
    { id: 'q-1', ask: 'Which bookkeeping package do the hours go to?', why: 'It decides how the hours get there.', proposal: 'The package they use now, through its own interface', options: ['The package they use now, through its own interface', 'A file somebody imports'], weight: 'high', evidence: said('It goes to the bookkeeper.'), state: 'open', answer: '', answeredBy: '' },
    { id: 'q-2', ask: 'How does a technician hear about a visit?', why: 'A text message costs money.', proposal: 'By text message', options: [], weight: 'normal', evidence: [], state: 'answered', answer: 'By text message', answeredBy: 'Sam' },
    { id: 'q-3', ask: 'How long are old visits kept?', why: '', proposal: 'Two years', options: [], weight: 'normal', evidence: [], state: 'open', answer: '', answeredBy: '' },
  ],
  epics: [{ id: 'e-1', title: 'The day', outcome: 'A planner starts at eight and knows where somebody is missing.' }, { id: 'e-2', title: 'Hours', outcome: 'Nobody types hours over any more.' }],
  stories, clashes: [], traced: true, joined: true, readAt: '2026-11-04T10:00:00Z', model: 'example-model', reader: 'Example model',
  heard: [{ about: 'budget', says: 'The client has €40,000 in mind', firm: true, date: '', fromCents: null, toCents: 4_000_000, evidence: said('Forty thousand, that is about it.') }, { about: 'deadline', says: 'Before the summer', firm: false, date: '2027-06-01', fromCents: null, toCents: null, evidence: said('It would be nice to have it before the summer.') }],
  wishes: [{ id: 'w-1', ask: 'Can clients move a visit themselves?', asideId: '', title: 'Clients move a visit themselves', question: '', options: [], answer: '', epic: { id: 'e-3', title: 'For the client', outcome: '' }, stories: [story('st-9', 'e-3', 'Client: move a visit', { state: 'proposed', approvedBy: '' })], took: [], changes: [{ storyId: 'st-1', check: 'A moved visit stands out' }], already: [], state: 'open', by: 'Sam', at: '2026-11-05T09:00:00Z' }],
  use: { calls: 42, inputTokens: 812_000, outputTokens: 64_000, seconds: 900 }, createdAt: '2026-11-04T09:00:00Z', createdBy: 'Sam', updatedAt: '2026-11-05T09:00:00Z', updatedBy: 'Sam',
};

const hours = (low, expected, high) => ({ low, expected, high });
const counted = (storyId, epicId, time, amountCents) => ({ storyId, epicId, hours: time, amountCents, basis: 'history', pieces: 7, comparables: [{ title: 'Orders: overview', estimated: 8, spent: 11 }], givenBy: '' });
const estimate = {
  hours: hours(210, 268, 390), amountCents: { low: 2_310_000, expected: 2_948_000, high: 4_290_000 },
  stories: [counted('st-1', 'e-1', hours(18, 24, 40), 560_000), counted('st-2', 'e-1', hours(20, 30, 52), 720_000), counted('st-5', 'e-2', hours(38, 60, 110), 1_440_000)],
  epics: [{ epicId: 'e-1', share: 0.47, amountCents: 1_380_000, neededBy: [] }, { epicId: 'e-2', share: 0.53, amountCents: 1_568_000, neededBy: [] }],
  open: [{ storyId: 'st-5', title: titles['st-5'], amountCents: 1_440_000, questions: ['Which bookkeeping package do the hours go to?'] }],
  surcharges: [{ name: 'Talking with the client', hours: 28 }, { name: 'Testing and fixing', hours: 41 }, { name: 'Going live', hours: 12 }],
  safe: { amountCents: 4_150_000, hours: 377, parts: { expected: 2_948_000, open: 620_000, unconfirmed: 260_000, rest: 322_000 }, past: { within: 6, of: 7 } },
  readiness: { say: 'above_budget', openShare: 0.3, unprovenShare: 0, findOut: [] },
  narrows: { questions: [{ questionId: 'q-1', ask: 'Which bookkeeping package do the hours go to?', storyIds: ['st-5'], byCents: 480_000, byWeeks: 2 }], answeredCents: 3_670_000, confirm: { storyIds: ['st-5'], byCents: 210_000 } },
  budget: { amountCents: 4_000_000, holds: 0.7, past: { within: 5, of: 7 }, fit: { fits: true, storyIds: ['st-2'], amountCents: 3_300_000, weeks: 11 } },
  attention: [{ code: 'stories_waiting', count: 2 }, { code: 'proposals_open', questionIds: ['q-3'] }, { code: 'outside_system', storyIds: ['st-5'] }],
  timeline: { weeks: 16, expectedWeeks: 11, roomWeeks: 5, hoursPerWeek: 24, paceBy: 'history', phases: [{ epicId: 'e-1', from: 1, to: 7, takeOverBy: 5 }, { epicId: 'e-2', from: 8, to: 16, takeOverBy: 12 }], startOn: '2027-02-01', endsOn: '2027-05-24', expectedOn: '2027-04-19', deadline: { on: '2027-05-01', startBy: '2027-01-11', met: false, hoursPerWeek: 30, fits: ['e-1'] } },
  risks: [
    { kind: 'question', what: 'Which bookkeeping package do the hours go to?', storyIds: ['st-5'], byCents: 1_440_000, byWeeks: 5, proposal: 'The package they use now', firstStoryId: null, lookHours: null },
    { kind: 'outside', what: 'The bookkeeping package', storyIds: ['st-5'], byCents: 900_000, byWeeks: 3, proposal: '', firstStoryId: 'st-5', lookHours: null },
  ],
  core: { storyIds: ['st-1', 'st-2'], amountCents: 1_980_000 }, excludes: ['Hosting', 'Text and pictures'], done: { often: 2, of: 3, seldom: ['st-5'] },
  wishes: [{ id: 'w-1', amountCents: 4_640_000, byCents: 490_000, byWeeks: 2, endsOn: '2027-06-07', uncertain: false }],
};
const offer = {
  name: 'Visit planner', client: 'Example client', from: 'Example agency', purpose: refinement.essence.purpose, core: refinement.essence.core, includes: ['Talking with you', 'Testing', 'Going live'], amountCents: { low: 4_150_000, high: 4_150_000 },
  once: [], monthly: [{ name: 'Support', cents: 25_000 }], sprints: { count: 8, weeks: 2 }, weeks: 16, startOn: '2027-02-01', endsOn: '2027-05-24',
  parts: [{ title: 'The day', outcome: 'A planner starts at eight and knows where somebody is missing.', from: 1, to: 7, screens: [{ name: 'Today', gives: ['All visits of the day in one list.'] }], work: [titles['st-1'], titles['st-2']] }, { title: 'Hours', outcome: 'Nobody types hours over any more.', from: 8, to: 16, screens: [], work: [titles['st-5']] }],
  unseen: ['A message to the technician', 'Hours to the bookkeeping'], mostUnseen: false, open: ['Which bookkeeping package do the hours go to?'], systems: ['the bookkeeping package'], excludes: ['Hosting', 'Text and pictures'],
  assumes: [{ ask: 'How does a technician hear about a visit?', answer: 'By text message' }], postponed: [{ what: 'Weather', why: 'Nobody asked for it' }],
};
const terms = { amountCents: 4_150_000, weeks: 16, startOn: '2027-02-01', endsOn: '2027-05-24', work: 'example' };
/** The amount for the approved Stories, above the budget the client named. */
export const amount = {
  ready: true, mayEdit: true, estimate, offer, payback: { soonest: 14, latest: 20 }, proof: null, rateCents: 11_000,
  choices: { given: {}, dropped: [], budgetCents: 4_000_000, yearlyWorthCents: 3_000_000, startOn: '2027-02-01', deadlineOn: '2027-05-01', hoursPerWeek: null, offerAs: 'amount', laterPrices: false },
  contract: { place: { name: 'Contracts', address: 'https://contracts.example.com/new?client={client}&amount={amount}#scope={scope}' }, terms, made: { ...terms, place: 'Contracts', by: 'Sam', at: '2026-11-05T09:00:00Z', changed: ['amount'] } },
};

const levels = [{ kind: 'space', label: 'Space' }, { kind: 'list', label: 'List' }];
const shape = { name: 'Backlog', path: ['Example client'], status: 'to do', types: [{ id: '1', name: 'Story' }], elsewhere: [], fields: [{ id: 'f-client', name: 'Client', kind: 'choice', required: true, options: [{ id: 'o-1', name: 'Example client' }] }, { id: 'f-order', name: 'Order', kind: 'number', required: false, options: [] }] };
/** The Tickets step with a List chosen and nothing made yet. */
export const tickets = { ...noTickets(), providers: [{ provider: 'clickup', label: 'ClickUp', linked: true, login: 'sam@example.com', levels }], provider: 'clickup', project: '1', shape, values: { 'f-client': 'o-1' }, hours: { 'st-1': 24, 'st-2': 30 }, epicInTitle: false };
/** The same approved Stories with the first of them on the board, changed since. */
export const onTheBoard = { ...refinement, stories: stories.map(entry => entry.id === 'st-1' ? { ...entry, version: 2 } : entry), board: { provider: 'clickup', project: '1', name: 'Backlog', type: '', values: {}, epicInTitle: false, tickets: [{ storyId: 'st-1', version: 1, title: titles['st-1'], provider: 'clickup', project: '1', id: 't-1', url: 'https://app.clickup.com/t/t-1', at: '2026-11-05T09:00:00Z', by: 'Sam', waitsOn: [] }] } };

const run = (id, reader, more = {}) => ({
  id, reader, model: reader, readAt: '2026-11-04T10:00:00Z', use: refinement.use, working: false, failed: false, screens: ['Today', 'Settings'], hidden: ['A message to the technician'], setAside: ['Weather'],
  questions: [{ ask: 'Which bookkeeping package do the hours go to?', heavy: true }], epics: refinement.epics.map(epic => ({ title: epic.title, stories: stories.filter(entry => entry.epicId === epic.id).map(({ title }) => title) })), checks: 14, approved: 3, missing: [], unread: 0, ...more,
});
/** Two models that read the same material. */
export const runs = [run(refinement.id, 'Example model'), run('rf-0000000000bb', 'Another model', { hidden: ['Rights per person', 'A message to the technician'], approved: 0, checks: 22, missing: ['Settings'], use: { ...refinement.use, seconds: 2400 } })];
