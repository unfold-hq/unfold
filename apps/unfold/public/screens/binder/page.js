import { escape } from '../../core/dom.js';
import { count, dateTime, plural, relative } from '../../core/format.js';
import { cardView } from '../../cards/card-model.js';
import { copyCard, momentText, oddsPercent, patternBasisPoints, periodLabel, pullText, roleLabel } from '../../cards/collection-model.js';
import { button, callout, cardPicture, cardTile, cardTiles, cluster, dl, emptyState, field, figures, inView, note, page, rows, row, section, segmented, skeleton, stack, statusLine, toolbar } from '../../core/ui.js';

const waits = ({ copy }) => copy.waitingIn && !copy.pull;

/** The period a pack covers, read from its id. */
export function periodFromId(id) {
  const week = /^([0-9]{4})-W([0-9]{2})$/.exec(id ?? '');
  if (week) return { kind: 'week', week: Number(week[2]), year: Number(week[1]) };
  const [team, start] = String(id ?? '').split('~');
  return { kind: 'sprint', team, start: `${start}T00:00:00Z`, end: `${start}T00:00:00Z` };
}

function packOf({ copy }) {
  const week = /^([0-9]{4})-W([0-9]{2})$/.exec(copy.waitingIn ?? '');
  return week ? `Week ${Number(week[2])} · ${week[1]}` : String(copy.waitingIn ?? '').replace('~', ' sprint from ');
}

function tile(entry, { focus, painted }) {
  const { card, copy } = entry, shown = cardView(copyCard(card, copy)), waiting = waits(entry), role = roleLabel(copy.role), finish = shown.finish.label;
  return cardTile({
    title: shown.title, meta: [`${escape(role)} · ${escape(finish)}`, copy.pull ? escape(pullText(copy.pull)) : ''],
    picture: cardPicture(waiting ? { sealed: ['Pull waiting', `${packOf(entry)} pack`] } : painted ? { canvas: { thumb: card.workItemId } } : { words: [shown.state.label, shown.title, finish] }),
    action: 'binder-focus', data: { id: card.workItemId }, pressed: card.workItemId === focus,
    label: `${shown.title}, ${role} copy, ${finish}${waiting ? `, waiting in your ${packOf(entry)} pack` : ''}`,
  });
}

function pulled({ copy }, odds) {
  const { pull } = copy;
  if (!pull) return copy.waitingIn ? `Waits in your <a href="#packs">${escape(packOf({ copy }))} pack</a>. Until you open it, the card shows its own pattern.` : 'None: its moments came before your packs began.';
  const chance = patternBasisPoints(odds, pull.pattern);
  return `${escape(pullText(pull))}${chance === null ? '' : `, a chance of ${escape(oddsPercent(chance))}`}. From your ${escape(periodLabel(periodFromId(pull.packId)))} pack, ${escape(dateTime(pull.pulledAt))}.`;
}

/** What stands under the card that is shown large. */
export function focusFacts(entry, odds) {
  if (!entry) return '';
  const { card, copy, lastActivityAt } = entry, id = card.workItemId, roles = [...copy.roles.map(roleLabel), copy.steward ? 'Steward, you answer for this change' : ''].filter(Boolean);
  return section({
    id: 'binder-shown', title: cardView(copyCard(card, copy)).title,
    body: stack([dl([
      ['You', roles.length ? escape(roles.join(', ')) : 'No role recorded'], ['Pull', pulled(entry, odds)], lastActivityAt ? ['Last moment', escape(relative(lastActivityAt))] : null,
    ].filter(Boolean), { rows: true }), cluster([button({ label: 'Card page', href: `#card/${encodeURIComponent(id)}`, size: 'sm' }), button({ label: `Work Item ${id}`, href: `#work/${encodeURIComponent(id)}`, size: 'sm' })])]),
  });
}

/**
 * What happened to the person's cards since their last visit: all of it at once where motion is reduced, otherwise the
 * moment that plays now.
 * @param {{ title: string, moment: object }[]} moments
 * @param {{ index?: number, still?: boolean }} [options]
 */
export function awayMarkup(moments, { index = 0, still = false } = {}) {
  if (!moments.length) return '';
  const skip = button({ label: still ? 'Done' : 'Skip', size: 'sm', action: 'binder-away-skip' });
  if (still) return section({ id: 'binder-while', title: 'While you were away', level: 3, actions: skip, body: rows(moments.map(({ title, moment }) => row({ title, text: momentText(moment) })), { framed: true }) });
  const at = Math.min(index, moments.length - 1), { title, moment } = moments[at];
  return `<div role="status" aria-live="polite">${cluster([statusLine({ icon: 'clock', text: `While you were away, ${count(at + 1)} of ${count(moments.length)}`, detail: `${title}: ${momentText(moment)}` }), skip], { align: 'between' })}</div>`;
}

function collected({ cards, pulled: pulls, released, daysLive, daysLiveThisQuarter, quarter, mends }) {
  return figures([
    { label: 'Cards', value: count(cards), means: pulls ? `${count(pulls)} pulled from packs.` : 'None pulled yet.' },
    { label: 'Released', value: count(released), means: 'Live in production.' },
    { label: 'Days live', value: count(daysLive), means: `${count(daysLiveThisQuarter)} of them in ${quarter.replace('-', ' ')} so far.` },
    { label: 'Mends', value: count(mends), means: mends ? 'Cracks fixed on your cards.' : 'No cracks to fix.' },
  ], { label: 'Your collection' });
}

function filters({ teams, roles }, { team, role }) {
  if (teams.length < 2 && roles.length < 2) return '';
  return toolbar([
    teams.length > 1 ? field({ id: 'binder-team', label: 'Team', inline: true, type: 'select', value: team, options: [{ value: '', label: 'All Teams' }, ...teams.map(name => ({ value: name, label: name }))] }) : '',
    roles.length > 1 ? segmented({ label: 'Role', action: 'binder-role', items: ['', ...roles].map(name => ({ id: name, label: name ? roleLabel(name) : 'All roles', selected: name === role })) }) : '',
  ]);
}

function notices({ identity, source }) {
  return [
    identity.source === 'none' ? callout({ icon: 'user', title: 'Tell Unfold which logins are yours', body: 'Your binder finds your cards by the forge and tracker logins of the people who worked on them.', actions: button({ label: 'Add your logins', href: '#settings/cards', size: 'sm' }) }) : '',
    source.kind === 'scan' ? note({ text: `Ploeg has no card list yet, so Unfold read your Teams’ ${count(source.scanned)} most recently updated Work Items${source.truncated ? ' and may have missed older cards' : ''}.` }) : '',
  ];
}

/**
 * The binder: the person's own copies of Run cards. One stands large with its facts, the others beside it to choose
 * from.
 * @param {{ data: Record<string, any>|null, loading: boolean, error: string, odds: object|null, team: string, role: string, sort?: string }} view
 * @param {{ copies: object[], shown: object|null, away?: string, painted: boolean }} options `copies` are the ones that pass the filters, `painted` says that the browser can paint them.
 */
export function binderPage({ data, loading, error, odds, team, role, sort }, { copies, shown, away = '', painted }) {
  if (!data) return page([loading ? skeleton({ rows: 6, variant: 'cards' }) : callout({ tone: 'danger', title: 'Could not open your binder', body: escape(error || 'The workbench did not answer.') })]);
  if (!data.copies.length) return page([...notices(data), emptyState({ icon: 'cards', title: 'No cards yet', body: data.identity.logins.length ? 'No card in your Teams names your logins yet. Cards appear here when you carry, review, test or accept a Work Item.' : 'Add your logins and your cards appear here.' })]);
  const waiting = data.copies.filter(waits).length, focus = shown?.card.workItemId;
  return page([
    ...notices(data),
    waiting ? statusLine({ icon: 'pack', text: `${plural(waiting, 'card waits', 'cards wait')} in a pack.`, detailHtml: '<a href="#packs">Open your packs</a> to see what they became.' }) : '',
    collected(data.readouts),
    inView({ shown: [`<div id="binder-away">${away}</div>`, '<unfold-card id="binder-focus"></unfold-card>', `<div id="binder-focus-facts">${focusFacts(shown, odds)}</div>`], body: section({
      id: 'binder-cards', title: 'All cards', count: copies.length, description: sort === 'rarity' ? 'Rarest first.' : 'Newest moment first.',
      body: stack([filters(data.filters, { team, role }), copies.length ? cardTiles(copies.map(entry => tile(entry, { focus, painted })), { label: 'Your cards' }) : note({ text: 'No card matches these filters.' })], { gap: 'lg' }),
    }) }),
  ]);
}
