import { button, callout, cluster, disclosure, dl, emptyState, logViewer, note, printedText, row, rows, section, stack, timeAt } from '../../components/index.js';
import { checkLabel, isProgressCheck } from '../../core/checks.js';
import { consoleSections } from '../../core/console-sections.js';
import { escape, safeUrl } from '../../core/dom.js';
import { count as formatCount, plural, time as clockTime } from '../../core/format.js';
import { handOverNote } from '../../core/hand-over.js';
import { markdown } from '../../core/markdown.js';
import { runExplorer } from '../../core/observability.js';
import { healthMeta } from '../../core/run-health.js';
import { defaultLogView, podLabels } from '../../core/run-log.js';
import { harnessWords, runProfile } from '../../core/run-profile.js';
import { costStatusWords, costStatusWord, failureNote, runFailure, runFailureText } from '../../core/states.js';
import { tripwireScoreMeta } from '../../core/tripwire.js';
import { runAccount, unpushedReason } from '../../core/withdrawal.js';
import { logLike } from './decision.js';
import { findingAnswersPart } from './findings.js';
import { amount, capital, linkLabel, moneyText, neverStarted, overlaps, runTime } from './records.js';

const small = options => button({ size: 'sm', variant: 'ghost', ...options });
const text = value => value ? `<p>${escape(value)}</p>` : '';

function runLinks(run) {
  const links = (run.links || []).map(link => ({ url: safeUrl(link), label: linkLabel(link) })).filter(link => link.url);
  return cluster(links.map(({ url, label }) => small({ label, icon: /^Pull request/.test(label) ? 'pull-request' : 'link', href: url, external: true })), { gap: 'sm' });
}

const logTitles = Object.freeze({ demo: 'No pod logs in the demo', not_connected: 'Logs are not connected', no_alias: 'No pod to read logs from' });

function noLines({ data }) {
  if (data.reason === 'not_started') return data.message;
  if (data.live) return 'Lines appear here while the agent pod writes them.';
  return data.pods.length ? 'The pod wrote no lines in this Run’s window.' : 'The log store holds no lines for this Run’s pod. They may have aged out.';
}

function runLogsBody(run, entry) {
  const data = entry?.data;
  if (!data) {
    if (entry?.error) return callout({ tone: 'danger', title: 'The logs could not be read', body: text(entry.error.message), actions: button({ label: 'Try again', icon: 'refresh', size: 'sm', action: 'work-run-logs-retry', data: { id: run.id } }) });
    return `<div aria-busy="true">${note({ text: 'Loading logs…' })}</div>`;
  }
  const target = safeUrl(data.grafanaUrl);
  const grafana = target ? small({ label: 'Open in Grafana', icon: 'activity', href: target, external: true, data: { linkOut: 'grafana-logs' } }) : '';
  const stale = entry.error ? callout({ tone: 'danger', body: text(`Could not refresh: ${entry.error.message}`) }) : '';
  if (!data.available) return emptyState({ compact: true, icon: data.reason === 'not_connected' ? 'settings' : 'terminal', title: logTitles[data.reason] || 'No logs for this Run', body: text(data.reason === 'not_connected' ? 'Logs are not connected: set observability.logsUrl.' : data.message), actions: grafana });
  const lines = entry.lines || [];
  if (!lines.length) return stack([emptyState({ compact: true, icon: 'terminal', title: 'No log lines yet', body: text(noLines(entry)), actions: grafana }), stale]);
  const pods = [...new Set(data.pods.map(({ pod }) => pod))];
  const several = pods.length > 1;
  const labels = podLabels(pods);
  const named = pods.map(pod => `${several && labels.get(pod) !== pod ? `${escape(labels.get(pod))} ` : ''}<code>${escape(pod)}</code>`).join(', ');
  const from = [entry.truncated ? 'Newest lines shown' : '', `${several ? `${escape(plural(pods.length, 'pod'))}: ` : 'Pod '}${named}`, data.live ? 'live' : ''].filter(Boolean).join(' · ');
  return stack([
    cluster([note({ html: from }), grafana], { align: 'between' }),
    logViewer(run, lines, entry.view || defaultLogView(), { several, truncated: Boolean(entry.truncated), pods: labels }),
    stale,
  ]);
}

/**
 * The "Pod logs" disclosure of one Run: closed until opened, then the agent pod's lines read by the view, oldest
 * first, in the log viewer. `entry` is the view's state for the Run: `{ data, lines, truncated, error, view }`, or nothing
 * before the first read; `view` holds the viewer's filters (see {@link defaultLogView}).
 * @param {{ id: string|number }} run
 * @param {{ data?: object, lines?: object[], truncated?: boolean, error?: { message: string } } | undefined} entry
 * @returns {string}
 */
export function runLogsMarkup(run, entry) {
  return disclosure({ summary: 'Pod logs', id: `work-run-logs-${run.id}`, body: `<div data-run-logs="${escape(run.id)}">${runLogsBody(run, entry)}</div>` });
}

const signalNames = Object.freeze({
  tripwire: 'Tripwire', quiet: 'Quiet', pace: 'Pace', time: 'Time', out_of_role: 'Its Role', failing_ship: 'Tests when it shipped', order: 'Testing before it shipped', bent_test: 'Tests it changed',
  first_change: 'First change', overstay: 'Reading', churn: 'Going in circles', checks: 'Decider checks', budget: 'Budget', repeat: 'Repeat',
});

/** Whole minutes since a Run's health was last computed, when it is shown from an older read (`entry.error`, or Ploeg's transcript unreadable); otherwise 0. */
export function healthAge(entry, now = Date.now()) {
  if (!entry?.data || (!entry.error && !entry.data.stale)) return 0;
  const asOf = Date.parse(entry.data.asOf || '') || entry.at || now;
  return Math.max(1, Math.round((now - asOf) / 60_000));
}

function judgeRow(run, entry, judge) {
  const verdict = healthMeta(judge.health);
  const evidence = judge.evidence?.length ? `Evidence ${judge.evidence.map(seq => `<code title="Transcript entry ${escape(seq)}">#${escape(seq)}</code>`).join(', ')}` : '';
  const wrong = entry.wrong?.has(judge.id);
  return row({
    icon: 'spark', tone: verdict.tone, title: `An AI judge says: ${verdict.label.toLowerCase()}`, text: judge.reason,
    meta: [`Judged by ${escape(judge.model)}`, evidence, judge.etaAt ? `Expects it done about ${escape(clockTime(Date.parse(judge.etaAt)))}` : '', wrong ? 'Recorded as wrong. Thank you.' : ''],
    controls: wrong ? '' : small({ label: 'This was wrong', action: 'work-run-judge-wrong', data: { id: judge.id, run: run.id } }),
  });
}

function healthNotes(data, entry, now) {
  const signals = healthMeta(data.health);
  const combined = healthMeta(data.combined?.health ?? data.health);
  const age = healthAge(entry, now);
  return [
    age ? `As of ${age} min ago: it could not be read again.` : '',
    data.judge ? `Together: ${combined.label}, the worst of what Unfold measures (${signals.label}), raised but never lowered by the AI judge (${healthMeta(data.judge.health).label}). The judge only advises.` : '',
    data.judgeState === 'paused_allowance' ? 'Judge paused: this month’s allowance is spent.' : '',
    data.judgeState === 'model_not_offered' ? 'Judge off: Ploeg offers none of the judge’s free models to this Team.' : '',
    data.demo ? 'Demo: computed from illustrative data. No judge runs in the demo.' : '',
  ].filter(Boolean).join(' ');
}

/**
 * How a running agent does, in its entry of the log: what Unfold measures with the reason for it, the AI judge's latest
 * verdict with its model, evidence and a "This was wrong" control, and how the two are put together. '' for a Run that
 * is not running or whose health is not read yet.
 * @param {{ id: string|number, state: string }} run
 * @param {{ data?: object, error?: object, at?: number, wrong?: Set<string> } | undefined} entry
 * @param {{ now?: number }} [options]
 * @returns {string}
 */
export function runHealthPart(run, entry, { now = Date.now() } = {}) {
  const data = entry?.data;
  if (run.state !== 'running' || !data?.health) return '';
  const signals = healthMeta(data.health);
  const measured = (data.signals || []).map(signal => `${signalNames[signal.key] ?? signal.key}: ${healthMeta(signal.health).label}, ${signal.reason}`);
  return section({ id: `work-run-course-${run.id}`, level: 4, title: 'How it goes', body: stack([
    rows([
      row({ icon: signals.glyph, tone: signals.tone, title: signals.label, text: data.reason, meta: measured.map(escape) }),
      data.judge ? judgeRow(run, entry, data.judge) : '',
    ].filter(Boolean), { framed: true }),
    note({ text: healthNotes(data, entry, now) }),
  ]) });
}

const verdictWords = Object.freeze({ right: 'You marked this hit right.', wrong: 'You marked this hit wrong.' });

function hitRow(hit, entry) {
  const score = tripwireScoreMeta(hit.score);
  const marked = entry.marked?.get(hit.id) ?? hit.verdict;
  const mark = (label, verdict, title) => small({ label, title, action: 'work-tripwire-verdict', data: { id: hit.id, verdict } });
  return row({
    icon: score.glyph, tone: score.tone, title: checkLabel(hit.check), textHtml: `<code data-private>${escape(hit.excerpt)}</code>`,
    meta: [escape(`${score.word}, ${score.label}`), `Scored by ${escape(hit.demo ? 'Demo, never screened' : `${hit.decider.name} (${hit.decider.model})`)}`, escape(verdictWords[marked] ?? '')],
    time: timeAt(hit.at), controls: marked || hit.demo ? '' : [mark('Right', 'right', 'The decider read this right'), mark('Wrong', 'wrong', 'The decider read this wrong')],
  });
}

function screened(run, data) {
  if (data.demo) return 'Demo: illustrative hits. No decider runs in the demo.';
  const counts = (data.runs || []).find(state => String(state.runId) === String(run.id));
  if (counts?.transcript === 'unavailable') return 'This Run has no transcript, so the decider cannot read it.';
  if (counts) return `${counts.screened} screened${counts.missed ? `, ${plural(counts.missed, 'screen')} missed` : ''}${data.decider ? ` by ${data.decider.name}` : ''}.`;
  if (data.status !== 'active') return '';
  return run.state === 'running' ? 'Nothing screened yet.' : 'The decider did not read this Run.';
}

/**
 * What the decider matched in a Run (RFC-0008, RFC-0009): the tripwire's hits and then the progress checks' hits, newest
 * first, each with its check in words, its score, when, the redacted action it scored, the decider that answered, and
 * Right and Wrong controls. Shown while the tripwire screens the Team's Runs or when the Run has hits; '' otherwise.
 * @param {object} run A Ploeg Run.
 * @param {{ data?: object, marked?: Map<string, string> }|undefined} entry The Work Item's entry from Unfold's tripwire route.
 * @returns {string}
 */
export function runTripwirePart(run, entry) {
  const data = entry?.data;
  if (!data) return '';
  const all = (data.hits || []).filter(hit => String(hit.runId) === String(run.id));
  if (!all.length && data.status !== 'active') return '';
  const list = (label, hits) => rows(hits.map(hit => hitRow(hit, entry)), { label, framed: true });
  return section({ level: 4, title: 'Decider', description: 'A hit is a reason to look, not proof. The decider only reads: it never stops, steers or notes the Run.', body: stack([
    note({ text: screened(run, data) }), list('Tripwire', all.filter(hit => !isProgressCheck(hit.check))), list('Progress checks', all.filter(hit => isProgressCheck(hit.check))),
  ]) });
}

function whyItEnded(run, { live, attempts, runs }) {
  const failure = runFailure(run);
  if (!run.stuckReason && !failure) return '';
  const again = failure?.retries ? attempts?.get(String(run.id))?.next : null;
  const handedOver = handOverNote(run, runs);
  const stuck = run.outcome === 'stuck';
  const title = stuck ? handedOver ? 'Why it got stuck' : 'Why it is stuck' : failure ? failure.label : 'Why it failed';
  const { reason, output, outputLabel } = runFailureText(run);
  const printed = output ? printedText(consoleSections(output), { label: `${outputLabel} in Run ${run.id}` }) : '';
  const next = handedOver || (failure ? [failureNote(failure, { live: live && !again }), again ? `Ploeg ran it again as Run ${again}.` : ''].filter(Boolean).join(' ') : '');
  return stack([
    callout({ tone: stuck ? 'attention' : failure?.tone || 'danger', title, body: [reason ? logLike.test(reason) ? printedText(reason, { label: 'Why it ended' }) : `<p data-private>${escape(reason)}</p>` : '', text(next)] }),
    output ? disclosure({ summary: outputLabel, body: printed, plain: true, open: !failure?.foldOutput }) : '',
  ]);
}

function costOf(run, demo) {
  if (demo) return 'Demo · no model calls';
  if (neverStarted(run)) return 'Nothing ran';
  return run.costStatus !== 'unknown' && amount(run.usage?.costUsd) ? `<span class="num">${moneyText(run.usage.costUsd)}</span> ${costStatusWord(run.costStatus)}` : capital(costStatusWords.unknown);
}

function factsOf(run, { demo, now }) {
  const { inputTokens, outputTokens } = run.usage ?? {};
  const harness = harnessWords(run);
  const { made, model } = runProfile(run);
  return [
    ['Agent', made ? `<a href="#agents/${escape(made.id)}">${escape(made.name)}</a>` : null],
    ['Harness', harness ? escape(harness) : null],
    ['Model', !demo && model ? escape([model.name, model.runsOn].filter(Boolean).join(' · ')) : null],
    ['Started', run.startedAt ? timeAt(run.startedAt) : 'Not started'],
    ['Finished', run.finishedAt ? timeAt(run.finishedAt) : run.state === 'running' ? 'Still running' : null],
    ['Duration', runTime(run, now) || null],
    ['Authorized', demo ? 'Demo · no model calls' : amount(run.authorizedUsd) && run.authorizedUsd > 0 ? `<span class="num">${moneyText(run.authorizedUsd)}</span>` : 'Not reported'],
    ['Model cost', costOf(run, demo)],
    ['Tokens', amount(inputTokens) || amount(outputTokens) ? `${escape(formatCount(inputTokens))} in · ${escape(formatCount(outputTokens))} out` : null],
    ['Ids', [`Run <code>${escape(run.id)}</code>`, run.shiftId ? `attempt <code>${escape(run.shiftId)}</code>` : '', run.keyAlias ? `key <code>${escape(run.keyAlias)}</code>` : ''].filter(Boolean).join(' · ')],
  ];
}

/** What Ploeg and Unfold recorded of one Run beside what it did: its report, why it ended, its findings, its cost and its pod's log. */
export function runFactsPart(run, { demo, now, live, attempts, grafanaUrl, logs, health, tripwire, detail = null }) {
  const unpushed = unpushedReason(run);
  const repeated = run.stuckReason && overlaps(run.summary, run.stuckReason);
  const grafana = runExplorer(run.keyAlias, grafanaUrl);
  return stack([
    run.summary && !repeated ? `<p data-private>${escape(runAccount(run, detail?.events))}</p>` : '',
    unpushed ? disclosure({ summary: 'Why its last changes are not on the branch', body: printedText(unpushed, { label: 'What git printed' }), plain: true }) : '',
    whyItEnded(run, { live, attempts, runs: detail?.runs }),
    run.shadow ? note({ icon: 'eye', text: 'A shadow reviewer: Ploeg records its verdict and findings and never acts on them. It opens no fix Round and posts nothing on the pull request.' }) : '',
    runHealthPart(run, health?.get(String(run.id)), { now }),
    runTripwirePart(run, tripwire),
    run.writes ? findingAnswersPart(run, detail) : '',
    run.findings?.trim() ? section({ level: 4, title: 'Findings', body: `<div class="prose" data-private>${markdown(run.findings, { baseLevel: 5 })}</div>` }) : '',
    runLinks(run),
    dl(factsOf(run, { demo, now }).filter(([, value]) => value !== null), { rows: true }),
    runLogsMarkup(run, logs?.get(String(run.id))),
    cluster([
      small({ label: 'Copy link to this Run', icon: 'copy', action: 'work-copy-run', data: { id: run.id, workItem: run.workItemId } }),
      grafana ? small({ label: 'Grafana', icon: 'activity', href: grafana, external: true, data: { linkOut: 'grafana' } }) : '',
    ]),
  ]);
}
