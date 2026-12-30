import { parseDiff } from './unified-diff.js';

/** The kinds of evidence a session keeps, in the order of its tabs. */
export const evidenceKinds = Object.freeze([
  { id: 'stream', label: 'Activity' }, { id: 'gateway', label: 'Gateway' }, { id: 'diff', label: 'Changes' }, { id: 'test', label: 'Checks' }, { id: 'handoff', label: 'Handoff' },
]);

/**
 * Reads a recorded check run: the `Command:`, `Exit code:`, `Duration:` and `Runtime:` header lines, the test
 * totals (node --test `ℹ pass 3` or TAP `# pass 3`), and each top-level test with its result.
 * @param {string} text
 * @returns {{ command: string|null, exitCode: number|null, duration: string|null, runtime: string|null, tests: number|null, pass: number|null, fail: number|null, cases: { passed: boolean, name: string }[] }}
 */
export function checkSummary(text) {
  const body = String(text ?? '');
  const header = name => { const found = new RegExp(`^${name}:[ \\t]*(.*)$`, 'm').exec(body); return found ? found[1].trim() : null; };
  const total = name => { const found = new RegExp(`^[ℹ#][ \\t]*${name}[ \\t]+(\\d+)[ \\t]*$`, 'm').exec(body); return found ? Number(found[1]) : null; };
  const listed = body.split(/^✖ failing tests:/m)[0].split('\n');
  const cases = [];
  for (const line of listed) {
    const node = /^([✔✖])\s+(.+?)(?:\s+\([\d.]+\s*m?s\))?\s*$/.exec(line);
    const tap = /^(ok|not ok)\s+\d+\s+-\s+(.+?)\s*$/.exec(line);
    if (node) cases.push({ passed: node[1] === '✔', name: node[2] });
    else if (tap) cases.push({ passed: tap[1] === 'ok', name: tap[2] });
  }
  const exit = header('Exit code');
  return { command: header('Command'), exitCode: exit !== null && /^-?\d+$/.test(exit) ? Number(exit) : null, duration: header('Duration'), runtime: header('Runtime'), tests: total('tests'), pass: total('pass'), fail: total('fail'), cases };
}

/** How many tests of a recorded check passed, as `3 of 3 passed`, or its exit code when it names no tests. */
export function passedText(summary) {
  if (Number.isFinite(summary.pass) && Number.isFinite(summary.tests)) return `${summary.pass} of ${summary.tests} passed`;
  if (summary.cases.length) return `${summary.cases.filter(item => item.passed).length} of ${summary.cases.length} passed`;
  return summary.exitCode === null ? 'Output recorded' : `Exit code ${summary.exitCode}`;
}

const expected = artifact => /expected failure/i.test(artifact.name);

/**
 * The checks a session recorded, in the order they ran: what each printed, read by `checkSummary`, and how it ended.
 * A check that failed before the change, as its name says, `Failed as expected`.
 * @param {{ artifacts: { id: string, kind: string, name: string, content: string }[] }} session
 * @returns {{ artifact: object, summary: object, expected: boolean, result: { tone: string, label: string, glyph: string } }[]}
 */
export function recordedChecks(session) {
  return session.artifacts.filter(({ kind }) => kind === 'test').map(artifact => {
    const summary = checkSummary(artifact.content);
    const asExpected = summary.exitCode !== null && summary.exitCode !== 0 && expected(artifact);
    const result = summary.exitCode === null ? { tone: 'neutral', label: 'Recorded', glyph: 'terminal' }
      : summary.exitCode === 0 ? { tone: 'success', label: 'Passed', glyph: 'check-circle' }
      : asExpected ? { tone: 'neutral', label: 'Failed as expected', glyph: 'x-circle' } : { tone: 'danger', label: 'Failed', glyph: 'x-circle' };
    return { artifact, summary, expected: asExpected, result };
  });
}

/** The files the diffs of a session change, with how many lines they add and remove together. */
export function recordedChanges(session) {
  const files = session.artifacts.filter(({ kind }) => kind === 'diff').flatMap(({ content }) => parseDiff(content));
  return { files, ...countedLines(files) };
}

/** The lines added and removed in `files` together. */
export function countedLines(files) {
  return { added: files.reduce((sum, file) => sum + file.added, 0), removed: files.reduce((sum, file) => sum + file.removed, 0) };
}

/**
 * Splits a handoff summary into its leading `Key: value` facts and the prose after them.
 * @param {string} text
 * @returns {{ facts: [string, string][], rest: string }}
 */
export function summaryFacts(text) {
  const lines = String(text ?? '').split('\n');
  const facts = [];
  let index = 0;
  for (; index < lines.length; index++) {
    const fact = /^([A-Z][A-Za-z0-9 ()/-]{0,40}):\s+(.+)$/.exec(lines[index].trim());
    if (!fact) break;
    facts.push([fact[1], fact[2]]);
  }
  return { facts, rest: lines.slice(index).join('\n').trim() };
}

/**
 * Where the Changes tab reads a session's changes: `'artifacts'` when the team recorded diffs, `'snapshot'` when it
 * recorded none but the repository snapshot holds a patch, and `'none'` otherwise.
 * @param {{ artifacts: { kind: string }[], candidate?: { status: string, formats?: string[] } }} session
 * @returns {'artifacts' | 'snapshot' | 'none'}
 */
export function changesSource(session) {
  if (session.artifacts.some(artifact => artifact.kind === 'diff')) return 'artifacts';
  return session.candidate?.status === 'ready' && (session.candidate.formats ?? []).includes('patch') ? 'snapshot' : 'none';
}
