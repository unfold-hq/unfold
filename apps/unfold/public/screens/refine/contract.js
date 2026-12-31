import { escape, safeUrl } from '../../core/dom.js';
import { listed, plural } from '../../core/format.js';
import { markdown } from '../../core/markdown.js';
import { contractAddress, contractValues, monthsOf, opensWithoutText } from '../../core/refine-contract.js';
import { notCompared } from '../../core/refine-heard.js';
import { amount } from '../../core/refine-money.js';
import { scopeText } from '../../core/refine-proposal.js';
import { day, verdicts } from '../../core/refine-verdict.js';
import { button, callout, dialogFrame, disclosure, dl, field, form, row, rows, section, stack, timeAgo } from '../../core/ui.js';
import { useTheirs } from './estimate-steps.js';

const parts = { amount: 'the amount', time: 'the dates', work: 'the work' };
const capital = text => text.charAt(0).toUpperCase() + text.slice(1);

/** That somebody opened a contract with this amount, and what is no longer the same. Unfold does not know whether it was signed. */
export function contractNote({ contract: { made } }) {
  if (!made) return '';
  const { by, at, amountCents, weeks, endsOn, changed } = made, time = endsOn ? `, done by ${day(endsOn)}` : weeks ? `, within ${plural(weeks, 'week')}` : '';
  return callout({ tone: changed.length ? 'attention' : 'neutral', icon: 'file', title: `A contract was opened in ${made.place}`, body: `<p>By ${escape(by)}, ${timeAgo(at)}, for ${amount(amountCents)}${time}.</p>${changed.length ? `<p>${capital(listed(changed.map(change => parts[change])))} changed since. Change the contract too, or make it again.</p>` : ''}`, actions: button({ label: 'Forget this', size: 'sm', action: 'contract-forget' }) });
}

/** What is not settled, at the last moment to look at it. */
function lookAtFirst({ refinement, amount: { offer, estimate, choices, contract: { terms } } }) {
  const count = offer.open.length, look = { icon: 'alert', tone: 'attention' };
  const points = [
    ...(estimate.readiness.say === 'agree' ? [] : verdicts(estimate).map(({ label }) => row({ ...look, title: label }))),
    count ? row({ ...look, title: `${plural(count, 'question')} for the client ${count === 1 ? 'has' : 'have'} no answer yet`, text: `The contract names ${count === 1 ? 'it' : 'them'} as something the client still has to answer.` }) : '',
    ...notCompared(refinement.heard, choices).map(({ about, says, against, value }) => row({ ...look, title: `${says}, and nobody compared that with ${against} yet`, controls: useTheirs(about, value) })),
    offer.client ? '' : row({ ...look, title: 'There is no client name yet', controls: button({ label: 'Fill it in', size: 'sm', href: `#refine/${refinement.id}/material` }) }),
    terms.startOn ? '' : row({ ...look, title: 'There is no start yet', text: 'With one, the contract gets its dates.' }),
  ].filter(Boolean);
  return points.length ? section({ id: 'contract-first', title: 'Look at this first', level: 3, body: rows(points, { framed: true }) }) : '';
}

const takesText = terms => terms.weeks ? `${plural(terms.weeks, 'week')}, ${plural(monthsOf(terms), 'month')} in the contract` : null;

function placeForm({ admin, amount: { contract: { place } } }) {
  if (!admin) return place ? '' : '<p class="meta">An administrator can have Unfold open your contract system filled in.</p>';
  const fields = [
    field({ id: 'contract-place-name', name: 'name', label: 'What you call it', value: place?.name, required: true, maxlength: 60 }),
    field({ id: 'contract-place-address', name: 'address', label: 'Address of a new contract', type: 'textarea', rows: 4, maxlength: 2000, spellcheck: false, required: true, value: place?.address, placeholder: 'https://contracts.example.com/new?client={client}&amount={amount}#scope={scope}', hint: 'Unfold fills in {client}, {name}, {amount}, {months}, {weeks}, {start}, {end} and {link}, and {scope} behind a #.' }),
    '<div id="contract-place-failure" role="alert"></div>',
  ];
  return disclosure({ id: 'contract-place', summary: place ? `Contracts are made in ${place.name}` : 'Have Unfold open your contract system', body: form({ name: 'contract-place', fields, actions: [place ? button({ label: 'Remove', variant: 'danger-ghost', action: 'contract-place-remove' }) : '', button({ label: 'Save', type: 'submit' })] }) });
}

function oneAmountFirst({ amount: { offer, estimate: { safe } } }) {
  const { low, high } = offer.amountCents ?? {};
  return callout({ tone: 'attention', title: 'A contract names one amount', body: `<p>${low ? `The client gets a range now, ${amount(low)} to ${amount(high)}.` : 'There is no amount yet.'}</p>`, actions: safe ? button({ label: `Agree to ${amount(safe.amountCents)}`, action: 'estimate-as', data: { as: 'amount' } }) : '' });
}

function contractTerms({ client }, terms) {
  const start = field({ id: 'contract-start', name: 'contract-start', label: 'Start', labelHidden: true, type: 'date', min: '2000-01-01', width: 'sm', value: terms.startOn ?? '' });
  return dl([['Client', client ? escape(client) : null], ['Amount', `${amount(terms.amountCents)} <span class="meta">excluding VAT</span>`], ['Start', start], ['Takes', takesText(terms)], ['Done by', terms.endsOn ? day(terms.endsOn) : null]], { rows: true });
}

/** What goes along to a contract, to read before the contract system opens with it. */
export function contractSheet(model) {
  const { refinement, amount: view, page, contractNews } = model, { offer, contract: { place, terms } } = view;
  const link = place && terms ? safeUrl(contractAddress(place.address, contractValues(refinement, view, page))) : null, bare = opensWithoutText(place);
  const news = contractNews ? callout({ tone: 'danger', title: 'The contract you opened is out of date', body: `<p>${escape(contractNews)}</p>` }) : '';
  const text = () => section({ id: 'contract-along', title: place && !bare ? 'The text that goes along' : 'The text for the contract', level: 3, description: link && bare ? `${place.name} opens without this text. Unfold copies it when you open ${place.name}, so you can paste it there.` : undefined, body: `<div id="contract-text" class="prose" data-private lang="${escape(refinement.language)}">${markdown(scopeText(offer, refinement.language), { baseLevel: 4 })}</div>` });
  const actions = terms ? [button({ label: 'Save as PDF', icon: 'download', action: 'contract-print' }), button({ label: 'Copy the text', icon: 'copy', action: 'contract-copy', variant: link ? 'secondary' : 'primary' }), link ? button({ label: `Open it in ${place.name}`, variant: 'primary', href: link, external: true, action: 'contract-opened' }) : ''] : undefined;
  return dialogFrame({ title: 'The contract', subtitle: 'Read what goes along. Unfold sends nothing to the client.', body: stack([news, ...(terms ? [lookAtFirst(model), contractTerms(offer, terms), text()] : [oneAmountFirst(model)]), placeForm(model)], { gap: 'lg' }), actions });
}
