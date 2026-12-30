import { setTimeout as delay } from 'node:timers/promises';
import { localRoles, standInCommit, type LocalPloeg, type LocalRole } from './local-ploeg.ts';

type Claim = { runToken: string; controlToken: string; branch: string; workItem: { id: string; title: string } };

const workerId = 'stand-in-agent';
const proxied = { forgeTokenIsolation: 'proxy', llmKeyIsolation: 'proxy' };

const reports: Record<LocalRole, (claim: Claim, pullRequest: string) => object> = {
  implementer: ({ branch }, pullRequest) => ({
    outcome: 'pr_opened', links: [pullRequest], summary: 'This stand-in changed no code. A real agent would describe its change here.',
    delivery: { forge: 'forgejo', repository: 'example/order-service', branch, observed: 'opened', number: 1, url: pullRequest, base: 'main', head: standInCommit },
  }),
  reviewer: () => ({ outcome: 'no_change_needed', verdict: 'approve', summary: 'This stand-in read no code. A real reviewer would write its findings here.' }),
};

/**
 * Plays the agents of a Team over Ploeg's own worker protocol until `signal` ends: claims each Run, takes its model key,
 * waits `runMs` and reports. It calls no model and changes no code. Calls `claimed` when a Run starts.
 */
export async function playAgents(ploeg: LocalPloeg, { runMs, signal, claimed = () => undefined }: { runMs: number; signal: AbortSignal; claimed?: (role: LocalRole, workItemId: string) => void }): Promise<void> {
  const call = (path: string, token: string, payload: object = {}) => fetch(`${ploeg.url}/api/v1/${path}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'x-ploeg-worker-id': workerId, 'content-type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(10_000) });
  const play = async (role: LocalRole) => {
    const answer = await call('claim', ploeg.workerTokens[role], { team: 'delivery', role, harness: 'openhands', ...proxied });
    if (answer.status === 204) return;
    if (!answer.ok) throw new Error(`The stand-in agent could not claim a Run: HTTP ${answer.status} ${await answer.text()}`);
    const claim = await answer.json() as Claim;
    claimed(role, String(claim.workItem.id));
    const run = (path: string, payload?: object) => call(`runs/${claim.runToken}/${path}`, claim.controlToken, payload);
    const key = await run('llm/credential');
    if (!key.ok) throw new Error(`The stand-in agent got no model key: HTTP ${key.status} ${await key.text()}`);
    await delay(runMs, undefined, { signal });
    await run('llm/block');
    await run('outcome', reports[role](claim, ploeg.pullRequest));
  };
  while (!signal.aborted) {
    try { for (const role of localRoles) await play(role); await delay(200, undefined, { signal }); }
    catch (error) { if (!signal.aborted) throw error; }
  }
}
