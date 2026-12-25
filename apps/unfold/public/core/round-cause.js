const moment = value => { const at = Date.parse(value ?? ''); return Number.isFinite(at) ? at : null; };
const keyOf = (shiftId, round) => `${shiftId ?? ''}/${round}`;

const said = Object.freeze({
  reviewer: 'The reviewer asked for changes.',
  person: 'A person asked for changes on the pull request.',
  checks: 'The reviewer approved, but the checks on the pull request failed.',
});

/**
 * Why an agent went back to work inside an attempt, for each Run that repairs an earlier one. Ploeg reopens the writing
 * Round when a reviewer or a person asked for changes, or when the forge's checks failed after an approval (Ploeg
 * ADR-0017 and ADR-0119). It does not record which, so this reads it from the verdicts of the Round before and from the
 * request a person made in between. A cause the record does not settle is left out.
 * @param {{ runs?: object[], events?: object[], truncated?: { events?: boolean } }} detail A Ploeg Work Item detail.
 * @returns {Map<string, { kind: 'reviewer' | 'person' | 'checks', text: string }>} By Run id.
 */
export function repairCauses(detail) {
  const rounds = new Map();
  for (const run of detail?.runs ?? []) {
    const round = Number(run.round);
    if (!Number.isInteger(round) || run.shadow === true) continue;
    const key = keyOf(run.shiftId, round);
    if (!rounds.has(key)) rounds.set(key, { shiftId: run.shiftId, round, runs: [] });
    rounds.get(key).runs.push(run);
  }
  const all = [...rounds.values()];
  const requests = (detail?.events ?? []).filter(event => event.action === 'review.changes_requested').map(event => moment(event.at));
  const causes = new Map();
  for (const { shiftId, round, runs } of all) {
    const writers = runs.filter(run => run.writes === true);
    const earlier = all.filter(entry => entry.shiftId === shiftId && entry.round < round && entry.runs.some(run => run.writes === true)).sort((a, b) => b.round - a.round)[0];
    const reviews = rounds.get(keyOf(shiftId, round - 1))?.runs.filter(run => run.writes !== true) ?? [];
    if (!writers.length || !earlier || !reviews.length) continue;
    const kind = causeOf({ detail, earlier, writers, reviews, requests });
    if (kind) for (const run of writers) causes.set(String(run.id), { kind, text: said[kind] });
  }
  return causes;
}

function causeOf({ detail, earlier, writers, reviews, requests }) {
  if (reviews.some(run => run.verdict === 'request_changes')) return 'reviewer';
  const from = Math.min(...earlier.runs.map(run => moment(run.startedAt) ?? Infinity));
  const until = Math.min(...writers.map(run => moment(run.startedAt) ?? Infinity));
  if (requests.some(at => at !== null && at >= from && at <= until)) return 'person';
  return !detail.truncated?.events && reviews.some(run => run.verdict === 'approve') ? 'checks' : null;
}
