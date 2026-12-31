import assert from 'node:assert/strict';
import { test } from 'node:test';
import { overrideFrom, reachText, valueText } from '../public/views/labs.js';

test('the form of a flag becomes on or off for everyone, on for the ticked Teams, or following the settings', () => {
  const ticked = { 'team.bronze': 'on', 'team.silver': 'on', reason: 'Trial' };
  assert.deepEqual(overrideFrom({ choice: 'teams', ...ticked }), { variant: 'on', teams: ['bronze', 'silver'], reason: 'Trial' });
  assert.deepEqual(overrideFrom({ choice: 'on', ...ticked }), { variant: 'on', reason: 'Trial' }, 'Teams ticked earlier do not narrow a choice for everyone');
  assert.deepEqual(overrideFrom({ choice: 'off', reason: 'It broke' }), { variant: 'off', reason: 'It broke' });
  assert.deepEqual(overrideFrom({ choice: 'none', reason: '' }), { variant: null, reason: '' });
});

test('a choice reads as who gets it, and a value as On or Off', () => {
  assert.equal(reachText({ variant: 'on' }), 'On for everyone');
  assert.equal(reachText({ variant: 'off' }), 'Off for everyone');
  assert.equal(reachText({ variant: 'on', teams: ['bronze'] }), 'On for Team bronze');
  assert.equal(reachText({ variant: 'on', teams: ['bronze', 'silver'] }), 'On for Teams bronze, silver');
  assert.deepEqual([valueText(true), valueText(false)], ['On', 'Off']);
});
