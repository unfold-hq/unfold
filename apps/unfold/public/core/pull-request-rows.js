const waitingOnBranch = ['awaiting_review', 'needs_human'];
const time = value => { const at = typeof value === 'number' ? value : Date.parse(value ?? ''); return Number.isFinite(at) ? at : null; };
const endedAt = entry => time(entry.latestShift?.closedAt) ?? time(entry.updatedAt) ?? 0;
const newestFirst = (a, b) => endedAt(b) - endedAt(a) || String(b.id).localeCompare(String(a.id), undefined, { numeric: true });

function branchKey(entry) {
  const branch = entry?.latestShift?.branch;
  if (!branch || !entry.target?.repo || !waitingOnBranch.includes(entry.state)) return null;
  return [entry.team, entry.target.forge ?? '', entry.target.owner ?? '', entry.target.repo, branch].join('\n');
}

function together(rows) {
  const [newest, ...others] = rows.slice().sort(newestFirst);
  const known = field => rows.find(row => row[field])?.[field];
  const facts = Object.fromEntries(['pullRequest', 'pullRequestState', 'pullRequestUrl', 'ci'].flatMap(field => newest[field] || !known(field) ? [] : [[field, known(field)]]));
  return { ...newest, ...facts, samePullRequest: others.map(({ id, title, state }) => ({ id, title, state })) };
}

/**
 * Lists every pull request once. Ploeg makes a Work Item of its own for a repair, a rebase or a rework, and each of them
 * keeps waiting next to the task it started from, on the same branch. The row whose latest Shift ended last stands for
 * all of them, takes the pull request facts only another row holds, and names the others in `samePullRequest`. A row
 * that asks a question keeps its own place, because its answer cannot be given on another one.
 * @template {{ id: string }} Row
 * @param {Row[]} rows Waiting Work Items, as in a `GET /api/ploeg/now` response.
 * @returns {Row[]}
 */
export function onePerPullRequest(rows) {
  const branches = Map.groupBy(rows.filter(entry => !entry.question && branchKey(entry)), branchKey);
  const folded = new Map([...branches.values()].filter(group => group.length > 1).map(together).map(row => [String(row.id), row]));
  const hidden = new Set([...folded.values()].flatMap(row => row.samePullRequest.map(other => String(other.id))));
  return hidden.size ? rows.filter(entry => !hidden.has(String(entry.id))).map(entry => folded.get(String(entry.id)) ?? entry) : rows;
}
