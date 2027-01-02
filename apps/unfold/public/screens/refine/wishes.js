import { escape } from '../../core/dom.js';
import { badge, button, cluster, disclosure, field, form, openRow, pickList, row, rows, section, stack } from '../../core/ui.js';
import { plural } from '../../core/format.js';
import { elapsedTag } from '../../core/elapsed.js';
import { titlesOf, wishAbout, wishFailure, wishInHand, wishName, wishPrice } from '../../core/refine-wishes.js';
import { wordsOf } from './evidence.js';
import { titleList } from './story.js';

/** What the model writes down for the wish it works on now. */
export const wishNow = ({ work, language }) => `<p class="meta">${elapsedTag(work.startedAt)}</p>${work.latest ? `<p lang="${escape(language)}">${escape(work.latest)}</p>` : ''}`;

/** Where a wish stands: only one that waits for an answer asks something of a person. */
function standsAt(wish, refinement) {
  if (wishInHand(refinement, wish)) return { lead: '<span class="live-dot"></span>', tone: 'live', meta: 'Being worked out' };
  if (wish.state === 'taken') return { icon: 'check-circle', tone: 'success', meta: 'Taken in' };
  if (wish.question) return { icon: 'message', badge: badge({ tone: 'attention', label: 'Needs an answer' }) };
  if (wish.already.length) return { icon: 'check-circle', meta: 'Already in it' };
  const failed = wishFailure(refinement, wish);
  if (failed) return { icon: 'alert', tone: 'attention', text: failed };
  if (!wish.stories.length) return { icon: 'circle', meta: 'Not worked out yet' };
  return { icon: 'circle', meta: [wish.state === 'later' ? 'For later' : '', plural(wish.stories.length, 'new story', 'new stories')] };
}

function asking(wish, idle) {
  if (!idle) return `<p>${escape(wish.question)}</p>`;
  const id = `wish-answer-${wish.id}`;
  return `<p><strong>${escape(wish.question)}</strong></p>${wish.options.length ? pickList({ label: 'Answers to choose from', items: wish.options.map(option => ({ title: option, action: 'refine-wish-choose', data: { id: wish.id, answer: option } })) }) : ''}${form({ name: 'refine-wish-answer', compact: true, fields: [`<input type="hidden" name="id" value="${escape(wish.id)}">`, field({ id, name: 'answer', label: 'Your own answer', labelHidden: true, type: 'textarea', rows: 1, maxlength: 2000, placeholder: 'Or write your own answer' })], actions: button({ label: 'Answer', type: 'submit' }) })}`;
}

const priceText = price => `<p><strong>${escape(price.more)}</strong></p><p class="meta">${escape(price.after)}</p>`;

function outcome(wish, model, idle, storyRow) {
  const { refinement } = model, words = wordsOf(refinement), price = wishPrice(model, wish);
  if (wish.state === 'taken') return `<p>These stories are in the scope now.</p>${titleList(titlesOf(refinement, wish.took), refinement)}`;
  if (wish.question) return asking(wish, idle);
  if (wish.already.length) return `<p>The first version does this already, so it takes no extra work:</p>${titleList(titlesOf(refinement, wish.already), refinement)}`;
  if (!wish.stories.length) return '';
  const known = refinement.epics.some(epic => epic.id === wish.epic.id);
  const changes = wish.changes.flatMap(({ storyId, check }) => titlesOf(refinement, [storyId]).map(title => row({ title, titleHtml: words(title), textHtml: words(check) })));
  return stack([price ? priceText(price) : '', `<p class="meta">${known ? 'Belongs to' : 'Gets an epic of its own:'} ${words(wish.epic.title)}</p>`, storyRow ? rows(wish.stories.map(storyRow)) : '', changes.length ? section({ title: 'Stories that get a check more', level: 4, body: rows(changes) }) : '']);
}

function choices(wish, refinement) {
  const decide = (label, state, more = {}) => button({ label, size: 'sm', action: 'refine-wish-decide', data: { id: wish.id, state }, ...more });
  if (wish.state === 'taken') return [decide('Take it out again', 'open')];
  const again = !wish.stories.length && !wish.question && !wish.already.length && !refinement.work ? button({ label: 'Work it out', size: 'sm', icon: 'spark', action: 'refine-wish-again', data: { id: wish.id } }) : '';
  return [again, wish.stories.length ? decide('Take it in', 'taken', { icon: 'check' }) : '', wish.stories.length && wish.state === 'open' ? decide('Leave it for later', 'later') : '', button({ label: 'Remove', size: 'sm', variant: 'ghost', action: 'refine-wish-remove', data: { id: wish.id } })];
}

const latest = refinement => `<div id="refine-wish-now" data-private>${wishNow(refinement)}</div>`;
const mayDecide = ({ work }) => !work || work.kind === 'wish';

function wishRow(wish, model, storyRow) {
  const { refinement, mayEdit, open } = model, busy = wishInHand(refinement, wish), name = wishName(wish);
  const own = wish.title && wish.title.toLowerCase() !== wish.ask.toLowerCase() ? `<p data-private>${wordsOf(refinement)(wish.ask)}</p>` : '';
  const body = [own, busy ? latest(refinement) : '', outcome(wish, model, mayEdit && !refinement.work, storyRow), mayEdit && !busy && mayDecide(refinement) ? cluster(choices(wish, refinement)) : ''];
  return openRow({ id: wish.id, title: name, ...standsAt(wish, refinement), open: open.has(wish.id) || Boolean(wish.question && !open.has(`${wish.id}-shut`)), body: stack(body) });
}

const askForm = work => form({ name: 'refine-wish', compact: true, fields: field({ id: 'refine-wish-ask', name: 'ask', label: 'What the client also wants', labelHidden: true, type: 'textarea', rows: 1, maxlength: 2000, placeholder: 'For example: customers can move an appointment themselves', disabled: Boolean(work) }), actions: button({ label: 'Work it out', type: 'submit', icon: 'spark', disabled: Boolean(work) }) });
const newestFirst = wishes => [...wishes].reverse();

/** The wishes beside the amount: what each adds, to take in or keep for later, with the field to ask for more. */
export function wishesBesideAmount(model) {
  const { refinement, reads, open } = model, { wishes = [], work } = refinement, words = wordsOf(refinement);
  if (!wishes.length && !reads) return '';
  const lines = newestFirst(wishes).map(wish => {
    const busy = wishInHand(refinement, wish), found = wish.state !== 'taken' && !busy && Boolean(wish.question || wish.already.length), price = found ? null : wishPrice(model, wish);
    const see = wish.stories.length ? button({ label: 'See the stories', size: 'sm', variant: 'ghost', action: 'refine-wish-open', data: { id: wish.id } }) : '';
    return row({ id: wish.id, title: wishName(wish), titleHtml: words(wishName(wish)), ...standsAt(wish, refinement), extra: [busy ? latest(refinement) : '', found ? outcome(wish, model, !work) : price ? priceText(price) : '', mayDecide(refinement) && !busy ? cluster([...choices(wish, refinement), see]) : ''] });
  });
  const aside = reads ? (refinement.essence?.setAside ?? []).filter(entry => !entry.keep && !wishAbout(refinement, entry.id)) : [];
  const left = aside.length ? disclosure({ id: 'estimate-aside', plain: true, open: open.has('estimate-aside'), summary: `${plural(aside.length, 'point', 'points')} left out of the first version`, body: rows(aside.map(entry => row({ title: entry.what, titleHtml: words(entry.what), controls: button({ label: 'What would it cost?', size: 'sm', action: 'refine-wish-aside', data: { id: entry.id }, disabled: Boolean(work) }) }))) }) : '';
  return section({ id: 'estimate-wishes', title: 'What else does the client want?', description: 'Unfold works out what it takes and what it costs. It counts once you take it in.', body: stack([reads ? askForm(work) : '', rows(lines, { framed: true }), left]) });
}

/** What the client asked for on top of the scope, with the field to ask for more. `storyRow` draws one Story of a wish. */
export function wishSection(model, storyRow) {
  const { refinement, mayEdit, reads } = model, { wishes = [], work } = refinement;
  if (!wishes.length && (!mayEdit || !reads)) return '';
  return section({ id: 'refine-wishes', title: 'What else does the client want?', count: wishes.length || null, description: 'Unfold works out what it takes, apart from the rest. It counts once you take it in.', body: stack([mayEdit && reads ? askForm(work) : '', rows(newestFirst(wishes).map(wish => wishRow(wish, model, storyRow)), { framed: true })]) });
}
