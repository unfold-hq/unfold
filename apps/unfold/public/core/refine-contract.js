import { escape, safeUrl } from './dom.js';
import { listed, plural } from './format.js';
import { markdown } from './markdown.js';
import { wantedPoints } from './refine-heard.js';
import { amount } from './refine-money.js';
import { scopeText } from './refine-proposal.js';
import { day, verdicts } from './refine-verdict.js';
import { button, callout, disclosure, dl, iconButton, timeAgo } from './ui.js';

const daysInMonth = 30.4375;

/** Whole months the work takes, rounded up, because a contract counts in months. Null without any time. */
export function monthsOf({ weeks, startOn, endsOn }) {
  if (!startOn || !endsOn) return weeks ? Math.ceil(weeks * 7 / daysInMonth) : null;
  const [[fromYear, fromMonth, fromDay], [toYear, toMonth, toDay]] = [startOn, endsOn].map(date => date.split('-').map(Number));
  return Math.max(1, (toYear - fromYear) * 12 + toMonth - fromMonth + (toDay > fromDay ? 1 : 0));
}

/** What the contract system may ask for, by the name it has between braces in the address. */
export function contractValues({ language }, { offer, contract: { terms } }, page) {
  const written = value => value === null || value === undefined ? '' : String(value);
  return { client: offer.client, name: offer.name, amount: (terms.amountCents / 100).toFixed(2), months: written(monthsOf(terms)), weeks: written(terms.weeks), start: written(terms.startOn), end: written(terms.endsOn), link: page, scope: scopeText(offer, language) };
}

/** The address of a new contract with every value filled in. */
export const contractAddress = (address, values) => address.replace(/\{([a-z]+)\}/g, (_, name) => encodeURIComponent((values[name] ?? '').toWellFormed()));

/** Whether a contract opens without the text of the work, so that somebody has to paste it. */
export const opensWithoutText = place => Boolean(place) && !place.address.includes('{scope}');

const parts = { amount: 'the amount', time: 'the dates', work: 'the work' };
const capital = text => text.charAt(0).toUpperCase() + text.slice(1);

/** That somebody opened a contract with this amount, and what is no longer the same. Unfold does not know whether it was signed. */
export function contractNote({ contract: { made } }) {
  if (!made) return '';
  const { by, at, amountCents, weeks, endsOn, changed } = made, time = endsOn ? `, done by ${day(endsOn)}` : weeks ? `, within ${plural(weeks, 'week')}` : '';
  return callout({ tone: changed.length ? 'attention' : 'neutral', icon: 'file', title: `A contract was opened in ${made.place}`, body: `<p>By ${escape(by)}, ${timeAgo(at)}, for ${amount(amountCents)}${time}.</p>${changed.length ? `<p>${capital(listed(changed.map(change => parts[change])))} changed since. Change the contract too, or make it again.</p>` : ''}`, actions: button({ label: 'Forget this', size: 'sm', action: 'contract-forget' }) });
}

function lookAtFirst({ refinement, amount: { offer, estimate, choices, contract: { terms } } }) {
  const count = offer.open.length, points = [
    ...(estimate.readiness.say === 'agree' ? [] : [`<span class="estimate-verdicts">${verdicts(estimate)}</span>`]),
    ...(count ? [`${plural(count, 'question')} for the client ${count === 1 ? 'has' : 'have'} no answer yet. The contract names ${count === 1 ? 'it' : 'them'} as something the client still has to answer.`] : []),
    ...wantedPoints(refinement.heard, choices),
    ...(offer.client ? [] : [`There is no client name yet. <a href="#refine/${refinement.id}/material">Fill it in</a>.`]),
    ...(terms.startOn ? [] : ['There is no start yet. With one, the contract gets its dates.']),
  ];
  return points.length ? callout({ tone: 'attention', title: 'Look at this first', body: `<ul class="contract-first">${points.map(point => `<li>${point}</li>`).join('')}</ul>` }) : '';
}

function takesText(terms) {
  const months = monthsOf(terms);
  return terms.weeks ? `${plural(terms.weeks, 'week')}, ${plural(months, 'month')} in the contract` : '';
}

function placeForm({ admin, amount: { contract: { place } } }) {
  if (!admin) return place ? '' : '<p class="meta">An administrator can have Unfold open your contract system filled in.</p>';
  const form = `<form data-form="contract-place" class="contract-place"><div class="field"><label class="field-label" for="contract-place-name">What you call it</label><input id="contract-place-name" name="name" maxlength="60" required value="${escape(place?.name ?? '')}"></div><div class="field"><label class="field-label" for="contract-place-address">Address of a new contract</label><textarea id="contract-place-address" name="address" rows="4" maxlength="2000" spellcheck="false" required aria-describedby="contract-place-hint" placeholder="https://contracts.example.com/new?client={client}&amp;amount={amount}#scope={scope}">${escape(place?.address ?? '')}</textarea><p id="contract-place-hint" class="field-hint">Unfold fills in {client}, {name}, {amount}, {months}, {weeks}, {start}, {end} and {link}, and {scope} behind a #.</p></div><div id="contract-place-failure" role="alert"></div><div class="refine-tools-end">${button({ label: 'Save', size: 'sm', type: 'submit' })}${place ? button({ label: 'Remove', size: 'sm', variant: 'danger-ghost', action: 'contract-place-remove' }) : ''}</div></form>`;
  return disclosure({ id: 'contract-place', summary: place ? `Contracts are made in ${place.name}` : 'Have Unfold open your contract system', body: form });
}

function oneAmountFirst({ amount: { offer, estimate: { safe } } }) {
  const { low, high } = offer.amountCents ?? {};
  return callout({ tone: 'attention', title: 'A contract names one amount', body: `<p>${low ? `The client gets a range now, ${amount(low)} to ${amount(high)}.` : 'There is no amount yet.'}</p>`, actions: safe ? button({ label: `Agree to ${amount(safe.amountCents)}`, action: 'estimate-as', data: { as: 'amount' } }) : '' });
}

/** What goes along to a contract, to read before the contract system opens with it. */
export function contractSheet(model) {
  const { refinement, amount: view, page, contractNews } = model, { offer, contract: { place, terms } } = view;
  const link = place && terms ? safeUrl(contractAddress(place.address, contractValues(refinement, view, page))) : null;
  const news = contractNews ? callout({ tone: 'danger', title: 'The contract you opened is out of date', body: `<p>${escape(contractNews)}</p>` }) : '';
  const start = () => `<input id="contract-start" type="date" min="2000-01-01" aria-label="Start" value="${escape(terms.startOn ?? '')}">`;
  const facts = () => dl([['Client', offer.client ? escape(offer.client) : null], ['Amount', `${amount(terms.amountCents)} <span class="meta">excluding VAT</span>`], ['Start', start()], ['Takes', takesText(terms) || null], ['Done by', terms.endsOn ? day(terms.endsOn) : null]], { rows: true });
  const bare = opensWithoutText(place), text = () => `<section class="contract-text" aria-labelledby="contract-text-title"><h3 id="contract-text-title">${place && !bare ? 'The text that goes along' : 'The text for the contract'}</h3>${link && bare ? `<p class="meta">${escape(place.name)} opens without this text. Unfold copies it when you open ${escape(place.name)}, so you can paste it there.</p>` : ''}<div id="contract-text" class="prose" data-private lang="${escape(refinement.language)}">${markdown(scopeText(offer, refinement.language), { baseLevel: 4 })}</div></section>`;
  const actions = () => `<footer class="dialog-footer">${button({ label: 'Copy the text', icon: 'copy', action: 'contract-copy', variant: link ? 'secondary' : 'primary' })}${button({ label: 'Save as PDF', icon: 'download', action: 'contract-print' })}${link ? button({ label: `Open it in ${place.name}`, variant: 'primary', href: link, external: true, action: 'contract-opened' }) : ''}</footer>`;
  return `<div class="sheet dialog-frame"><header class="dialog-header sheet-header"><div class="sheet-heading"><h2 id="confirm-title">The contract</h2><p class="meta">Read what goes along. Unfold sends nothing to the client.</p></div>${iconButton({ icon: 'x', label: 'Close', action: 'close-dialog' })}</header><div class="dialog-body sheet-body contract-sheet">${news}${terms ? `${lookAtFirst(model)}${facts()}${text()}` : oneAmountFirst(model)}${placeForm(model)}</div>${terms ? actions() : ''}</div>`;
}
