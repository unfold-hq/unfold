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
