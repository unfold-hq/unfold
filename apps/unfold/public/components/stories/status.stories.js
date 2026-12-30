import { avatar, badge, chip, cluster, count, stack, stateBadge } from '../index.js';
import { meta, story, words } from './shared.js';

export default meta('Status and people', {
  about: 'One short word with a glyph, never a colour alone. Use a badge only where a person compares states; a standing says it better for one thing.',
  uses: ['badge', 'stateBadge', 'chip', 'count', 'avatar'],
});

const tones = [['neutral', 'circle-dashed', 'Queued'], ['live', 'circle-half', 'Running'], ['attention', 'alert', 'Needs you'], ['review', 'pull-request', 'Ready for review'], ['success', 'check-circle', 'Done'], ['danger', 'x-circle', 'Failed'], ['severe', 'clock', 'Stopped retrying']];
const workItemStates = ['proposed', 'ingested', 'queued', 'leased', 'awaiting_review', 'needs_human', 'stale', 'withdrawn', 'done'];

export const OneForEveryTone = story(() => cluster(tones.map(([tone, glyph, label]) => badge({ tone, glyph, label }))));

export const Weights = story(() => cluster([badge({ tone: 'attention', glyph: 'alert', label: 'Solid', style: 'solid' }), badge({ tone: 'live', glyph: 'circle-half', label: 'Outline', style: 'outline' }), badge({ tone: 'success', glyph: 'check-circle', label: 'Plain', style: 'plain' }), badge({ tone: 'review', glyph: 'pull-request', label: 'Small', size: 'sm' }), badge({ label: 'Only words' })]));

export const HowWorkStands = story(() => cluster(workItemStates.map(state => stateBadge(state))));

export const WithItsReason = story(() => stack([stateBadge('needs_human', { reason: 'Budget ran out' }), stateBadge('needs_human', { reason: 'Reviewer still wants changes' }), stateBadge('stale', { reason: 'The cluster kept stopping the writer, which is not the fault of the work' })]));

export const Chips = story(() => cluster([chip({ label: words.repository, icon: 'branch' }), chip({ label: 'Labs', tone: 'review' }), chip({ label: 'Not routed', tone: 'severe', icon: 'alert', title: 'Ploeg could not find the repository' }), chip({ label: 'Open in tracker', href: 'https://example.org/tasks/624', external: true, icon: 'external' })]));

export const Counts = story(() => cluster([`<span>Work ${count(12)}</span>`, `<span>Everything ${count(1280)}</span>`, `<span>Waiting ${count(5, { tone: 'attention', label: '5 waiting on you' })}</span>`, `<span>Not known${count(null)}</span>`]));

export const Dots = story(() => cluster([...tones.map(([tone, , label]) => `<span class="cluster gap-xs"><span class="status-dot" data-tone="${tone}"></span><span class="meta">${label}</span></span>`), '<span class="cluster gap-xs"><span class="live-dot"></span><span class="meta">Works now</span></span>']));

export const PeopleAndAgents = story(() => cluster([avatar({ name: 'Sam de Vries' }), avatar({ name: 'Marit Vos', size: 'lg' }), avatar({ name: 'browser-operator', size: 'sm' }), avatar({ name: 'Builder', kind: 'agent' }), avatar({ name: 'Reviewer', kind: 'agent', size: 'lg' })]));
