import { escape } from '../../core/dom.js';
import { compactDuration, count, decimal, percent, plural } from '../../core/format.js';
import { buildHash } from '../../core/route.js';
import { finishLadder } from '../../cards/card-model.js';
import { barList, callout, columns, emptyState, figures, note, page, section, segmented, skeleton, standing, toolbar } from '../../core/ui.js';

const reasonLabels = { defect: 'Defect', requirement: 'Requirement changed', misunderstood: 'Misunderstood', environment: 'Environment', unknown: 'No reason given' };
const notCollected = 'Not collected yet';

/** What a person calls a quarter, such as `2026 Q4` for `2026-Q4`. */
export const quarterLabel = id => String(id ?? '').replace('-', ' ');

function choices({ teams, team, quarters, quarter }) {
  const to = query => `#${buildHash('season', query)}`;
  return toolbar([
    teams.length > 1 ? segmented({ label: 'Team', items: teams.map(name => ({ id: name, label: name, selected: name === team, href: to({ team: name, quarter: quarter.id }) })) }) : '',
    segmented({ label: 'Quarter', items: quarters.map(({ id }) => ({ id, label: quarterLabel(id), selected: id === quarter.id, href: to({ team, quarter: id }) })) }),
  ]);
}

function totals({ rightFirstTime: first, sets, daysLiveAdded, cracks, mends }) {
  return figures([
    { label: 'Days live added', value: count(daysLiveAdded), means: 'Across the Team’s released cards.' },
    first ? { label: 'Right first time', value: percent(first.share), means: `Of ${count(first.cards)} shipped cards with gate facts: no defect or unknown bounce.` } : { label: 'Right first time', value: notCollected, quiet: true, means: 'Needs gate facts from Ploeg.' },
    { label: 'Cracks confirmed', value: count(cracks), means: `${plural(mends, 'crack')} mended this quarter. More reported after rollout is a good sign.` },
    sets ? { label: 'Sets complete', value: `${count(sets.complete)} of ${count(sets.total)}`, means: 'Every card of an Epic is there.' } : { label: 'Sets complete', value: notCollected, quiet: true, means: 'Needs set facts from Ploeg.' },
  ], { label: 'Team totals' });
}

function medians(medians) {
  if (!medians) return '';
  const one = (label, median, format, means) => median
    ? { label, value: format(median.value), means: `${means} Median of ${plural(median.cards, 'card')}.` }
    : { label, value: notCollected, quiet: true, means: 'No shipped card carries this figure yet.' };
  return section({
    id: 'season-medians', title: 'Typical card', description: 'Half of the cards shipped this quarter took longer, half shorter.',
    body: figures([
      one('Lead time', medians.leadTimeSeconds, compactDuration, 'From task to release.'),
      one('First feedback', medians.firstFeedbackSeconds, compactDuration, 'From ready to the first answer of a person.'),
      one('CI minutes', medians.ciMinutes, value => `${decimal(value, 1)} min`, 'Every CI job attempt added up.'),
      one('Flow efficiency', medians.flowEfficiency, percent, 'The part of the time that somebody worked on it.'),
    ], { label: 'Team medians' }),
  });
}

const finishes = reached => section({
  id: 'season-finishes', title: 'Finishes reached', description: 'Cards that crossed a finish step this quarter.',
  body: barList(finishLadder.filter(step => step.level > 0).map(({ key, label, days }) => ({ label, value: reached[key] ?? 0, text: count(reached[key] ?? 0), detailHtml: `${count(days)} days live` })), { label: 'Finishes reached' }),
});

const bounces = reasons => section({
  id: 'season-bounces', title: 'Why work went back', description: 'A changed requirement or a misunderstanding points at the process, not at a person.',
  body: reasons
    ? barList(Object.entries(reasons).map(([reason, total]) => ({ label: reasonLabels[reason] ?? reason, value: total, text: count(total) })), { label: 'Bounce reasons' })
    : note({ text: `${notCollected}: Ploeg does not send gate facts for these cards.` }),
});

/**
 * A Team's season: what its cards did in one quarter. It counts for the Team and never for a person.
 * @param {{ data: Record<string, any>|null, loading: boolean, error: string }} view
 */
export function seasonPage({ data, loading, error }) {
  if (!data) return page([loading ? skeleton({ rows: 4, variant: 'list' }) : callout({ tone: 'danger', title: 'Could not read the season', body: escape(error || 'The workbench did not answer.') })]);
  if (!data.team) return page([emptyState({ icon: 'calendar', title: 'No Teams', body: 'Your account has no Ploeg Teams, so there is no season to show.' })]);
  const { aggregates, justStarted, quarter, source } = data;
  return page([
    choices(data),
    standing({ id: 'season', head: `${plural(aggregates.shipped, 'card')} shipped in ${quarterLabel(quarter.id)}`, icon: 'cards', sub: 'Team totals only. No person is named or counted here, and nothing on this page ranks anyone.' }),
    justStarted ? note({ text: `${quarterLabel(justStarted)} has just started, so this shows ${quarterLabel(quarter.id)}.` }) : '',
    source?.kind === 'scan' ? note({ text: `Ploeg has no card list yet, so these totals cover the Team’s ${count(source.scanned)} most recently updated Work Items.` }) : '',
    totals(aggregates), medians(aggregates.medians), columns([finishes(aggregates.finishes), bounces(aggregates.bounceReasons)], { min: 'lg' }),
  ]);
}
