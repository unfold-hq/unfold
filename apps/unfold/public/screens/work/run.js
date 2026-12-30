import { escape, safeUrl } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { markdown } from '../../core/markdown.js';
import { count as formatCount, plural, time as clockTime } from '../../core/format.js';
import * as ui from '../../core/ui.js';
import { failureNote, runFailure, runFailureText, costStatuses, costStatusWord } from '../../core/states.js';
import { runExplorer } from '../../core/observability.js';
import { runAccount, unpushedReason } from '../../core/withdrawal.js';
import { runTranscriptMarkup } from '../../run-transcript.js';
import { defaultLogView, logViewerMarkup, podLabels } from '../../run-log-view.js';
import { consoleMarkup, consoleSections } from '../../console-view.js';
import { healthMeta } from '../../core/run-health.js';
import { harnessWords, runProfile } from '../../core/run-profile.js';
import { tripwireScoreMeta } from '../../core/tripwire.js';
import { checkLabel, isProgressCheck } from '../../core/checks.js';
import { findingAnswersMarkup } from '../../blackboard-view.js';
import { handOverNote } from '../../core/hand-over.js';
import { logLike } from './decision.js';
import { amount, moneyText, overlaps, newTab, neverStarted, capital, runTime, linkLabel } from './records.js';

function runLinks(run) {
  const links = (run.links || []).map(link => ({ url: safeUrl(link), label: linkLabel(link) })).filter(link => link.url);
  if (!links.length) return '';
  return `<div class="cluster gap-sm">${links.map(link => `<a class="chip" href="${escape(link.url)}" target="_blank" rel="noopener noreferrer">${icon(/^Pull request/.test(link.label) ? 'pull-request' : 'link')}<span>${escape(link.label)}</span>${newTab}</a>`).join('')}</div>`;
}

const logTitles = { demo: 'No pod logs in the demo', not_connected: 'Logs are not connected', no_alias: 'No pod to read logs from' };

function runLogsBody(run, entry) {
  const data = entry?.data;
  if (!data) {
    if (entry?.error) return ui.callout({ tone: 'danger', title: 'The logs could not be read', body: `<p>${escape(entry.error.message)}</p>`, actions: ui.button({ label: 'Try again', icon: 'refresh', variant: 'secondary', size: 'xs', action: 'work-run-logs-retry', data: { id: run.id } }) });
    return '<p class="meta work-run-log-status" aria-busy="true">Loading logs…</p>';
  }
  const target = safeUrl(data.grafanaUrl);
  const grafana = target ? ui.button({ label: 'Open in Grafana', icon: 'activity', variant: 'ghost', size: 'xs', href: target, external: true, data: { linkOut: 'grafana-logs' } }) : '';
  const stale = entry.error ? `<p class="meta work-run-log-status" data-tone="danger">Could not refresh: ${escape(entry.error.message)}</p>` : '';
  if (!data.available) return ui.emptyState({ compact: true, icon: data.reason === 'not_connected' ? 'settings' : 'terminal', title: logTitles[data.reason] || 'No logs for this Run', body: `<p>${escape(data.reason === 'not_connected' ? 'Logs are not connected: set observability.logsUrl.' : data.message || '')}</p>`, actions: grafana });
  const lines = entry.lines || [];
  if (!lines.length) {
    const body = data.reason === 'not_started' ? data.message : data.live ? 'Lines appear here while the agent pod writes them.' : data.pods.length ? 'The pod wrote no lines in this Run’s window.' : 'The log store holds no lines for this Run’s pod. They may have aged out.';
    return `${ui.emptyState({ compact: true, icon: 'terminal', title: 'No log lines yet', body: `<p>${escape(body)}</p>`, actions: grafana })}${stale}`;
  }
  const pods = [...new Set(data.pods.map(entry => entry.pod))];
  const several = pods.length > 1;
  const labels = podLabels(pods);
  const head = `<div class="work-run-log-head"><p class="meta">${entry.truncated ? '<span>Newest lines shown</span> · ' : ''}${several ? `${escape(plural(pods.length, 'pod'))}: ` : 'Pod '}${pods.map(pod => `${several && labels.get(pod) !== pod ? `<span class="log-stream">${escape(labels.get(pod))}</span> ` : ''}<span class="mono">${escape(pod)}</span>`).join(', ')}${data.live ? ' · <span class="live-dot" aria-hidden="true"></span> live' : ''}</p>${grafana ? `<div class="work-run-tools">${grafana}</div>` : ''}</div>`;
  return `${head}${logViewerMarkup(run, lines, entry.view || defaultLogView(), { several, truncated: Boolean(entry.truncated), pods: labels })}${stale}`;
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
  return ui.disclosure({ summary: 'Pod logs', id: `work-run-logs-${run.id}`, body: `<div class="work-run-logs" data-run-logs="${escape(run.id)}">${runLogsBody(run, entry)}</div>` });
}

const signalNames = Object.freeze({ quiet: 'Quiet', pace: 'Pace', time: 'Time', budget: 'Budget', repeat: 'Repeat' });

/** Whole minutes since a Run's health was last computed, when it is shown from an older read (`entry.error`, or Ploeg's transcript unreadable); otherwise 0. */
export function healthAge(entry, now = Date.now()) {
  if (!entry?.data || (!entry.error && !entry.data.stale)) return 0;
  const asOf = Date.parse(entry.data.asOf || '') || entry.at || now;
  return Math.max(1, Math.round((now - asOf) / 60_000));
}

/**
 * The health badge of a running Run, next to its state badge: the signals' health raised by the judge, with a glyph and
 * a word, and the reason in its title. '' for a Run that is not running or whose health is not read yet.
 * @param {{ state: string }} run
 * @param {{ data?: object, error?: object, at?: number } | undefined} entry
 * @param {number} [now]
 * @returns {string}
 */
export function runHealthBadge(run, entry, now = Date.now()) {
  const data = entry?.data;
  if (run.state !== 'running' || !data?.health) return '';
  const combined = data.combined ?? { health: data.health, source: 'signals' };
  const meta = healthMeta(combined.health);
  const age = healthAge(entry, now);
  const title = [`Health: ${meta.label}${combined.source === 'judge' ? ', raised by the AI judge' : ''}`, data.reason, age ? `health as of ${age} min ago` : '', data.demo ? 'demo data' : ''].filter(Boolean).join(' · ');
  return `<span class="work-run-health-badge"${age ? ' data-stale' : ''}>${ui.badge({ tone: meta.tone, glyph: meta.glyph, label: meta.label, lead: 'Health: ', title, size: 'sm' })}</span>`;
}

/**
 * The health section in a running Run's body: the signals' reason line with every signal in its title, the AI judge's
 * latest verdict with its model, evidence and a "This was wrong" control, the rule that combined them, and the judge's
 * pause. '' for a Run that is not running or whose health is not read yet.
 * @param {{ id: string|number, state: string }} run
 * @param {{ data?: object, error?: object, at?: number, wrong?: Set<string> } | undefined} entry
 * @param {{ now?: number }} [options]
 * @returns {string}
 */
export function runHealthMarkup(run, entry, { now = Date.now() } = {}) {
  const data = entry?.data;
  if (run.state !== 'running' || !data?.health) return '';
  const signals = healthMeta(data.health);
  const age = healthAge(entry, now);
  const every = (data.signals || []).map(signal => `${signalNames[signal.key] ?? signal.key}: ${healthMeta(signal.health).label}, ${signal.reason}`).join('\n');
  const parts = [`<p class="work-run-health-line" data-tone="${signals.tone}"${every ? ` title="${escape(every)}"` : ''}>${icon(signals.glyph)}<span><strong>Signals: ${escape(signals.label)}</strong> · ${escape(data.reason)}</span></p>`];
  if (age) parts.push(`<p class="meta work-run-health-age">Health as of ${age} min ago: it could not be read again.</p>`);
  const judge = data.judge;
  if (judge) {
    const verdict = healthMeta(judge.health);
    const evidence = (judge.evidence || []).length ? ` · evidence ${judge.evidence.map(seq => `<span class="mono" title="Transcript entry ${escape(seq)}">#${escape(seq)}</span>`).join(', ')}` : '';
    const control = entry.wrong?.has(judge.id) ? '<span class="meta">Recorded as wrong. Thank you.</span>' : ui.button({ label: 'This was wrong', variant: 'ghost', size: 'xs', action: 'work-run-judge-wrong', data: { id: judge.id, run: run.id } });
    parts.push(`<p class="work-run-judge" data-tone="${verdict.tone}"><span class="badge sm" data-tone="neutral" role="img" aria-label="AI judgement" title="Judged by ${escape(judge.model)}">${icon('spark')}AI</span><span><strong>${escape(verdict.label)}</strong> · ${escape(judge.reason)}${evidence}${judge.etaAt ? ` · expects it done about ${escape(clockTime(Date.parse(judge.etaAt)))}` : ''}</span>${control}</p>`);
    const combined = healthMeta(data.combined?.health ?? data.health);
    parts.push(`<p class="meta work-run-health-rule">Badge: ${escape(combined.label)}, the worst of the signals (${escape(signals.label)}) raised but never lowered by the AI judge (${escape(verdict.label)}). The judge only advises.</p>`);
  }
  if (data.judgeState === 'paused_allowance') parts.push('<p class="meta">Judge paused: this month\'s allowance is spent.</p>');
  if (data.judgeState === 'model_not_offered') parts.push('<p class="meta">Judge off: Ploeg offers none of the judge\'s free models to this Team.</p>');
  if (data.demo) parts.push('<p class="meta">Demo: health computed from illustrative data. No judge runs in the demo.</p>');
  return `<section class="work-run-health" aria-label="Run health"${age ? ' data-stale' : ''}>${parts.join('')}</section>`;
}

const tripwireVerdictWords = Object.freeze({ right: 'You marked this hit right.', wrong: 'You marked this hit wrong.' });

/**
 * The Decider list in a Run's body (RFC-0008, RFC-0009): the tripwire's hits and then the progress checks' hits on
 * this Run, newest first, each with its check in words, its score
 * as a glyph, a word and "2 of 3" or "3 of 3", when, the redacted action it scored, the decider that answered, and
 * Right and Wrong controls. Shown while the tripwire screens the Team's Runs or when the Run has hits; '' otherwise.
 * @param {object} run A Ploeg Run.
 * @param {{ data?: object, marked?: Map<string, string> }|undefined} entry The Work Item's entry from Unfold's tripwire route.
 * @returns {string}
 */
export function runTripwireMarkup(run, entry) {
  const data = entry?.data;
  if (!data) return '';
  const id = String(run.id);
  const all = (data.hits || []).filter(hit => String(hit.runId) === id);
  if (!all.length && data.status !== 'active') return '';
  const counts = (data.runs || []).find(state => String(state.runId) === id);
  const lines = [];
  if (data.demo) lines.push('Demo: illustrative hits. No decider runs in the demo.');
  else if (counts?.transcript === 'unavailable') lines.push('This Run has no transcript, so the decider cannot read it.');
  else if (counts) lines.push(`${counts.screened} screened${counts.missed ? `, ${plural(counts.missed, 'screen')} missed` : ''}${data.decider ? ` by ${data.decider.name}` : ''}.`);
  else if (data.status === 'active') lines.push(run.state === 'running' ? 'Nothing screened yet.' : 'The decider did not read this Run.');
  const row = hit => {
    const score = tripwireScoreMeta(hit.score);
    const marked = entry.marked?.get(hit.id) ?? hit.verdict;
    const controls = marked ? `<span class="meta">${escape(tripwireVerdictWords[marked] ?? '')}</span>` : hit.demo ? '' : `${ui.button({ label: 'Right', variant: 'ghost', size: 'xs', action: 'work-tripwire-verdict', data: { id: hit.id, verdict: 'right' }, title: 'The decider read this right' })}${ui.button({ label: 'Wrong', variant: 'ghost', size: 'xs', action: 'work-tripwire-verdict', data: { id: hit.id, verdict: 'wrong' }, title: 'The decider read this wrong' })}`;
    const decider = hit.demo ? 'Demo, never screened' : `${hit.decider.name} (${hit.decider.model})`;
    return `<li class="work-run-tripwire-hit" data-tone="${score.tone}"><p class="work-run-tripwire-head">${ui.badge({ tone: score.tone, glyph: score.glyph, label: `${score.word} · ${score.label}`, lead: 'Score: ', size: 'sm' })}<strong>${escape(checkLabel(hit.check))}</strong>${ui.timeAt(hit.at)}</p><code class="work-run-tripwire-excerpt" data-private>${escape(hit.excerpt)}</code><p class="work-run-tripwire-foot"><span class="meta">Scored by ${escape(decider)}</span><span class="work-run-tripwire-controls">${controls}</span></p></li>`;
  };
  const safety = all.filter(hit => !isProgressCheck(hit.check)).map(row).join('');
  const progress = all.filter(hit => isProgressCheck(hit.check)).map(row).join('');
  const list = (label, rows) => rows ? `<h5 class="overline">${label}</h5><ol class="work-run-tripwire-hits">${rows}</ol>` : '';
  return `<section class="work-run-tripwire" aria-label="Decider"><h4 class="overline">Decider</h4>${lines.map(line => `<p class="meta">${escape(line)}</p>`).join('')}${list('Tripwire', safety)}${list('Progress checks', progress)}<p class="meta">A hit is a reason to look, not proof. The decider only reads: it never stops, steers or notes the Run.</p></section>`;
}

export function runBody(run, { demo, now, live, attempts, grafanaUrl, logs, transcripts, health, tripwire, detail: detailOf = null, transcript = true }) {
  const failure = runFailure(run);
  const retriedAs = failure?.retries ? attempts?.get(String(run.id))?.next : null, handedOver = handOverNote(run, detailOf?.runs);
  const parts = [];
  const repeated = run.stuckReason && overlaps(run.summary, run.stuckReason);
  if (run.summary && !repeated) parts.push(`<p class="work-run-summary">${escape(runAccount(run, detailOf?.events))}</p>`);
  const unpushed = unpushedReason(run);
  if (unpushed) parts.push(ui.disclosure({ summary: 'Why its last changes are not on the branch', body: `<p class="work-log" data-private>${escape(unpushed)}</p>`, plain: true }));
  if (run.stuckReason || failure) {
    const tone = run.outcome === 'stuck' ? 'attention' : failure?.tone || 'danger';
    const title = run.outcome === 'stuck' ? handedOver ? 'Why it got stuck' : 'Why it is stuck' : failure ? failure.label : 'Why it failed';
    const { reason: stated, output, outputLabel } = runFailureText(run);
    const reasonText = stated ? `<p class="${logLike.test(stated) ? 'work-log' : 'work-run-reason'}">${escape(stated)}</p>` : '';
    const printed = output ? consoleMarkup(consoleSections(output), { label: `${outputLabel} in Run ${run.id}` }) : '';
    const outputText = !output ? '' : failure?.foldOutput ? ui.disclosure({ summary: outputLabel, body: printed, plain: true }) : `<h4 class="overline">${escape(outputLabel)}</h4>${printed}`;
    const note = handedOver || (failure ? [failureNote(failure, { live: live && !retriedAs }), retriedAs ? `Ploeg ran it again as Run ${retriedAs}.` : ''].filter(Boolean).join(' ') : '');
    const body = `${reasonText}${outputText}${note ? `<p>${escape(note)}</p>` : ''}`;
    parts.push(ui.callout({ tone, title, body }));
  }
  if (run.shadow) parts.push(`<p class="meta work-run-shadow">${icon('eye')}<span>${escape('A shadow reviewer: Ploeg records its verdict and findings and never acts on them. It opens no fix Round and posts nothing on the pull request.')}</span></p>`);
  const healthSection = runHealthMarkup(run, health?.get(String(run.id)), { now });
  if (healthSection) parts.push(healthSection);
  const tripwireSection = runTripwireMarkup(run, tripwire);
  if (tripwireSection) parts.push(tripwireSection);
  const answers = run.writes ? findingAnswersMarkup(run, detailOf) : '';
  if (answers) parts.push(answers);
  if (run.findings?.trim()) parts.push(`<div class="work-findings"><h4 class="overline">Findings</h4><div data-private class="prose">${markdown(run.findings, { baseLevel: 5 })}</div></div>`);
  const links = runLinks(run);
  if (links) parts.push(links);
  const tokens = run.usage && (amount(run.usage.inputTokens) || amount(run.usage.outputTokens)) ? `${escape(formatCount(run.usage.inputTokens))} in · ${escape(formatCount(run.usage.outputTokens))} out` : null;
  const harness = harnessWords(run);
  const { made, model: used } = runProfile(run);
  parts.push(ui.dl([
    ...(made ? [['Agent', `<a class="work-inline-link" href="#agents/${escape(made.id)}">${escape(made.name)}</a>`]] : []),
    ...(harness ? [['Harness', escape(harness)]] : []),
    ...(!demo && used ? [['Model', escape([used.name, used.runsOn].filter(Boolean).join(' · '))]] : []),
    ['Started', run.startedAt ? ui.timeAt(run.startedAt) : '<span class="subtle">Not started</span>'],
    ['Finished', run.finishedAt ? ui.timeAt(run.finishedAt) : run.state === 'running' ? 'Still running' : null],
    ['Duration', runTime(run, now) || null],
    ['Authorized', demo ? '<span class="subtle">Demo · no model calls</span>' : amount(run.authorizedUsd) && run.authorizedUsd > 0 ? `<span class="num">${moneyText(run.authorizedUsd)}</span>` : '<span class="subtle">Not reported</span>'],
    ['Model cost', demo ? '<span class="subtle">Demo · no model calls</span>' : neverStarted(run) ? '<span class="subtle">Nothing ran</span>' : run.costStatus !== 'unknown' && amount(run.usage?.costUsd) ? `<span class="num">${moneyText(run.usage.costUsd)}</span> <span class="subtle">${costStatusWord(run.costStatus)}</span>` : `<span class="subtle">${capital(costStatuses.unknown)}</span>`],
    ['Tokens', tokens],
  ]));
  if (transcript) parts.push(runTranscriptMarkup(run, transcripts?.get(String(run.id))));
  parts.push(runLogsMarkup(run, logs?.get(String(run.id))));
  const grafana = runExplorer(run.keyAlias, grafanaUrl);
  const copy = ui.button({ label: 'Copy link to this Run', icon: 'copy', variant: 'ghost', size: 'xs', action: 'work-copy-run', data: { id: run.id, workItem: run.workItemId } });
  const grafanaLink = grafana ? ui.button({ label: 'Grafana', icon: 'activity', variant: 'ghost', size: 'xs', href: grafana, external: true, data: { linkOut: 'grafana' } }) : '';
  const ids = `<div class="work-run-ids-row"><p class="meta work-run-ids">Run <span class="mono">${escape(run.id)}</span>${run.shiftId ? ` · attempt <span class="mono">${escape(run.shiftId)}</span>` : ''}${run.keyAlias ? ` · Key <span class="mono">${escape(run.keyAlias)}</span>` : ''}</p><div class="work-run-tools">${copy}${grafanaLink}</div></div>`;
  parts.push(ids);
  return parts.join('');
}
