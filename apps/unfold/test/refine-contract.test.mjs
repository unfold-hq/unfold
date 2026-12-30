import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contractAddress, contractValues, monthsOf, opensWithoutText } from '../public/core/refine-contract.js';
import { contractNote, contractSheet } from '../public/screens/refine/contract.js';
import { estimatePage } from '../public/screens/refine/estimate.js';
import { scopeText } from '../public/core/refine-proposal.js';

const range = { low: 100_000, expected: 200_000, high: 400_000 };
const offer = {
  name: 'Portaal', client: 'Bakker & Zoon', from: 'Bureau Noord', purpose: 'Bonnen raken niet meer kwijt.', core: ['Elke bon komt binnen'], includes: ['Overleg', 'Testen'], amountCents: { low: 300_000, high: 300_000 },
  once: [], monthly: [{ name: 'Beheer', cents: 12_550 }], sprints: { count: 3, weeks: 2 }, weeks: 18, startOn: '2027-01-18', endsOn: '2027-05-24',
  parts: [{ title: 'Facturen', outcome: 'Gaan  vanzelf\nde deur uit.', from: 1, to: 3, screens: [{ name: 'Overzicht', gives: ['Alle facturen staan bij elkaar.'] }, { name: 'Zoeken', gives: ['Alle facturen staan bij elkaar.'] }], work: ['Facturen: overzicht  met zoeken', 'Boekhouding: facturen doorzetten'] }],
  unseen: ['Koppeling met de boekhouding'], mostUnseen: true, open: ['Welk systeem gebruiken jullie?'], systems: ['het boekhoudpakket'], excludes: ['Hosting'], assumes: [{ ask: 'Wie keurt goed?', answer: 'De planner' }],
  postponed: [{ what: 'Klantportaal', why: 'Fase twee', instead: 'De bon gaat per mail', cents: 90_000 }, { what: 'Kaart', why: '' }],
};
const terms = { amountCents: 300_000, weeks: 18, startOn: '2027-01-18', endsOn: '2027-05-24', work: 'abc' };
const place = { name: 'Contracts', address: 'https://contracts.example.test/new?client={client}&amount={amount}&months={months}&weeks={weeks}&start={start}&end={end}&from={link}#scope={scope}' };
const model = ({ contract = {}, more = {}, estimate = {}, admin = false } = {}) => ({
  refinement: { id: 'rf-1', name: 'Portaal', language: 'nl', epics: [], stories: [], questions: [] }, open: new Set(), admin, side: 'agency', page: 'https://unfold.example.test/#refine/rf-1/estimate',
  amount: {
    ready: true, mayEdit: true, payback: null, proof: null, rateCents: 10_000, choices: { given: {}, dropped: [], budgetCents: null, yearlyWorthCents: null, startOn: '2027-01-18' }, offer: { ...offer, ...more }, contract: { place, terms, made: null, ...contract },
    estimate: { stories: [], hours: range, amountCents: range, surcharges: [], narrows: { questions: [], confirm: null }, safe: { amountCents: 300_000, hours: 30, parts: { expected: 200_000, open: 0, unconfirmed: 60_000, rest: 40_000 }, past: null }, done: { often: 1, of: 1, seldom: [] }, timeline: null, readiness: { say: 'agree', openShare: 0, unprovenShare: 0, findOut: [] }, budget: null, risks: [], epics: [], core: null, open: [], excludes: [], attention: [], ...estimate },
  },
});

test('the text for a contract says what is delivered, what is not and what is needed, with nothing the contract itself names', () => {
  const text = scopeText(offer, 'nl');
  assert.match(text, /^Hieronder staat alles wat voor het vaste bedrag wordt gemaakt, inclusief overleg en testen\. Wat er niet staat, hoort er niet bij\.\n\n\*\*Wat wordt opgeleverd\*\*\n\n- \*\*Facturen\.\*\* Gaan vanzelf de deur uit\.\n {2}- Facturen: overzicht met zoeken\n {2}- Boekhouding: facturen doorzetten\n\n/);
  for (const line of ['- Beheer: € 125,50 per maand', '- Hosting', '- Klantportaal. In plaats daarvan: De bon gaat per mail', '- Kaart', 'Het bedrag gaat uit van deze antwoorden:', '- Wie keurt goed?', '  - De planner', '**Wat de klant daarvoor levert**', '- Toegang tot het boekhoudpakket, en iemand die vragen daarover kan beantwoorden.', '- Welk systeem gebruiken jullie?', 'Komt een antwoord of toegang later, dan kan het werk langer duren.']) assert.ok(text.replaceAll('\u00a0', ' ').split('\n').includes(line), line);
  assert.doesNotMatch(text, /3\.000|2027|18 weken|Bakker|Bonnen raken|Fase twee|900/);
  assert.doesNotMatch(text, /staan bij elkaar/, 'what the client gains is no promise in a contract');
  assert.doesNotMatch(text, /datum/, 'the contract may name no day');
  assert.match(scopeText({ ...offer, includes: [] }, 'en'), /^Below is everything that is made for the fixed amount\. What is not listed is not part of it\./);
});

test('a contract text says which part in the work the people have whom it calls by name', () => {
  assert.doesNotMatch(scopeText(offer, 'nl'), /staan voor een rol/);
  assert.match(scopeText({ ...offer, named: [{ who: 'Anna Berg', part: 'planner' }, { who: 'Bo', part: 'kantoor *en* kas' }] }, 'nl'), /hoort er niet bij\.\n\nNamen in deze tekst staan voor een rol: Anna Berg \(planner\), Bo \(kantoor \\\*en\\\* kas\)\.\n\n\*\*Wat wordt opgeleverd/);
});

test('what stands in a contract text stays text, and a part without anything in it is left out', () => {
  const bare = scopeText({ ...offer, parts: [{ title: 'Lijst *nieuw*', outcome: 'Kies <soort> of `code`', screens: [], work: [] }], unseen: [], monthly: [], excludes: [], postponed: [], assumes: [], open: [], systems: [] }, 'nl');
  assert.match(bare, /- \*\*Lijst \\\*nieuw\\\*\.\*\* Kies \\<soort> of \\`code\\`\n$/);
  assert.equal((bare.match(/^\*\*/gm) ?? []).length, 1);
});

test('a contract counts whole months, rounded up, from the dates or else from the weeks', () => {
  const months = (startOn, endsOn, weeks = 1) => monthsOf({ startOn, endsOn, weeks });
  assert.deepEqual([months('2027-01-18', '2027-05-24'), months('2027-01-18', '2027-05-18'), months('2027-01-31', '2027-02-28'), months('2026-12-07', '2027-01-08'), months('2027-01-18', '2027-01-25')], [5, 4, 1, 2, 1]);
  assert.deepEqual([months(null, null, 18), months(null, null, 4), months(null, null, null)], [5, 1, null]);
});

test('the address holds everything the contract system asks for, each safely encoded', () => {
  const { refinement, amount, page } = model(), link = new URL(contractAddress(place.address, contractValues(refinement, amount, page)));
  assert.equal(link.origin, 'https://contracts.example.test');
  assert.deepEqual(Object.fromEntries(link.searchParams), { client: 'Bakker & Zoon', amount: '3000.00', months: '5', weeks: '18', start: '2027-01-18', end: '2027-05-24', from: page });
  assert.equal(new URLSearchParams(link.hash.slice(1)).get('scope'), scopeText(offer, 'nl'));
  assert.equal(link.search.includes('Facturen'), false);
  assert.equal(contractAddress('https://a.test/{client}', { client: 'half \ud800' }), 'https://a.test/half%20%EF%BF%BD');
});

test('the contract page shows what goes along and opens the contract system filled in', () => {
  const page = contractSheet(model({ more: { open: [] } }));
  assert.match(page, /Unfold sends nothing to the client/);
  assert.match(page, /<a class="button primary" href="https:\/\/contracts\.example\.test\/new\?client=Bakker%20%26%20Zoon&amp;amount=3000\.00[^"]*#scope=[^"]+" target="_blank" rel="noopener noreferrer" data-action="contract-opened"/);
  assert.match(page, /Open it in Contracts/);
  assert.match(page, /18 weeks, 5 months in the contract/);
  assert.match(page, /<strong>Facturen\.<\/strong>/);
  assert.match(page, /data-action="contract-copy"/);
  assert.doesNotMatch(page, /Look at this first/);
});

test('a contract system that does not take the text says so, and Unfold copies it along', () => {
  const bare = { name: 'Contracts <x>', address: 'https://contracts.example.test/clients?search={client}' }, page = contractSheet(model({ contract: { place: bare } }));
  assert.equal(opensWithoutText(bare), true);
  assert.match(page, /The text for the contract[^]*Contracts &lt;x&gt; opens without this text\. Unfold copies it when you open Contracts &lt;x&gt;/);
  assert.equal(opensWithoutText(place), false);
  assert.match(contractSheet(model()), /The text that goes along/);
  assert.doesNotMatch(contractSheet(model()) + contractSheet(model({ contract: { place: null } })), /opens without this text/);
});

test('what still has to be settled is named before the contract is made', () => {
  const uncertain = contractSheet(model({ more: { client: '', startOn: null, endsOn: null }, contract: { terms: { ...terms, startOn: null, endsOn: null } }, estimate: { readiness: { say: 'settle_first', openShare: 0.1, unprovenShare: 0, findOut: [] } } }));
  assert.match(uncertain, /Look at this first/);
  assert.match(uncertain, /Settle a few things before you agree/);
  assert.match(uncertain, /1 question for the client has no answer yet/);
  assert.match(uncertain, /href="#refine\/rf-1\/material"/);
  assert.match(uncertain, /no start yet/);
});

test('a contract is the last moment to look at the deadline and the budget the client named', () => {
  const wants = more => ({ says: '', firm: true, date: '', fromCents: null, toCents: null, evidence: [], ...more });
  const named = model(); named.refinement.heard = [wants({ about: 'deadline', date: '2027-05-01' }), wants({ about: 'budget', fromCents: 200_000, toCents: 250_000 })];
  assert.match(contractSheet(named), /Look at this first[^]*The client wants it done before [^<]*2027, and nobody compared that with the time yet<[^]*data-action="estimate-take"[^>]*data-field="deadlineOn"[^>]*data-value="2027-05-01"[^]*The client has [^<]*2.000 to [^<]*2.500 in mind, and nobody compared that with the amount yet<[^]*data-field="budgetCents"/);
  Object.assign(named.amount.choices, { deadlineOn: '2027-05-01', budgetCents: 250_000 });
  assert.doesNotMatch(contractSheet(named), /nobody compared/);
});

test('a range becomes one amount first, because a contract names one amount', () => {
  const page = contractSheet(model({ contract: { terms: null }, more: { amountCents: { low: 200_000, high: 300_000 } } }));
  assert.match(page, /A contract names one amount/);
  assert.match(page, /data-action="estimate-as" data-as="amount"/);
  assert.doesNotMatch(page, /contract-opened|contract-copy/);
});

test('without a contract system the text can be copied, and only an administrator can set one', () => {
  const unset = { contract: { place: null } }, page = contractSheet(model(unset)), own = contractSheet(model({ ...unset, admin: true }));
  assert.match(page, /An administrator can have Unfold open your contract system filled in/);
  assert.match(page, /data-action="contract-copy"/);
  assert.doesNotMatch(page, /contract-opened|data-form="contract-place"/);
  assert.match(own, /data-form="contract-place"/);
  assert.match(contractSheet(model({ admin: true })), /data-form="contract-place"[^]*value="Contracts"[^]*data-action="contract-place-remove"/);
  assert.doesNotMatch(contractSheet(model()), /data-form="contract-place"/);
});

test('beside the amount stands the contract that was opened, and what changed since', () => {
  const made = { ...terms, place: 'Contracts <x>', by: 'Sam', at: '2026-12-27T08:00:00Z', changed: [] };
  assert.equal(contractNote({ contract: { made: null } }), '');
  const calm = contractNote({ contract: { made } }), changed = contractNote({ contract: { made: { ...made, changed: ['amount', 'work'] } } });
  assert.match(calm, /A contract was opened in Contracts &lt;x&gt;/);
  assert.match(calm, /By Sam, [^]*3\.000[^]*done by [^<]*2027/);
  assert.doesNotMatch(calm, /changed since/);
  assert.match(changed, /The amount and the work changed since/);
  assert.match(changed, /data-action="contract-forget"/);
});

test('the estimate offers the contract as soon as there is an amount, and says it when one was opened', () => {
  assert.match(estimatePage(model()), /data-action="contract-show"[^>]*>[^]*?Make the contract/);
  assert.doesNotMatch(estimatePage(model({ more: { amountCents: null }, contract: { terms: null } })), /contract-show/);
  const made = { ...terms, place: 'Contracts', by: 'Sam', at: '2026-12-27T08:00:00Z', changed: [] };
  assert.match(estimatePage(model({ contract: { made } })), /A contract was opened in Contracts/);
  const viewed = model();
  assert.doesNotMatch(estimatePage({ ...viewed, amount: { ready: true, mayEdit: false, payback: null, offer } }), /contract-/);
});
