const none = count => !Number(count);

const summaries = Object.freeze([
  [/^\s*(?:ℹ|#) fail (\d+)\s*$/gm, none],
  [/^\s*Tests:?\s+(?:\d+ \w+(?:, | \| ))*?(\d+) failed\b/gm, none],
  [/^\s*Tests:?\s+(?!.*\bfailed\b)(?:.*?\s)?\d+ passed\b/gm, () => true],
  [/^=+ .*?\b(\d+) (?:failed|errors?)\b.* in [\d.]+/gm, none],
  [/^=+ (?!.*\b(?:failed|errors?)\b).*\b\d+ passed\b.* in [\d.]+/gm, () => true],
  [/^FAILED \((?:failures|errors)=\d+/gm, () => false],
  [/^OK(?: \(.*\)|, but .*)?\s*$/gm, () => true],
  [/^(?:FAILURES|ERRORS)!\s*$/gm, () => false],
  [/^FAIL(?:\t.*)?$/gm, () => false],
  [/^ok {2}\t\S+/gm, () => true],
  [/^test result: (ok|FAILED)\b/gm, word => word === 'ok'],
  [/^error: test failed, to rerun pass\b/gm, () => false],
  [/^\s*\d+ passing\b/gm, () => true],
  [/^\s*(\d+) failing\b/gm, none],
  [/^\d+ examples?, (\d+) failures?\b/gm, none],
  [/\bTests run: \d+, Failures: (\d+)/g, none],
  [/^(?:\[\w+\] )?BUILD (SUCCESS|SUCCESSFUL|FAILURE|FAILED)\b/gm, word => word.startsWith('SUCCESS')],
  [/^(Passed|Failed)!\s+- Failed:/gm, word => word === 'Passed'],
].map(entry => Object.freeze(entry)));

/**
 * What a test run said about itself, read from the summary its runner prints: `passed`, `failed`, or null when the
 * output holds no summary Unfold knows, such as a cut-off one or a runner that is not installed. The last summary
 * counts, because one command can run several suites. It never guesses from an exit status: Harnesses report a
 * command that failed as completed, and a missing tool as failed.
 * @param {string | null | undefined} output
 * @returns {'passed' | 'failed' | null}
 */
export function testResult(output) {
  const text = String(output ?? '');
  let last = null;
  for (const [pattern, passed] of summaries) {
    for (const match of text.matchAll(pattern)) {
      if (!last || match.index >= last.index) last = { index: match.index, passed: passed(match[1] ?? '') };
    }
  }
  return last && (last.passed ? 'passed' : 'failed');
}
