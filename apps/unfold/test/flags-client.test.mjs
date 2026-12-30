import assert from 'node:assert/strict';
import { test } from 'node:test';
import { state } from '../public/core/state.js';
import { enabled, flag, flagValues, useFlagValues } from '../public/core/flags.js';

test('the browser reads flag values from the bootstrap, falls back when the server sent none, and takes new values after a Labs change', () => {
  state.bootstrap = { user: { id: 'u1', role: 'operator' }, flags: { 'trial.new-screen': false } };
  assert.equal(enabled('trial.new-screen'), false);
  assert.equal(flag('work.unknown', 'fallback'), 'fallback');
  useFlagValues({ 'trial.new-screen': true });
  assert.equal(enabled('trial.new-screen'), true);
  assert.deepEqual(flagValues(), { 'trial.new-screen': true });
  state.bootstrap = null;
  assert.equal(enabled('trial.new-screen'), false, 'signed out, every flag is off');
});

