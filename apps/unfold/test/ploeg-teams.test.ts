import test from 'node:test';
import assert from 'node:assert/strict';
import { readerPrincipal, withReaderTeams } from '../src/cost-export-readers.ts';
import { ExecutionAuthority } from '../src/execution-authority.ts';
import { PloegClient, validatePloeg } from '../src/ploeg.ts';
import { teamsGiven } from '../src/ploeg-teams.ts';
import type { AppConfig, User } from '../src/types.ts';
import { configuration } from './api-support.ts';

const ploeg = (settings: object) => validatePloeg({ url: 'https://ploeg.example.test', tokenEnv: 'PLOEG_OPERATOR_TOKEN', ...settings }, 'live');
const configured = (settings: object): AppConfig => ({ ...configuration('/unused', 'live'), ploeg: ploeg(settings), execution: { team: 'delivery', heartbeatMs: 1000 } }) as AppConfig;
const person = (id: string, role: User['role'] = 'operator'): User => ({ id, name: id, role });

test('a Team everybody shares needs no list of people', () => {
  const client = new PloegClient(configured({ teams: ['delivery', 'research'], sharedTeams: ['delivery'] }));
  for (const newcomer of [person('first-day'), person('reads-along', 'viewer')]) {
    assert.equal(client.allows(newcomer, 'delivery'), true, newcomer.role);
    assert.equal(client.allows(newcomer, 'research'), false, newcomer.role);
  }
});

test('a person named in userTeams gets those Teams instead of the shared ones', () => {
  const settings = { sharedTeams: ['delivery'], userTeams: { researcher: ['research'], suspended: [] } };
  const client = new PloegClient(configured(settings));
  assert.deepEqual(['delivery', 'research'].map(team => client.allows(person('researcher'), team)), [false, true]);
  assert.equal(client.allows(person('suspended'), 'delivery'), false);
  assert.deepEqual(teamsGiven(ploeg(settings), person('anybody-else')), ['delivery']);
  assert.deepEqual(teamsGiven(ploeg({}), person('anybody-else')), [], 'nothing is shared unless the installation says so');
});

test('sharing a Team lets operators run work and viewers only read', () => {
  const authority = new ExecutionAuthority({} as never, configured({ sharedTeams: ['delivery'] }));
  assert.doesNotThrow(() => authority.authorize(person('first-day')));
  assert.throws(() => authority.authorize(person('reads-along', 'viewer')), /may not run work/);
  assert.throws(() => new ExecutionAuthority({} as never, configured({})).authorize(person('first-day')), /may not run work/);
});

test('a cost export reader never gets a shared Team', () => {
  const reader = { id: 'billing', serviceAccount: 'billing/export', audience: 'unfold-cost-export', tenant: 'default', teams: ['research'] };
  const client = new PloegClient(withReaderTeams({ ...configured({ sharedTeams: ['delivery'] }), costExportReaders: [reader] }));
  assert.deepEqual(['delivery', 'research'].map(team => client.allows(readerPrincipal(reader), team)), [false, true]);
});

test('a shared Team outside the Teams Unfold may use is a mistake in the configuration', () => {
  assert.deepEqual(ploeg({ teams: ['delivery'], sharedTeams: ['delivery', 'delivery'] })?.sharedTeams, ['delivery']);
  assert.throws(() => ploeg({ teams: ['delivery'], sharedTeams: ['research'] }), /sharedTeams names research, which is outside ploeg\.teams/);
  assert.throws(() => ploeg({ sharedTeams: 'delivery' }), /at most 50 team names/);
});
