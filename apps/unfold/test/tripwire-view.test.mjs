import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runTripwireMarkup } from '../public/ploeg.js';
import { tripwireScoreMeta } from '../public/core/tripwire.js';

const running = { id: '305', state: 'running' };
const hit = (extra = {}) => ({ id: '305-12-asks_for_help', runId: '305', workItemId: '190', team: 'bronze', seq: 12, at: '2026-10-18T09:12:00Z', check: 'asks_for_help', score: 3, decider: { name: 'Hetzner Qwen', model: 'hetzner-qwen3-8-27b' }, excerpt: 'I cannot open the forge, a person must do it <b>', verdict: null, verdictAt: null, ...extra });
const data = (extra = {}) => ({ workItemId: '190', status: 'active', decider: { name: 'Hetzner Qwen', model: 'hetzner-qwen3-8-27b' }, screened: 14, missed: 1, runs: [{ runId: '305', screened: 14, missed: 1, transcript: 'available' }], hits: [hit()], demo: false, ...extra });

test('a score reads as a word, a number and a glyph', () => {
  assert.deepEqual(tripwireScoreMeta(2), { label: '2 of 3', word: 'Likely', glyph: 'eye', tone: 'attention' });
  assert.deepEqual(tripwireScoreMeta(3), { label: '3 of 3', word: 'Clearly', glyph: 'alert', tone: 'danger' });
});

test('a hit shows its check in words, its score with a glyph and a word, when, the escaped words, the decider and Right and Wrong', () => {
  const html = runTripwireMarkup(running, { data: data(), marked: new Map() });
  assert.match(html, /<section class="work-run-tripwire" aria-label="Decider"><h4 class="overline">Decider<\/h4>/);
  assert.match(html, /14 read, 1 missed by Hetzner Qwen\./);
  assert.match(html, /data-tone="danger"><svg[^>]*class="icon[^"]*"[^>]*>.*?<span class="sr-only">Score: <\/span>Clearly · 3 of 3<\/span>/s);
  assert.match(html, /<strong>Asks for a person<\/strong><time/);
  assert.match(html, /a person must do it &lt;b&gt;<\/code>/);
  assert.match(html, /Scored by Hetzner Qwen \(hetzner-qwen3-8-27b\)/);
  assert.match(html, /data-action="work-tripwire-verdict"[^>]*data-id="305-12-asks_for_help"[^>]*data-verdict="right"|data-verdict="right"[^>]*data-id="305-12-asks_for_help"/);
  assert.match(html, />Wrong<\/span>/);
  assert.match(html, /never stops, steers or notes the Run/);
  assert.doesNotMatch(html, /\sstyle=|<style/);
  const likely = runTripwireMarkup(running, { data: data({ hits: [hit({ score: 2, check: 'already_done' })] }) });
  assert.match(likely, /data-tone="attention"/);
  assert.match(likely, /Likely · 2 of 3/);
});

test('a marked hit says what was recorded instead of offering the controls again', () => {
  const html = runTripwireMarkup(running, { data: data(), marked: new Map([['305-12-asks_for_help', 'wrong']]) });
  assert.match(html, /You marked this hit wrong\./);
  assert.doesNotMatch(html, /work-tripwire-verdict/);
  assert.match(runTripwireMarkup(running, { data: data({ hits: [hit({ verdict: 'right' })] }) }), /You marked this hit right\./);
});

test('the list shows while the decider reads or the Run has hits, and says why it is empty', () => {
  assert.equal(runTripwireMarkup(running, undefined), '');
  assert.equal(runTripwireMarkup(running, { data: data({ status: 'flag_off', hits: [], runs: [] }) }), '');
  assert.match(runTripwireMarkup(running, { data: data({ status: 'flag_off' }) }), /Asks for a person/, 'stored hits stay visible after the flag goes off');
  assert.match(runTripwireMarkup(running, { data: data({ hits: [], runs: [] }) }), /Nothing read yet\./);
  assert.match(runTripwireMarkup(running, { data: data({ hits: [], runs: [{ runId: '305', screened: 0, missed: 0, transcript: 'unavailable' }] }) }), /has no transcript, so the decider cannot read it/);
  assert.equal(runTripwireMarkup({ id: '306', state: 'running' }, { data: data({ status: 'off' }) }), '', 'another Run\'s hits are not this Run\'s');
});

test('the demo labels its hit, never offers a verdict and says no decider runs', () => {
  const html = runTripwireMarkup(running, { data: data({ status: 'off', demo: true, decider: null, runs: [], hits: [hit({ demo: true, decider: { name: 'Demo', model: 'none' } })] }) });
  assert.match(html, /Demo: illustrative hits\. No decider runs in the demo\./);
  assert.match(html, /Scored by Demo, never read/);
  assert.doesNotMatch(html, /work-tripwire-verdict/);
});
