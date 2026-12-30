import { escape } from '../../core/dom.js';
import { count, date, dateTime, plural } from '../../core/format.js';
import { momentText, oddsOneIn, oddsPercent, packSummaryText, patternBasisPoints, patternLabels, periodLabel, pullExtras, pullText, roleLabel } from '../../cards/collection-model.js';
import { button, callout, cardPicture, cardTile, cardTiles, emptyState, note, packStage, packTitle, page, row, rows, section, skeleton, stack, standing, statusLine, table, toggle } from '../../core/ui.js';

const oddsLink = words => `<a href="#packs/odds">${words}</a>`;
const failed = (title, error) => callout({ tone: 'danger', title, body: escape(error || 'The workbench did not answer.') });

/** What a pack holds, in one line. */
export const contentsLine = ({ count: cards, firsts, upgrades }) => [plural(cards, 'card'), firsts ? `${count(firsts)} new` : '', upgrades ? plural(upgrades, 'upgrade') : ''].filter(Boolean).join(' · ');

const states = {
  filling: pack => `Fills until ${date(pack.period.end)}, then you can open it`,
  opened: pack => `Opened ${dateTime(pack.openedAt)}`,
  sealed: () => 'Keeps until you open it',
};

const packRow = pack => row({
  id: `pack-${pack.id}`, title: periodLabel(pack.period), href: pack.state === 'opened' ? `#packs/${encodeURIComponent(pack.id)}` : undefined, icon: 'pack',
  meta: [escape(contentsLine(pack)), escape((states[pack.state] ?? states.sealed)(pack))],
});

const packList = (id, title, packs, description) => packs.length ? section({ id, title, count: packs.length, description, body: rows(packs.map(packRow), { framed: true }) }) : '';

/** The way past the reveals, once there is something to skip. */
export const skipButton = () => button({ label: 'Skip to summary', variant: 'ghost', action: 'pack-skip', id: 'pack-skip' });

function next(pack, { flat, sound }) {
  return packStage({
    title: periodLabel(pack.period), sub: contentsLine(pack), count: plural(pack.count, 'card'), note: pack.demo ? 'Demo pack. These cards are examples.' : '', flat, action: 'pack-stage',
    hint: flat ? 'Press Tear open.' : 'Drag across the top edge to tear it open, or press Tear open.',
    actions: [button({ label: 'Tear open', icon: 'pack', variant: 'primary', action: 'pack-primary', id: 'pack-primary', data: { id: pack.id }, kbd: 'Enter' })],
    aside: [toggle({ id: 'pack-sound', label: 'Sound', kind: 'switch', data: { packSound: true }, checked: sound }), oddsLink('See the odds')],
  });
}

/**
 * The packs of the signed-in person: the next one to tear open, those that wait after it, the one that fills now and
 * those that were opened.
 * @param {{ data: Record<string, any>|null, loading: boolean, error: string }} view
 * @param {{ flat?: boolean, sound?: boolean }} [options] `flat` says that this browser cannot draw the scene.
 */
export function shelfPage({ data, loading, error }, { flat = false, sound = false } = {}) {
  if (!data) return page([loading ? skeleton({ rows: 4, variant: 'list' }) : failed('Could not read your packs', error)]);
  const { packs, identity } = data, first = packs.find(pack => pack.next), filling = packs.filter(pack => pack.state === 'filling');
  return page([
    identity.source === 'none' ? callout({ icon: 'user', title: 'Tell Unfold which logins are yours', body: 'Packs hold your copies of Run cards. Unfold finds them by the logins of the people who worked on a card.', actions: button({ label: 'Add your logins', href: '#settings/cards', size: 'sm' }) }) : '',
    first ? next(first, { flat, sound }) : filling.length ? statusLine({ icon: 'clock', text: 'No pack waits for you.', detail: `The next one opens on ${date(filling[0].period.end)}.` }) : '',
    packs.length ? '' : emptyState({ icon: 'pack', title: 'No packs yet', body: 'A pack holds your cards with a moment in one period: minted, merged, released, a finish level crossed, cracked or mended. It seals when the period ends and keeps until you open it.' }),
    packList('packs-waiting', 'Next in line', packs.filter(pack => pack.state === 'sealed' && !pack.next), 'Packs open in order, oldest first.'),
    packList('packs-filling', 'Filling now', filling),
    packList('packs-opened', 'Opened', packs.filter(pack => pack.state === 'opened').reverse()),
    note({ html: `Packs are earned: each holds only your own cards. Pulls are cosmetic and drawn from ${oddsLink('published odds')}. They are recorded and never change. Nothing can be bought, re-rolled or traded.` }),
  ]);
}

const patternTable = patterns => table({
  caption: 'Foil pattern odds', compact: true, region: false, rowHeader: true,
  columns: [{ key: 'name', label: 'Foil pattern' }, { key: 'chance', label: 'Chance', numeric: true }, { key: 'about', label: 'About', numeric: true }],
  rows: patterns.map(({ label, basisPoints }) => ({ name: escape(label), chance: escape(oddsPercent(basisPoints)), about: escape(oddsOneIn(basisPoints)) })),
});

const extraRows = extras => rows(extras.map(({ label, detail, basisPoints }) => row({ title: label, text: detail, time: `<span class="num">${escape(oddsPercent(basisPoints))}</span>` })), { framed: true, label: 'Cosmetic extra odds' });

const rules = [
  'A pack holds only cards you earned: your copies with a moment in its period. Only their looks are drawn.',
  'A pull is cosmetic. It never changes a card’s facts, grade, finish or anything Ploeg authorizes, budgets or merges.',
  'A card is pulled once, in the first pack it appears in, and keeps that pull. Later packs show what changed: a finish rising, a crack, a mend.',
  'The draw is HMAC-SHA256 of your account, the Work Item and the pack with a key only the server holds. It is fixed before you open the pack, and Unfold records it. Opening a pack again cannot change it.',
  'The odds never depend on grade, finish, role or who you are.',
  'One pack per period per person. Packs cannot be bought, re-rolled, traded or given away, and they do not expire.',
  'The earned finish decides how much of a card the pattern covers: none while matte, the frame at foil, more at each step after.',
];

/** Every chance a pull is drawn with, and how a pull works. */
export function oddsPage({ odds, loading, error }) {
  if (!odds) return page([loading ? skeleton({ rows: 6, variant: 'table' }) : failed('Could not read the odds', error)], { width: 'reading' });
  const total = odds.patterns.reduce((sum, entry) => sum + entry.basisPoints, 0);
  return page([
    section({ id: 'odds-patterns', title: 'Foil pattern', description: `Every card’s first pull draws one pattern. The chances add up to ${oddsPercent(total)}.`, body: patternTable(odds.patterns) }),
    section({ id: 'odds-extras', title: 'Extras', description: 'Each extra is drawn on its own, apart from the pattern and from each other. A card can get none, one or all three.', body: extraRows(odds.extras) }),
    section({ id: 'odds-rules', title: 'How pulls work', body: `<ul class="prose">${rules.map(rule => `<li>${rule}</li>`).join('')}</ul>${note({ text: `Odds table version ${odds.version}.` })}` }),
  ], { width: 'reading' });
}

function drawn({ workItemId, card, kind, pull, moments }, painted) {
  const title = card?.title ?? `Work Item ${workItemId}`;
  return cardTile({
    title, picture: cardPicture(card && painted ? { canvas: { summary: workItemId } } : { words: [title] }),
    meta: [escape(kind === 'new' ? `New · ${pullText(pull)}` : `Upgrade · ${moments.map(momentText).join(' · ')}`), card ? '' : 'No longer in your Teams'],
  });
}

/** What a pack held. `fresh` says that the person opened it just now. */
export function packContents(opened, { fresh = false, painted = true } = {}) {
  const { pack } = opened;
  return stack([
    standing({
      id: 'pack-summary', head: packSummaryText(pack.entries), icon: 'pack', sub: `${periodLabel(pack.period)}, opened ${fresh ? 'just now' : dateTime(pack.openedAt)}.`,
      actions: fresh ? [button({ label: 'Add to binder', icon: 'cards', variant: 'primary', action: 'pack-to-binder', id: 'pack-to-binder' }), button({ label: 'Back to packs', href: '#packs', action: 'pack-back' })] : button({ label: 'Open your binder', icon: 'cards', href: '#binder' }),
    }),
    cardTiles(pack.entries.map(entry => drawn(entry, painted)), { label: 'Cards in this pack' }),
  ], { gap: 'xl' });
}

/** The page of a pack that was opened before. */
export function openedPage({ opened, loading, error }, { painted }) {
  return page([opened ? packContents(opened, { painted }) : loading ? skeleton({ rows: 4, variant: 'cards' }) : failed('Could not open this pack', error)]);
}

/** What a revealed card says over the stage: its pull with the chance of it, or what changed on a card the person already had. */
export function revealedTitle({ card, copy, kind, pull, moments, intensity, preview, finishLabel }, odds) {
  const about = `${card.title}, ${roleLabel(copy?.role)} copy`;
  if (kind === 'upgrade') return packTitle({ kind: 'Upgrade', main: moments.map(momentText).join(' · '), about });
  const chance = patternBasisPoints(odds, pull.pattern);
  return packTitle({
    kind: 'New card', main: pull.pattern === 'none' ? 'Plain' : `${patternLabels[pull.pattern] ?? pull.pattern} foil`, level: intensity.level, about,
    chance: `${oddsPercent(chance)} · ${oddsOneIn(chance)}`, extras: pullExtras(pull),
    note: preview ? `The pattern covers more of the card as it earns its finish. It is ${finishLabel} now.` : '',
  });
}
