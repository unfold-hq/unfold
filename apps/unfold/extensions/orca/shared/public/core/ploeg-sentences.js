const sentenceWords = Object.freeze({
  'the reviewer approved; a person is asked to merge': 'the reviewer approved; a person is asked to merge',
  'the reviewer kept asking for changes and the fix-round cap was reached; a person is asked to take over': 'the reviewer kept asking for changes and the fix-round cap was reached; a person is asked to take over',
  'the budget could not fund another fix round; a person is asked to take over': 'the budget could not fund another fix round; a person is asked to take over',
  'the budget could not fund the next round; a person is asked to take over': 'the budget could not fund the next round; a person is asked to take over',
  'not reviewed by an agent: a reading Run failed. Agent review unavailable; a person is asked to review and merge': 'not reviewed by an agent: a reading Run failed. Agent review unavailable; a person is asked to review and merge',
  'the configured checks did not pass on the pushed commit and no fix round can run; the pull request stays open and a person is asked to take over': 'the configured checks did not pass on the pushed commit and no fix round can run; the pull request stays open and a person is asked to take over',
  'the configured checks still did not pass on the pushed commit when the fix-round cap was reached; the pull request stays open and a person is asked to take over': 'the configured checks still did not pass on the pushed commit when the fix-round cap was reached; the pull request stays open and a person is asked to take over',
  'the configured checks did not pass on the pushed commit and the budget could not fund another fix round; the pull request stays open and a person is asked to take over': 'the configured checks did not pass on the pushed commit and the budget could not fund another fix round; the pull request stays open and a person is asked to take over',
  'the budget is still held by finished runs whose model spend was never settled; a person is asked to check the model gateway and take over': 'the budget is still held by finished runs whose model spend was never settled; a person is asked to check the model gateway and take over',
  'plan complete; a person is asked to review and merge': 'plan complete; a person is asked to review and merge',
});

const sentencePatterns = Object.freeze([
  [/^shift stopped: (\S+) reported stuck in round (\d+) — ([\s\S]*)$/, (role, round, summary) => `shift stopped: ${role} reported stuck in round ${round} — ${summary}`],
  [/^shift stopped: the reviewer escalated to a person in round (\d+) — ([\s\S]*)$/, (round, summary) => `shift stopped: the reviewer escalated to a person in round ${round} — ${summary}`],
  [/^shift stopped: (\S+) was killed (\d+) times in round (\d+) before it could finish — the runs never failed on the work, so look at the cluster \(evictions, node pressure, image pulls\), not the ticket([\s\S]*)$/, (role, times, round, rest) => `shift stopped: ${role} was killed ${times} times in round ${round} before it could finish — the runs never failed on the work, so look at the cluster (evictions, node pressure, image pulls), not the ticket${rest}`],
  [/^shift stopped: (\S+) was killed (\d+) times in round (\d+) before it could finish — the runs never failed on the work, so look at the cluster \(evictions, node pressure, image pulls\), the forge and the model gateway, not the ticket([\s\S]*)$/, (role, times, round, rest) => `shift stopped: ${role} was killed ${times} times in round ${round} before it could finish — the runs never failed on the work, so look at the cluster (evictions, node pressure, image pulls), the forge and the model gateway, not the ticket${rest}`],
  [/^shift stopped: (\S+) failed (\d+) times in round (\d+) without writing the branch — a person should look at why the run keeps dying$/, (role, times, round) => `shift stopped: ${role} failed ${times} times in round ${round} without writing the branch — a person should look at why the run keeps dying`],
  [/^not reviewed by every agent: (\S+) Run failed \((.*)\) after (\d+) attempt\(s\)\. Agent review incomplete; a person is asked to review and merge$/, (role, why, times) => `not reviewed by every agent: ${role} Run failed (${why}) after ${times} attempt(s). Agent review incomplete; a person is asked to review and merge`],
  [/^not reviewed by an agent: (\S+) Run failed \((.*)\) after (\d+) attempt\(s\)\. Agent review unavailable; a person is asked to review and merge$/, (role, why, times) => `not reviewed by an agent: ${role} Run failed (${why}) after ${times} attempt(s). Agent review unavailable; a person is asked to review and merge`],
  [/^(\S+) asked for changes and then approved the pull request, so no agent changed it; a person is asked to merge$/, reviewer => `${reviewer} asked for changes and then approved the pull request, so no agent changed it; a person is asked to merge`],
]);

/**
 * A sentence Ploeg recorded about a Work Item, in the language of this page. Ploeg writes English. The code that finds out
 * why work stopped reads that English, so a sentence goes through here only where a page prints it. One that is not in the
 * lists stays as Ploeg wrote it.
 * @param {string} recorded
 */
export function ploegSentence(recorded) {
  if (Object.hasOwn(sentenceWords, recorded)) return sentenceWords[recorded];
  for (const [pattern, say] of sentencePatterns) { const found = pattern.exec(recorded); if (found) return say(...found.slice(1)); }
  return recorded;
}
