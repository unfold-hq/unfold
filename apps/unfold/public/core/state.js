/** The single mutable state object every view reads and writes. */
export const state = { bootstrap: null, view: 'now', focusHeading: false, counts: { waiting: null, review: null, needsYou: null, proposed: null, refused: null, running: null, reports: null }, stoppedWork: new Set(), nowSnoozes: undefined, ploegStatus: null, statusSignal: null, latestNow: null, helpOpen: false, ploegContract: null, brokenConnections: [], silence: null, reportUpdates: 0, myReports: [], reportDesk: null, sessionExpired: false, epoch: 0, now: { data: null, error: null, loading: false, request: 0 }, toastTimer: null, ploeg: null, ploegLane: null, ploegDetail: null, ploegDetailError: '', ploegDetailLoading: false, ploegLoading: false, ploegRequest: 0, ploegTeams: null, ploegSummary: { window: '7d', data: null, error: null, loading: false }, ploegFeed: { events: null, nextCursor: null, team: '', kind: '', error: null, loading: false, refreshedAt: null, demo: false }, ploegRuns: { runs: null, nextBefore: null, filter: {}, error: null, loading: false, demo: false }, ploegProposed: { items: null, error: null, loading: false, busy: false, demo: false, truncated: false }, health: null, taskSourceId: '', tasks: [], task: null, taskPage: 1, taskNextPage: null, taskSearch: '', taskLoading: false, taskPreviewLoading: false, taskError: '', taskPreviewError: '', taskRequest: 0, previewRequest: 0 };

const forgetters = new Set();

/**
 * Registers `reset`, which forgetUserData calls, so a view can clear the per-person state it keeps outside `state`.
 * Returns a function that removes it again.
 * @param {() => void} reset
 * @returns {() => void}
 */
export function onForget(reset) { forgetters.add(reset); return () => forgetters.delete(reset); }

/**
 * Forgets what was read for the signed-in person: the Now page, Ploeg lists and details, tasks, linked
 * accounts, the navigation counts and every view's own per-person state (see onForget). It
 * bumps `state.epoch` and the Now request counters, so reads still in flight cannot land after sign-out. `state.now`
 * is reset in place, because the Now view keeps a reference to it.
 */
export function forgetUserData() {
  state.epoch++;
  const now = state.now || {};
  state.now = Object.assign(now, { data: null, error: null, loading: false, refreshing: false, shown: null, keepFocus: false, summary: { data: null, error: null }, request: (now.request || 0) + 1, summaryRequest: (now.summaryRequest || 0) + 1 });
  state.reportUpdates = 0; state.myReports = []; state.reportDesk = null;
  state.ploeg = null; state.ploegDetail = null; state.ploegDetailError = ''; state.ploegTeams = null; state.ploegLane = null; state.ploegRequest++;
  state.ploegSummary = { window: '7d', data: null, error: null, loading: false };
  state.ploegFeed = { events: null, nextCursor: null, team: '', kind: '', error: null, loading: false, refreshedAt: null, demo: false };
  state.ploegRuns = { runs: null, nextBefore: null, filter: {}, error: null, loading: false, demo: false };
  state.ploegProposed = { items: null, error: null, loading: false, busy: false, demo: false, truncated: false };
  state.tasks = []; state.task = null;
  state.links = null;
  state.counts = { waiting: null, review: null, needsYou: null, proposed: null, refused: null, running: null }; state.stoppedWork = new Set(); state.nowSnoozes = undefined; state.ploegStatus = null; state.latestNow = null; state.statusSignal = null; state.ploegContract = null; state.silence = null; state.brokenConnections = [];
  for (const reset of forgetters) { try { reset(); } catch {} }
}
