/**
 * Ploeg's detail as every surface should show it: a Run Ploeg still lists as running reads `stopped` (with `listedAs:
 * 'running'`) once its Work Item is not leased, and a Shift's Round is never lower than the Rounds its own Runs report.
 */
export function reconcileDetail(detail) {
  if (!detail?.item) return detail;
  const runs = (detail.runs || []).map(run => run?.state === 'running' && detail.item.state !== 'leased' ? { ...run, state: 'stopped', listedAs: 'running' } : run);
  const roundOf = shift => shift ? { ...shift, round: Math.max(Number(shift.round) || 0, ...runs.filter(run => !shift.id || !run.shiftId || String(run.shiftId) === String(shift.id)).map(run => Number(run.round) || 0)) } : shift;
  return { ...detail, runs, shifts: (detail.shifts || []).map(roundOf), item: { ...detail.item, latestShift: roundOf(detail.item.latestShift) } };
}
