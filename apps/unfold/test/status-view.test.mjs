import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alertsMarkup, answer, proofMarkup, residencyMarkup, ticketAnswer, ticketTeams } from '../public/views/status.js';
import { contractBanner, contractFrom, signalFrom } from '../public/core/status-signal.js';

const check = (id, state, summary = `${id} ${state}`) => ({ id, title: id, state, summary, checkedAt: '2026-10-05T06:29:14Z' });
const report = ([ploeg, gateway], extra = {}) => ({ overall: 'operational', notes: [], checks: [check('ploeg', ploeg), check('gateway', gateway)], ...extra });

test('whether agents can work follows Ploeg and the model gateway, and the reason is what the check says', () => {
  assert.deepEqual(answer(report(['ok', 'ok'])), { tone: 'success', verdict: 'Yes.', reason: 'Nothing is in the way.' });
  assert.deepEqual(answer(report(['ok', 'down'])), { tone: 'danger', verdict: 'Not right now.', reason: 'gateway down' });
  assert.deepEqual(answer(report(['degraded', 'ok'])), { tone: 'attention', verdict: 'Yes, but not reliably.', reason: 'ploeg degraded' });
  assert.equal(answer(report(['not_used', 'ok'])).verdict, 'Yes.');
  assert.equal(answer(report(['not_used', 'not_used'])).verdict, 'This is a demo.');
});

test('notes change the answer only while open, and an outage note says no even when every check passes', () => {
  assert.equal(answer(report(['ok', 'ok'], { notes: [{ severity: 'outage' }] })).verdict, 'Not right now.');
  assert.equal(answer(report(['ok', 'ok'], { notes: [{ severity: 'degraded' }] })).verdict, 'Yes, but expect problems.');
  assert.equal(answer(report(['ok', 'ok'], { notes: [{ severity: 'outage', resolvedAt: '2026-10-05T07:00:00Z' }] })).verdict, 'Yes.');
});

test('the navigation signal shows only while new work is affected', () => {
  assert.equal(signalFrom({ overall: 'down' }), 'down');
  assert.equal(signalFrom({ overall: 'degraded' }), 'degraded');
  assert.equal(signalFrom({ overall: 'operational' }), null);
  assert.equal(signalFrom(null), null);
});

test('a Ploeg whose version does not match puts a banner on every page that names both versions and says managed actions are paused', () => {
  const message = 'Unfold 0.4.0 requires Ploeg contract operator-api v1, but this Ploeg (0.3.0) serves operator-api v2. Run the Ploeg this Unfold release carries or the minor before it, or upgrade Unfold.';
  const contract = contractFrom({ overall: 'down', ploegContract: { state: 'incompatible', unfold: '0.4.0', ploeg: '0.3.0', missing: [{ contract: 'operator-api', version: 1 }], message } });
  assert.deepEqual(contract, { state: 'incompatible', message });
  const banner = contractBanner(contract);
  assert.match(banner, /class="callout" data-tone="danger"/);
  assert.match(banner, /Ploeg’s version doesn’t match this Unfold/);
  assert.match(banner, /Managed actions are paused: Unfold sends nothing to Ploeg until the versions match\. Unfold’s own pages keep working\./);
  assert.match(banner, /requires Ploeg contract operator-api v1, but this Ploeg \(0\.3\.0\) serves operator-api v2/);
  assert.match(banner, /href="#status"/);
  assert.match(contractBanner({ message: '<img src=x onerror=alert(1)>' }), /&lt;img/, 'the server sentence is escaped');
});

test('no banner while Ploeg is compatible, unchecked or not connected', () => {
  for (const report of [{ overall: 'operational', ploegContract: { state: 'compatible', ploeg: '0.3.0' } }, { overall: 'operational', ploegContract: { state: 'unchecked' } }, { overall: 'operational' }, null]) {
    assert.equal(contractFrom(report), null);
    assert.equal(contractBanner(contractFrom(report)), '');
  }
});

test('every page the shell draws carries the banner above its content while Ploeg does not match, and none once it does', async () => {
  globalThis.document ??= { title: '' };
  const saved = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, String(value)), removeItem: key => saved.delete(key) } });
  const { state } = await import('../public/core/state.js');
  const { shell } = await import('../public/shell.js');
  state.bootstrap = { mode: 'live', version: '0.4.0', user: { id: 'admin', name: 'admin', role: 'admin' } };
  state.ploegContract = { state: 'incompatible', message: 'Unfold 0.4.0 requires Ploeg contract operator-api v1, but this Ploeg (0.3.0) serves operator-api v2.' };
  const page = shell('<p>Own data</p>', { title: 'Sessions' });
  const banner = page.indexOf('class="app-contract-banner"');
  assert(banner > 0 && banner < page.indexOf('<main id="main"'), 'the banner sits outside the page content, on every page');
  const shown = page.slice(banner, page.indexOf('<main id="main"'));
  assert.match(shown, /^class="app-contract-banner" data-ploeg-contract="[^"]+" role="status" aria-live="polite" >/, 'shown, not hidden');
  assert.match(shown, /Ploeg’s version doesn’t match this Unfold/);
  state.ploegContract = null;
  const clear = shell('<p>Own data</p>', { title: 'Sessions' });
  assert.match(clear, /class="app-contract-banner" data-ploeg-contract="" role="status" aria-live="polite" hidden><\/div>/);
  state.bootstrap = null;
});

test('the Status page tells a person in plain words when Ploeg cannot check that their actions are theirs', () => {
  assert.equal(proofMarkup({}), '', 'nothing without person tokens configured');
  assert.equal(proofMarkup({ personProof: { state: 'proven', summary: 'Ploeg records what you do here as proven by your sign-in.' } }), '');
  const line = proofMarkup({ personProof: { state: 'degraded', summary: 'Your sign-in’s proof ran out, so Ploeg records your actions as named by Unfold, not proven. Sign out and sign in again to restore it.' } });
  assert.match(line, /data-tone="attention"/);
  assert.match(line, /Ploeg cannot check that your actions are yours/);
  assert.match(line, /Sign out and sign in again/);
});

const places = [
  { id: 'unfold', title: 'Unfold', where: 'The machine or cluster that runs this workbench', region: null, detail: 'Unfold’s configuration names no region and Unfold reads no node labels, so the region is unknown.' },
  { id: 'ploeg', title: 'Ploeg', where: 'The connected Ploeg API', region: null },
  { id: 'workspaces', title: 'Agent workspaces', where: 'Kubernetes pods', region: null },
];

test('Where your data goes names the models that answered the agents and the Runs another model answered', () => {
  const report = models => residencyMarkup({ residency: { state: 'named', summary: 'Two models answered.', places, models } });
  const used = { runs: 14, unnamed: 2, truncated: false, models: [{ name: 'local/qwen3', day: 3, week: 11, teams: ['delivery', 'docs'] }, { name: 'anthropic/claude-sonnet-4-5', day: 1, week: 1, teams: ['<b>'] }], others: [{ runId: '9', workItemId: '41', title: 'Fix <checkout>', role: 'builder', team: 'delivery', at: '2026-12-25T05:00:00Z', models: ['anthropic/claude-sonnet-4-5'], insteadOf: 'coding' }], othersHidden: 3 };
  const page = report(used);
  assert.match(page, /Models known/);
  assert.match(page, /local\/qwen3[\s\S]*?>11<[\s\S]*?>3<[\s\S]*?delivery, docs/);
  assert.match(page, /2 other Runs name no model/);
  assert.match(page, /anthropic\/claude-sonnet-4-5 answered, not coding/);
  assert.match(page, /href="#work\/41">Fix &lt;checkout&gt;</);
  assert.match(page, /3 older Runs not listed/);
  assert.doesNotMatch(page, /<b>/);
  const plain = report({ ...used, unnamed: 0, others: [], othersHidden: 0 });
  assert.doesNotMatch(plain, /name no model|Answered by another model|no budget in dollars/);
  const free = report({ ...used, models: used.models.map(model => ({ ...model, free: true })) });
  assert.match(free, /<code>local\/qwen3<\/code> and <code>anthropic\/claude-sonnet-4-5<\/code> cost nothing in the gateway, so no budget in dollars stops an agent there\./);
  assert.match(report({ ...used, models: [{ ...used.models[0], free: true }] }), /qwen3<\/code> costs nothing/);
});

test('Where your data goes says where each part runs, what is unknown, and that the demo calls no model', () => {
  const managed = residencyMarkup({ residency: { state: 'unknown', summary: 'The gateway’s own policy decides where requests go.', places } });
  assert.match(managed, /The gateway’s own policy decides where requests go\./);
  assert.match(managed, /data-tone="neutral"[^>]*>Unknown/);
  assert.match(managed, /reads no node labels, so the region is unknown/);
  assert.equal((managed.match(/<span class="subtle">Unknown</g) ?? []).length, 3);
  const demo = residencyMarkup({ residency: { state: 'not_used', summary: 'This is a demo. It makes no model calls, so no request leaves this machine and none is shown.', places } });
  assert.match(demo, /This is a demo\./);
  assert.match(demo, />Demo</);
  assert.equal(residencyMarkup({}), '');
});

test('the tickets answer has a row per Team that links the tickets held up', () => {
  const team = { team: 'builder <b>', state: 'down', reason: 'Tickets wait, but no worker has started.', next: 'An administrator checks the Team’s workers.', last: { event: 'waited', at: '2026-10-05T06:00:00Z' }, items: ['1', '2', '3', '4'].map(id => ({ id, title: id === '1' ? '' : `Ticket ${id}` })) };
  const html = ticketTeams({ state: 'down', teams: [team, { team: 'docs', state: 'ok', reason: 'Agents start on its tickets.', next: '', last: { event: 'started', at: '2026-10-05T06:00:00Z' }, items: [] }] });
  assert.match(html, /builder &lt;b&gt;/);
  assert.match(html, /The wait began <time/);
  assert.match(html, /<a href="#work\/1">Work Item #1<\/a>/);
  assert.match(html, /and 1 more/);
  assert.match(html, /The last one started <time/);
  assert.equal(ticketAnswer(report(['ok', 'ok'])), null);
  assert.equal(ticketAnswer({ ...report(['ok', 'ok']), tickets: { state: 'idle', teams: [] } }), null);
});

test('where agents work from tickets the page answers that question, and what stops every agent comes first', () => {
  const tickets = state => ({ state, teams: [{ team: 'web', state, reason: '', next: '', last: null, items: [] }] });
  const told = (state, checks = ['ok', 'ok'], extra = {}) => { const { tone, verdict } = ticketAnswer(report(checks, { tickets: tickets(state), ...extra })); return [tone, verdict]; };
  assert.deepEqual(told('ok'), ['success', 'Yes.']);
  assert.deepEqual(['degraded', 'down', 'budget', 'idle', 'unheard'].map(state => told(state)[1]), ['Not always.', 'No.', 'Not for every Team.', 'Probably.', 'Probably.']);
  assert.deepEqual(told('ok', ['ok', 'down']), ['danger', 'Not right now.'], 'agents that started before the gateway went down prove nothing now');
  assert.deepEqual(told('ok', ['ok', 'ok'], { notes: [{ severity: 'outage' }] }), ['danger', 'Not right now.']);
  assert.deepEqual(told('ok', ['ok', 'ok'], { notes: [{ severity: 'degraded' }] }), ['attention', 'Yes, but expect problems.']);
  assert.deepEqual(told('down', ['ok', 'ok'], { notes: [{ severity: 'degraded' }] }), ['danger', 'No.']);
  assert.equal(ticketAnswer(report(['down', 'ok'])), null, 'without Ploeg the page answers for the agents');
});

test('an administrator sees when nobody would be told that agents stop, and otherwise who is', () => {
  assert.equal(alertsMarkup(report(['ok', 'ok'])), '', 'a person who is no administrator gets no answer');
  const nobody = alertsMarkup({ alerts: { told: 0, you: false, possible: true } });
  assert.match(nobody, /Nobody is told when agents stop/);
  assert.match(nobody, /href="#settings\/notifications"/);
  assert.match(alertsMarkup({ alerts: { told: 0, you: false, possible: false } }), /offers no way to send a notice yet/);
  const another = alertsMarkup({ alerts: { told: 1, you: false, possible: true } });
  assert.match(another, /1 administrator is told/);
  assert.match(another, /Tell me too/);
  assert.match(alertsMarkup({ alerts: { told: 2, you: true, possible: true } }), /You are told/);
});
