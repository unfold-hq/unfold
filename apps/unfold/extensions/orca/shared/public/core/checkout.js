/** The VS Code extension that handles `checkoutLink` URIs: publisher `unfold-hq`, name `unfold`. */
export const extensionId = 'unfold-hq.unfold-workbench';

const amount = value => typeof value === 'number' && Number.isFinite(value);
const text = value => typeof value === 'string' ? value.trim() : '';
const newer = (a, b) => { try { const x = BigInt(a.id), y = BigInt(b.id); return x < y ? 1 : x > y ? -1 : 0; } catch { return 0; } };

/** One shell argument in single quotes, safe for any text: `it's` becomes `'it'\''s'`. */
export function shellQuote(text) { return `'${String(text).replace(/'/g, `'\\''`)}'`; }

/**
 * Whether `name` is a branch Unfold offers to check out: a valid git branch name made of letters, digits and
 * `. _ - /` only, so the copied command never needs quoting and never reads as an option.
 */
export function checkoutableBranch(name) {
  const value = text(name);
  if (!value || value.length > 255 || !/^[A-Za-z0-9._/-]+$/.test(value)) return false;
  if (value.startsWith('-') || value.startsWith('/') || value.endsWith('/') || value.endsWith('.') || value.endsWith('.lock')) return false;
  return !value.includes('..') && !value.includes('//') && !value.split('/').some(part => part.startsWith('.')) && value !== 'HEAD';
}

/**
 * The branch a Work Item's change is on: the latest Shift's, else the newest checkpoint's, else the newest pull
 * request's in its delivery facts (open ones first). `''` when Ploeg reported none Unfold can offer to check out.
 */
export function workItemBranch(detail, card) {
  const shifts = [...(detail?.shifts || [])].sort(newer);
  const checkpoints = [...(detail?.checkpoints || [])].sort(newer);
  const plays = [...(card?.plays || [])].filter(play => play && amount(play.number)).sort((a, b) => (a.state === 'open' ? 0 : 1) - (b.state === 'open' ? 0 : 1) || b.number - a.number);
  const candidates = [detail?.item?.latestShift?.branch, ...shifts.map(shift => shift.branch), ...checkpoints.map(entry => entry.branch), ...plays.map(play => play.branch)];
  return candidates.map(text).find(checkoutableBranch) || '';
}

/**
 * Whether no agent can have pushed Ploeg's own branch yet. Ploeg names it when an attempt opens, but only a writer pushes it:
 * without a pull request it is missing until a writer starts, and still when each writer changed nothing.
 */
function branchIsOnlyAName(branch, detail, card) {
  if (!branch.startsWith('agent/') || !Array.isArray(detail?.runs) || detail.truncated?.runs) return false;
  if (detail.item?.pullRequest || card?.plays?.length || (detail.checkpoints || []).some(entry => entry.prUrl)) return false;
  return detail.runs.every(run => !run.writes || run.state === 'pending' || run.outcome === 'no_change_needed');
}

/** What a person needs to check out a Work Item's branch: the branch and `owner/repo`, or null when either is missing, no agent pushed it or it is a demo. */
export function checkoutTarget(detail, card) {
  const target = detail?.item?.target;
  const branch = workItemBranch(detail, card);
  if (detail?.demo || card?.demo || !branch || !text(target?.owner) || !text(target?.repo) || branchIsOnlyAName(branch, detail, card)) return null;
  return { branch, owner: text(target.owner), repo: text(target.repo), baseBranch: text(target.baseBranch) };
}

/**
 * The shell command that puts a clone on the `branch` a person works on themselves. The branch starts from `base` while
 * nobody pushed it. Everything is fetched first, because an agent may have pushed it since the clone last looked.
 */
export function ownBranchCommand(branch, base) {
  const name = shellQuote(branch);
  return `git fetch origin && { git switch ${name} 2>/dev/null || git switch --no-track -c ${name} ${shellQuote(`origin/${base}`)}; }`;
}

/** The folder name of a worktree for `branch` beside a clone named `clone`: `shop` and `agent/vik-50` give `shop-agent-vik-50`. `''` when either is unusable. */
export function worktreeFolder(clone, branch) {
  const base = text(clone);
  if (!checkoutableBranch(branch) || !/^[A-Za-z0-9._-]+$/.test(base) || base.startsWith('-') || base.startsWith('.')) return '';
  return `${base}-${branch.replace(/\//g, '-')}`;
}

/**
 * The shell command that fetches `branch` from `remote`, adds a worktree for it beside the clone of `repo`, enters it and
 * fast-forwards a local copy that already existed. The clone itself stays on its branch.
 */
export function checkoutCommand(branch, remote = 'origin', repo = 'repo') {
  const folder = worktreeFolder(repo, branch);
  if (!folder || !/^[A-Za-z0-9._-]+$/.test(remote) || remote.startsWith('-')) return '';
  return `git fetch ${remote} ${branch} && git worktree add ../${folder} ${branch} && cd ../${folder} && git merge --ff-only ${remote}/${branch}`;
}

/**
 * The shell command that brings the worktree `checkoutCommand` made to what an agent pushed since. An agent rebases and
 * replaces its commits when it corrects them, so a fast-forward fails; this drops the replaced commits, puts a person's
 * own on top and stops when there are uncommitted edits.
 */
export function updateCommand(branch, remote = 'origin', repo = 'repo') {
  const folder = worktreeFolder(repo, branch);
  if (!folder || !/^[A-Za-z0-9._-]+$/.test(remote) || remote.startsWith('-')) return '';
  return `cd ../${folder} && git pull --rebase ${remote} ${branch}`;
}

/** The `vscode://` link that asks the Unfold extension to check out Work Item `workItemId`, read from the workbench at `origin`. */
export function checkoutLink(workItemId, origin) {
  const id = String(workItemId ?? '');
  if (!/^[1-9][0-9]{0,19}$/.test(id)) return '';
  const query = new URLSearchParams({ workItem: id, ...(origin ? { origin: String(origin) } : {}) });
  return `vscode://${extensionId}/checkout?${query}`;
}
