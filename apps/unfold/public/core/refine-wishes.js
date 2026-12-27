import { escape } from './dom.js';
import { elapsedTag } from './elapsed.js';
import { namedDate, plural } from './format.js';
import { amount } from './refine-money.js';
import { badge, button, section } from './ui.js';

/** The wish about a point that was set aside, or undefined. */
export const wishAbout = ({ wishes = [] }, asideId) => wishes.find(wish => wish.asideId === asideId);

const nameOf = wish => wish.title || wish.ask;
const workedOn = ({ work }, wish) => work?.kind === 'wish' && work.storyId === wish.id;

/** What the model writes down for the wish it works on now. */
export const wishNow = ({ work, language }) => `<p class="meta">${elapsedTag(work.startedAt)}</p>${work.latest ? `<p lang="${escape(language)}">${escape(work.latest)}</p>` : ''}`;

function flag(wish, refinement) {
  if (workedOn(refinement, wish)) return badge({ tone: 'live', label: 'Being worked out' });
  if (wish.state === 'taken') return badge({ tone: 'success', label: 'Taken in' });
  if (wish.question) return badge({ tone: 'attention', label: 'Needs an answer' });
  if (wish.already.length) return badge({ tone: 'success', label: 'Already in it' });
  if (!wish.stories.length) return badge({ label: 'Not worked out yet' });
  return `${wish.state === 'later' ? badge({ label: 'For later' }) : ''}<span class="meta">${plural(wish.stories.length, 'new story', 'new stories')}</span>`;
}

const titlesOf = ({ stories }, ids) => ids.flatMap(id => stories.find(story => story.id === id)?.title ?? []);
const titleList = titles => `<ul class="refine-wish-titles">${titles.map(title => `<li>${escape(title)}</li>`).join('')}</ul>`;

/** What a wish adds to the amount and the time to agree to, or '' while there is no amount or it is not worked out. */
export function wishPrice({ amount: view }, { id, changes }) {
  const price = view?.ready && view.estimate?.wishes.find(entry => entry.id === id);
  if (!price) return '';
  const { byCents, byWeeks, endsOn, uncertain } = price;
  const more = [byCents ? `${amount(Math.abs(byCents))} ${byCents > 0 ? 'more' : 'less'}` : 'Fits in the same amount', ...(byWeeks === null ? [] : [byWeeks > 0 ? `${plural(byWeeks, 'week')} later` : 'no later'])];
  return `<strong>${more.join(', ')}</strong><span class="meta">Then ${amount(price.amountCents)}${endsOn ? ` and done by ${namedDate(`${endsOn}T12:00`)}` : ''}.${uncertain ? ' Not certain yet, because part of it waits for an answer.' : ''}${changes.length ? ` Without the extra checks on ${plural(changes.length, 'story', 'stories')} you have.` : ''}</span>`;
}

function asking(wish, idle) {
  if (!idle) return `<p>${escape(wish.question)}</p>`;
  const id = `wish-answer-${wish.id}`;
  return `<p class="refine-ask">${escape(wish.question)}</p>${wish.options.length ? `<div class="refine-options">${wish.options.map(option => `<button type="button" class="refine-option" data-action="refine-wish-choose" data-id="${wish.id}" data-answer="${escape(option)}">${escape(option)}</button>`).join('')}</div>` : ''}<form data-form="refine-wish-answer" class="refine-own"><input type="hidden" name="id" value="${wish.id}"><label class="sr-only" for="${id}">Your own answer</label><textarea id="${id}" name="answer" rows="1" maxlength="2000" placeholder="Or write your own answer"></textarea>${button({ label: 'Answer', size: 'sm', type: 'submit' })}</form>`;
}

function outcome(wish, model, idle, storyItem) {
  const { refinement } = model, price = wishPrice(model, wish);
  if (wish.state === 'taken') return `<p lang="en">These stories are in the scope now.</p>${titleList(titlesOf(refinement, wish.took))}`;
  if (wish.question) return asking(wish, idle);
  if (wish.already.length) return `<p lang="en">The first version does this already, so it takes no extra work:</p>${titleList(titlesOf(refinement, wish.already))}`;
  if (!wish.stories.length) return '';
  const known = refinement.epics.some(epic => epic.id === wish.epic.id);
  const changes = wish.changes.flatMap(({ storyId, check }) => titlesOf(refinement, [storyId]).map(title => `<li><strong>${escape(title)}</strong> ${escape(check)}</li>`));
  return `${price ? `<p class="refine-wish-price" lang="en">${price}</p>` : ''}<p class="meta"><span lang="en">${known ? 'Belongs to' : 'Gets an epic of its own:'}</span> ${escape(wish.epic.title)}</p><ul class="refine-stories">${wish.stories.map(storyItem).join('')}</ul>${changes.length ? `<div class="refine-part"><h4 lang="en">Stories that get a check more</h4><ul>${changes.join('')}</ul></div>` : ''}`;
}

function choices(wish, refinement) {
  const decide = (label, state, more = {}) => button({ label, size: 'sm', action: 'refine-wish-decide', data: { id: wish.id, state }, ...more });
  if (wish.state === 'taken') return decide('Take it out again', 'open');
  const again = !wish.stories.length && !wish.question && !wish.already.length && !refinement.work ? button({ label: 'Work it out', size: 'sm', icon: 'spark', action: 'refine-wish-again', data: { id: wish.id } }) : '';
  const settle = wish.stories.length ? `${decide('Take it in', 'taken', { variant: 'primary', icon: 'check' })}${wish.state === 'open' ? decide('Leave it for later', 'later') : ''}` : '';
  return `${again}${settle}${button({ label: 'Remove', size: 'sm', variant: 'ghost', action: 'refine-wish-remove', data: { id: wish.id } })}`;
}

function wishItem(wish, model, storyItem) {
  const { refinement, mayEdit, open } = model;
  const busy = workedOn(refinement, wish);
  const shown = open.has(wish.id) || (wish.question && !open.has(`${wish.id}-shut`));
  const words = wish.title && wish.title.toLowerCase() !== wish.ask.toLowerCase() ? `<p class="refine-wish-ask" data-private>${escape(wish.ask)}</p>` : '';
  const latest = busy ? `<div id="refine-wish-now" data-private>${wishNow(refinement)}</div>` : '';
  const actions = mayEdit && !busy && (!refinement.work || refinement.work.kind === 'wish') ? choices(wish, refinement) : '';
  return `<li><details class="refine-wish" id="${wish.id}"${shown ? ' open' : ''}><summary><span class="refine-story-title">${escape(nameOf(wish))}</span><span class="refine-story-flags" lang="en">${flag(wish, refinement)}</span></summary><div class="refine-story-body">${words}${latest}${outcome(wish, model, mayEdit && !refinement.work, storyItem)}${actions ? `<div class="refine-story-actions" lang="en">${actions}</div>` : ''}</div></details></li>`;
}

const askForm = work => `<form data-form="refine-wish" class="refine-own"><label class="sr-only" for="refine-wish-ask">What the client also wants</label><textarea id="refine-wish-ask" name="ask" rows="1" maxlength="2000" placeholder="For example: customers can move an appointment themselves"${work ? ' disabled' : ''}></textarea>${button({ label: 'Work it out', size: 'sm', type: 'submit', icon: 'spark', disabled: Boolean(work) })}</form>`;

/** The wishes beside the amount: what each adds, to take in or keep for later, with the field to ask for more. */
export function wishesBesideAmount(model) {
  const { refinement, reads } = model, { wishes = [], work, language } = refinement;
  if (!wishes.length && !reads) return '';
  const free = !work || work.kind === 'wish';
  const rows = [...wishes].reverse().map(wish => {
    const busy = workedOn(refinement, wish), found = wish.state !== 'taken' && !busy && Boolean(wish.question || wish.already.length), price = found ? '' : wishPrice(model, wish);
    const said = found ? `<div class="refine-wish-found">${outcome(wish, model, !work)}</div>` : price ? `<div class="refine-wish-price">${price}</div>` : '';
    const now = busy ? `<div id="refine-wish-now" data-private>${wishNow(refinement)}</div>` : '';
    return `<li id="${wish.id}"><div class="estimate-wish-head"><p class="refine-wish-name" lang="${escape(language)}">${escape(nameOf(wish))}</p><span class="refine-story-flags">${flag(wish, refinement)}</span></div>${now}${said}${free && !busy ? `<div class="refine-story-actions">${choices(wish, refinement)}${wish.stories.length ? button({ label: 'See the stories', size: 'sm', variant: 'ghost', action: 'refine-wish-open', data: { id: wish.id } }) : ''}</div>` : ''}</li>`;
  });
  const aside = reads ? (refinement.essence?.setAside ?? []).filter(entry => !entry.keep && !wishAbout(refinement, entry.id)) : [];
  const left = aside.length ? `<details class="estimate-aside" id="estimate-aside"${model.open.has('estimate-aside') ? ' open' : ''}><summary>${plural(aside.length, 'point', 'points')} left out of the first version</summary><ul lang="${escape(language)}">${aside.map(entry => `<li><span>${escape(entry.what)}</span>${button({ label: 'What would it cost?', size: 'sm', action: 'refine-wish-aside', data: { id: entry.id }, disabled: Boolean(work) })}</li>`).join('')}</ul></details>` : '';
  return section({ id: 'estimate-wishes', title: 'What else does the client want?', description: 'Unfold works out what it takes and what it costs. It counts once you take it in.', body: `${reads ? askForm(work) : ''}${rows.length ? `<ul class="estimate-wishes">${rows.join('')}</ul>` : ''}${left}` });
}

/** What the client asked for on top of the scope, with the field to ask for more. `storyItem` draws one Story of a wish. */
export function wishSection(model, storyItem) {
  const { refinement, mayEdit, reads } = model;
  const { wishes = [], work } = refinement;
  if (!wishes.length && (!mayEdit || !reads)) return '';
  const ask = mayEdit && reads ? askForm(work) : '';
  const list = wishes.length ? `<ul class="refine-stories refine-wishes" lang="${escape(refinement.language)}">${[...wishes].reverse().map(wish => wishItem(wish, model, storyItem)).join('')}</ul>` : '';
  return `<div class="refine-extra">${section({ id: 'refine-wishes', title: 'What else does the client want?', count: wishes.length || null, description: 'Unfold works out what it takes, apart from the rest. It counts once you take it in.', body: `${ask}${list}` })}</div>`;
}
