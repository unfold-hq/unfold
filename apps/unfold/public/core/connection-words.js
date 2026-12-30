/**
 * What a connection that stopped working means to a person: a title that names the tool, and what agents cannot do
 * until someone connects it again. With `accounts`, only those accounts lost access and the rest of the tool works.
 * @param {{ name: string, role: 'code'|'tasks', accounts: string[] }} broken
 * @returns {{ title: string, consequence: string }}
 */
export function brokenConnectionWords({ name, role, accounts }) {
  const whose = accounts.length ? ` for ${accounts.join(' and ')}` : '';
  return role === 'code'
    ? { title: `Unfold can no longer reach ${name}${whose}`, consequence: 'Agents cannot start work there or offer changes for review until it is connected again.' }
    : { title: `Unfold can no longer read ${name}${whose}`, consequence: 'Agents do not pick up new tasks from there until it is connected again.' };
}

const notStarted = new Set(['ingested', 'queued']);

/**
 * What a broken connection means to one Work Item that needs it, by the state of that Work Item.
 * @param {{ name: string, role: 'code'|'tasks' }} broken
 * @param {string} state
 * @returns {string}
 */
export function heldWorkWords({ name, role }, state) {
  if (role === 'tasks') return `An answer or a change in ${name} does not reach this Work Item until ${name} is connected again.`;
  if (notStarted.has(state)) return `Its agents cannot reach the repository, so this work starts once ${name} is connected again.`;
  if (state === 'leased') return `Its agents cannot push their work or open a pull request, so this work waits. It goes on by itself once ${name} is connected again.`;
  if (state === 'awaiting_review') return `Ploeg does not see a review or a merge there until ${name} is connected again.`;
  return `Agents cannot go on with this work until ${name} is connected again.`;
}

/**
 * The forge a Work Item without an agent at work waits for, or '' when none holds it up.
 * @param {{ brokenConnection?: { name: string, role: 'code'|'tasks' }, item: { state: string }, runs?: { state: string }[] }} detail
 * @returns {string}
 */
export function waitsForForge({ brokenConnection, item, runs }) {
  const idle = ['ingested', 'queued', 'leased'].includes(item.state) && !(runs ?? []).some(run => run.state === 'running');
  return idle && brokenConnection?.role === 'code' ? brokenConnection.name : '';
}
