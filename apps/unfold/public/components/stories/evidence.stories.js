import { badge, barList, button, checks, factChecks, figures, partsBar, pinnedBar, shareBar, spanList, stack, trend } from '../index.js';
import { meta, story } from './shared.js';

export default meta('Evidence', {
  about: 'What speaks for and against a change, and the few numbers that matter, each with what it means.',
  uses: ['figures', 'checks', 'factChecks', 'barList', 'shareBar', 'trend', 'partsBar', 'spanList', 'pinnedBar'],
});

const days = ['12 Oct', '13 Oct', '14 Oct', '15 Oct', '16 Oct', '17 Oct', '18 Oct'];

export const Figures = story(() => figures([
  { label: 'Merged this week', value: 14, means: 'Three more than the week before.' },
  { label: 'Waits for a person', value: '6 h', means: 'Half of the work waited longer.', href: '#insights' },
  { label: 'Spent', value: 'US$ 18,40', means: 'Of US$ 50,00.' },
  { label: 'Tests written', value: 'Not reported', quiet: true, means: 'This agent does not count them.' },
], { label: 'This week' }));

export const Checks = story(() => checks([
  { about: 'Tests', tone: 'success', answer: '1.240 passed, 12 of them new.', evidence: '<a href="#work">Open the log</a>' },
  { about: 'Review', tone: 'attention', answer: 'One finding is still open.', evidence: 'The confirmation mail shows the old date.', actions: button({ label: 'See it', size: 'sm' }) },
  { about: 'Preview', tone: 'danger', answer: 'The page did not load.' },
  { about: 'Conflicts', tone: 'neutral', answer: 'Not checked yet.' },
], { label: 'What speaks for this change' }));

export const BeforeYouGoOn = story(() => factChecks([
  { ok: true, text: 'Long enough to work from.' },
  { ok: null, text: 'It does not say when it is done.' },
  { ok: false, text: 'It names a repository Unfold cannot reach.' },
], { label: 'Is this task clear?' }));

export const Bars = story(() => barList([
  { label: 'Codex', value: 18.4, text: 'US$ 18,40', detailHtml: '14 pieces of work' },
  { label: 'OpenHands', value: 6.2, text: 'US$ 6,20', href: '#runs' },
  { label: 'Claude Code', value: null, text: 'Not reported' },
], { label: 'Spend for each agent' }));

export const Shares = story(() => stack([
  shareBar({ label: 'Budget of this week', value: 18.4, max: 50, text: 'US$ 18,40 of US$ 50,00' }),
  shareBar({ label: 'Machines in use', value: 4, max: 4, text: '4 of 4', tone: 'attention' }),
  shareBar({ label: 'Storage', value: null, max: 10, text: 'Not reported' }),
], { gap: 'lg' }));

export const Trend = story(() => trend(days.map((label, index) => ({ label, value: [2, 4, 0, 7, 5, null, 3][index], text: index === 5 ? 'not reported' : `${[2, 4, 0, 7, 5, null, 3][index]} merged` })), { label: 'Merged each day' }));

export const PartsOfOneAmount = story(() => partsBar([
  { label: 'What we expect it to cost', value: 9800, text: '€ 9.800' },
  { label: 'Hours no developer looked at', value: 1900, text: '€ 1.900' },
  { label: 'What can still turn out differently', value: 1300, text: '€ 1.300' },
], { label: 'What the amount is made of' }));

export const PartsOverTime = story(() => spanList([
  { label: 'Planning', from: 1, to: 3, text: 'Weeks 1 to 3', until: '22 January' },
  { label: 'Reports for the client that go out every month', from: 3, to: 6, room: 8, text: 'Weeks 3 to 6', until: '12 February' },
  { label: 'Ledger', from: 6, to: 8, text: 'Weeks 6 to 8', until: '26 February' },
], { of: 8, label: 'When each part is made', heads: ['Part', 'Weeks', 'Ready on'] }));

export const AnswerInView = story(() => pinnedBar({ items: [{ value: '€ 13.000', was: '€ 11.500' }, { value: '8 weeks' }], end: badge({ label: '2 things to settle', tone: 'attention', size: 'sm' }), covered: false }));
