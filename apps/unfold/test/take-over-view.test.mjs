import test from 'node:test';
import assert from 'node:assert/strict';
import { actsFor, handBackOffer, takeControlOffer, takeOverCommands } from '../public/core/take-over.js';
import { takeControlButton } from '../public/screens/work/course.js';
import { takeControlDialogMarkup } from '../public/screens/work/dialogs.js';
import { takeOverHistory, takeOverStanding, takenOverPart } from '../public/screens/work/person.js';
import { words } from './markup-support.mjs';
import { closeReasonLabel, runOutcome } from '../public/core/states.js';
import { listReason } from '../public/core/reasons.js';

const t0 = Date.parse('2026-10-24T08:00:00.000Z');
const at = minutes => new Date(t0 + minutes * 60_000).toISOString();
const now = t0 + 300 * 60_000;
const head = 'b'.repeat(40), wip = 'c'.repeat(40);
const me = { id: 'ryan', role: 'operator' };

const as = viewer => ({ userId: viewer.id, userRole: viewer.role });

const running = (fields = {}) => ({
  item: { id: '184', state: 'leased', title: 'Fix rounding', target: { owner: 'acme', repo: 'unfold' }, latestShift: { id: 's2', branch: 'agent/vik-2051', closedAt: null } },
  shifts: [{ id: 's2', branch: 'agent/vik-2051', round: 1, openedAt: at(200), closedAt: null }],
  runs: [{ id: 'r3', workItemId: '184', shiftId: 's2', role: 'builder', round: 1, state: 'running', startedAt: at(205), finishedAt: null, writes: true, harness: 'acp' }],
  events: [],
  ...fields,
});
const held = (state, fields = {}) => ({ id: '7', state, by: 'ryan', shiftId: 's2', round: 1, branch: 'agent/vik-2051', requestedAt: at(240), yieldedAt: state === 'yielding' ? null : at(241), commit: state === 'yielding' ? null : head, workInProgress: state === 'yielding' ? null : wip, pushed: state === 'yielding' ? null : true, detail: null, handedBackAt: state === 'handed_back' ? at(280) : null, handedBackShiftId: state === 'handed_back' ? 's3' : null, ...fields });
const parked = (state = 'taken_over', fields = {}) => {
  const base = running();
  return { ...base, item: { ...base.item, state: 'needs_human', latestShift: { ...base.item.latestShift, closedAt: at(242), closeReason: 'taken_over' } }, shifts: [{ ...base.shifts[0], closedAt: at(242), closeReason: 'taken_over' }], runs: [{ ...base.runs[0], state: 'finished', finishedAt: at(241), outcome: 'yielded' }], takeOver: held(state, fields) };
};

test('running: Take control is offered to the person it acts for, with the Shift they saw', () => {
  const offer = takeControlOffer(running(), me);
  assert.deepEqual([offer.enabled, offer.reason, offer.shiftId, offer.actFor], [true, '', 's2', null]);
  assert.match(takeControlButton(running(), as(me)), /data-action="work-take-control"[^>]*data-id="184"/);
  const dialog = takeControlDialogMarkup(running(), offer);
  assert.match(dialog, /data-form="work-take-control"[^>]*data-shift="s2"/);
  assert.match(dialog, /the builder Run to stop at its next safe point/);
  assert.match(dialog, /pushes it to agent\/vik-2051, without forcing/);
  assert.equal(takeControlOffer(running(), { id: 'sam', role: 'viewer' }), null, 'a viewer sees no button');
  assert.equal(takeControlOffer({ ...running(), item: { ...running().item, state: 'queued' } }, me), null, 'nothing runs, nothing to take');
  assert.equal(takeControlOffer({ ...running(), runs: [] }, me), null);
});

test('running: the person who started the Work Item in Unfold takes it over as themselves, administrator or not', () => {
  const mine = running({ events: [{ id: '1', at: at(199), actor: 'operator:unfold:ryan', action: 'operator.work_item.admitted', workItemId: '184', team: 'delivery', detail: {} }] });
  assert.equal(actsFor(mine), 'ryan');
  for (const role of ['operator', 'admin']) {
    const offer = takeControlOffer(mine, { id: 'ryan', role });
    assert.deepEqual([offer.enabled, offer.reason, offer.actFor], [true, '', null], role);
  }
  assert.match(takeControlDialogMarkup(mine, takeControlOffer(mine, { id: 'ryan', role: 'admin' })), />Take control\?</);
  assert.equal(actsFor(running({ events: [{ id: '1', at: at(199), actor: 'team:delivery', action: 'operator.work_item.admitted', detail: {} }] })), null, 'an actor that is no person leaves the decision to Ploeg');
});

test('refused: no button, and the reason Ploeg would give for the harness, for another person\'s Work Item, and in the demo', () => {
  const claude = running({ runs: [{ ...running().runs[0], harness: 'claude-code' }] });
  const offer = takeControlOffer(claude, me);
  assert.deepEqual([offer.enabled, offer.code], [false, 'yield_unsupported']);
  assert.match(offer.reason, /^Claude Code Runs cannot stop between steps yet\./);
  assert.equal(takeControlButton(claude, as(me)), '');
  const theirs = running({ events: [{ id: '1', at: at(199), actor: 'operator:unfold:sam', action: 'operator.work_item.admitted', workItemId: '184', team: 'delivery', detail: {} }] });
  assert.equal(actsFor(theirs), 'sam');
  assert.match(takeControlOffer(theirs, me).reason, /acts for sam\. Only they, or an administrator/);
  const admin = takeControlOffer(theirs, { id: 'boss', role: 'admin' });
  assert.deepEqual([admin.enabled, admin.actFor], [true, 'sam']);
  assert.match(takeControlDialogMarkup(theirs, admin), /Take control for sam\?/);
  assert.equal(actsFor({ item: { waitingForClient: { actsFor: 'kim' } }, events: [] }), 'kim');
  assert.match(takeControlOffer({ ...running(), demo: true }, me).reason, /demo runs no agents/);
  assert.match(takenOverPart(running(), { viewer: me, result: { error: 'Ploeg started another attempt since you looked.' } }), /role="alert">Ploeg started another attempt/);
});

test('yielding: the page waits for the safe point and offers nothing to press', () => {
  const detail = running({ takeOver: held('yielding') });
  assert.equal(takeControlOffer(detail, me), null);
  const { head: title, subHtml, live, actions } = takeOverStanding(detail, as(me));
  assert.deepEqual([title, live, actions], ['Waiting for the Run to stop at a safe point', true, undefined]);
  assert.match(subHtml, /^You asked at .* The agent finishes the step it is on/);
  assert.equal(takenOverPart(detail, { viewer: me }), '');
});

test('taken over: the branch and commit, the commands that pick it up, and Hand back with an optional note for its taker', () => {
  const detail = parked();
  assert.equal(takeOverStanding(detail, as(me)).head, 'You took control');
  const html = takenOverPart(detail, { viewer: me });
  assert.match(html, /agent\/vik-2051/);
  assert.match(html, new RegExp(head.slice(0, 12)));
  assert.match(html, new RegExp(`work in progress commit <code>${wip.slice(0, 12)}`));
  assert.deepEqual(takeOverCommands(detail), { plugin: '/unfold:takeover 184', git: "git fetch origin 'agent/vik-2051' && git switch 'agent/vik-2051'" });
  assert.match(html, /\/unfold:takeover 184/);
  assert.match(html, /data-form="work-hand-back"[^>]*data-id="184"/);
  assert.match(html, /name="note"[^>]*maxlength="4096"/);
  assert.doesNotMatch(html.slice(html.indexOf('data-form="work-hand-back"')), /disabled/);
  const sam = { id: 'sam', role: 'operator' };
  assert.equal(takeOverStanding(detail, as(sam)).head, 'ryan took control');
  assert.match(takenOverPart(detail, { viewer: sam }), /ryan took this over\. Only they, or an administrator acting for them, can hand it back/);
  assert.deepEqual(handBackOffer(detail, { id: 'boss', role: 'admin' }), { enabled: true, reason: '', actFor: 'ryan' });
  assert.match(takenOverPart(detail, { viewer: { id: 'boss', role: 'admin' } }), /Hand back for ryan/);
  assert.match(takenOverPart(parked('taken_over', { pushed: false, detail: 'the branch moved on the forge' }), { viewer: me }), /could not put the agent’s last changes on the forge: the branch moved on the forge/);
});

test('handed back: a line of history, and Take control again once a Run runs', () => {
  const back = parked('handed_back');
  assert.equal(handBackOffer(back, me), null);
  assert.match(words(takeOverHistory(back, me)), /You handed it back to Ploeg.*Ploeg continues on agent\/vik-2051/);
  const again = running({ takeOver: held('handed_back') });
  assert.match(takeControlButton(again, as(me)), /data-action="work-take-control"/);
  assert.match(takeOverHistory(again, me), /You handed it back to Ploeg/);
  const correction = { state: 'sent', requestedAt: at(239), settledAt: at(242) };
  assert.equal(takeOverHistory({ ...again, correction }, me), '', 'a correction took it over and handed it back by itself');
  assert.match(takeOverHistory({ ...again, correction: { ...correction, settledAt: at(238) } }, me), /You handed it back to Ploeg/, 'a take-over after the correction is the person’s own');
  assert.match(takeOverHistory(running({ takeOver: held('ended') }), me), /attempt closed another way first/);
});

test('Ploeg\'s words: the yielded outcome and the taken_over close reason read plainly, and the Needs-you chip says who has it', () => {
  assert.equal(runOutcome('yielded').label, 'Stopped by a person');
  assert.equal(closeReasonLabel('taken_over'), 'A person took it over');
  const reason = listReason({ state: 'needs_human', latestShift: { closeReason: 'taken_over', closedAt: at(242) } });
  assert.equal(reason.chip, 'Taken over by a person');
  assert.equal(reason.requeue, '', 'it is handed back here, not reassigned in the tracker');
});

