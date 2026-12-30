/**
 * Splits one half of a writer's account at its "For developers" heading: `plain` is written for a product owner and a
 * client, `developers` holds the technical detail. An account without the heading is all `plain`.
 */
export function accountParts(text) {
  const value = String(text ?? '');
  const heading = /^ {0,3}#{1,6}[ \t]*for developers[ \t]*:?[ \t]*#*[ \t]*$/im.exec(value);
  if (!heading) return { plain: value.trim(), developers: '' };
  return { plain: value.slice(0, heading.index).trim(), developers: value.slice(heading.index + heading[0].length).trim() };
}

const newestFirst = (a, b) => BigInt(a.id) < BigInt(b.id) ? 1 : -1;

/**
 * The writer's account of the Work Item's change: the problem and solution of the newest writing Run that reported
 * either, from the latest Shift when one there did. `earlierShift` marks an account carried over from an older Shift.
 * Null when no writer reported one.
 */
export function writerAccount(detail) {
  const text = value => String(value ?? '').trim();
  const reported = (detail.runs || []).filter(run => run.writes && (text(run.problem) || text(run.solution))).sort(newestFirst);
  const shift = detail.shifts?.[0] || detail.item?.latestShift || null;
  const run = reported.find(entry => shift && entry.shiftId === shift.id) || reported[0];
  if (!run) return null;
  return { runId: run.id, role: run.role || '', round: run.round || 0, at: run.finishedAt || run.startedAt || '', problem: text(run.problem), solution: text(run.solution), earlierShift: Boolean(shift && run.shiftId !== shift.id) };
}

const changeLimit = 300;

const clipped = line => line.length > changeLimit ? `${line.slice(0, changeLimit - 1).trimEnd()}…` : line;

/**
 * What the writer says it changed and what it says is not done, each on one line and without Markdown, for a row in a
 * list: the part of its solution that is meant for a product owner. Ploeg asks a writer to end that part with a sentence
 * that starts with "Not done:" when something is missing. Both are empty when no writer of the latest Shift reported one.
 */
export function changeLines(detail) {
  const account = writerAccount(detail);
  if (!account || account.earlierShift) return { change: '', notDone: '' };
  const line = accountParts(account.solution).plain
    .replace(/^ {0,3}(?:#{1,6}|>|[-*+]|\d+[.)])[ \t]+/gm, '')
    .replace(/!?\[([^\]\n]*)\]\([^)\n]*\)/g, '$1')
    .replace(/(\*\*|`+)(?=\S)(.+?)\1/g, '$2')
    .replace(/\s+/g, ' ').trim();
  const [change, ...missing] = line.split(/(?:^|(?<=[.!?…] ))Not done: ?/);
  return { change: clipped(change.trim()), notDone: clipped(missing.join('').trim()) };
}
