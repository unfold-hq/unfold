import { state, onForget, disconnect } from '../core/state.js';
import { api } from '../core/api.js';
import { escape, renderHtml, notify, announce } from '../core/dom.js';
import { badge, button, disclosure, emptyState, segmented, skeleton, timeAt } from '../core/ui.js';
import { useFlagValues } from '../core/flags.js';
import { icon } from '../core/icons.js';
import { failureCallout, failureOf } from '../core/failure.js';
import { shell } from '../shell.js';

const view = { labs: null, admin: null, error: null, adminError: null, busy: '' };
onForget(() => Object.assign(view, { labs: null, admin: null, error: null, adminError: null, busy: '' }));

const isAdmin = () => state.bootstrap?.user?.role === 'admin';
const kindWords = { release: 'New', ops: 'Operations', permission: 'Permission' };
const reasonWords = { STATIC: 'Set for everyone', DEFAULT: 'The default', TARGETING_MATCH: 'Chosen by its rules', DISABLED: 'Switched off for everyone', ERROR: 'Could not be evaluated; using the default' };
const sourceWords = { code: 'the code', config: 'the configuration file', file: 'the flag file (Git)', override: 'a choice made here' };

/** A flag value in words: On or Off. */
export function valueText(value) { return value === true ? 'On' : 'Off'; }

/** Whom an administrator's choice reaches, in words. */
export function reachText(override) {
  const value = override.variant === 'on' ? 'On' : override.variant === 'off' ? 'Off' : override.variant;
  return `${value} for ${override.teams?.length ? `${override.teams.length === 1 ? 'Team' : 'Teams'} ${override.teams.join(', ')}` : 'everyone'}`;
}

function why(entry) {
  if (entry.choice !== 'default') return `Your choice: ${entry.choice === 'on' ? 'on' : 'off'}`;
  return reasonWords[entry.reason] || entry.reason;
}

function labsRow(entry) {
  const choice = segmented({ label: `${entry.title}: your choice`, action: 'labs-choice', items: [
    { id: `${entry.key}|default`, label: 'Default', selected: entry.choice === 'default' },
    { id: `${entry.key}|on`, label: 'On', selected: entry.choice === 'on' },
    { id: `${entry.key}|off`, label: 'Off', selected: entry.choice === 'off' },
  ] });
  const now = `${valueText(entry.value)} for you · ${why(entry)}`;
  const expiry = entry.expires ? ` Planned to become permanent or be removed by ${entry.expires}.` : '';
  return `<div class="settings-row labs-row"><div class="settings-row-text"><p class="settings-row-label">${escape(entry.title)} ${badge({ label: kindWords[entry.kind] || entry.kind, size: 'sm', tone: 'neutral' })}</p><p class="settings-row-hint">${escape(entry.description)}${escape(expiry)}</p><p class="meta labs-now"><span class="num">${escape(now)}</span></p></div><div class="settings-row-controls">${choice}</div></div>`;
}

function labsCard() {
  let body;
  if (view.error && !view.labs) body = failureCallout({ title: 'Could not read Labs', failure: view.error, action: 'labs-retry' });
  else if (!view.labs) body = skeleton({ rows: 2 });
  else if (!view.labs.labs.length) body = emptyState({ icon: 'spark', title: 'Nothing in Labs right now', body: 'When a new feature is ready to try, it appears here first.', compact: true });
  else body = `<div class="settings-rows">${view.labs.labs.map(labsRow).join('')}</div>`;
  return `<section class="card settings-card" aria-labelledby="labs-title"><header class="card-header"><div class="card-heading"><h2 class="card-title" id="labs-title">Labs</h2><p class="card-subtitle">Try features before everyone gets them. Your choice applies to you on every device and wins over the default.</p></div></header><div class="card-body">${body}</div></section>`;
}

const option = (value, label, selected) => `<option value="${escape(value)}"${selected ? ' selected' : ''}>${escape(label)}</option>`;

const choiceOf = override => !override ? 'none' : override.teams?.length ? 'teams' : override.variant;

function overrideForm(flag) {
  const id = `flag-${flag.key.replace(/[^a-z0-9]/g, '-')}`;
  const chosen = choiceOf(flag.override);
  const teams = [...new Set([...view.admin.teams, ...(flag.override?.teams ?? [])])];
  const options = [option('none', 'Follow the settings', chosen === 'none'), option('on', 'On for everyone', chosen === 'on'), ...(teams.length ? [option('teams', 'On for the Teams below', chosen === 'teams')] : []), option('off', 'Off for everyone', chosen === 'off')].join('');
  const picker = teams.length ? `<fieldset class="flag-teams"><legend>Teams</legend>${teams.map(team => `<label class="flag-check"><input type="checkbox" name="team.${escape(team)}"${flag.override?.teams?.includes(team) ? ' checked' : ''}><span>${escape(team)}</span></label>`).join('')}</fieldset>` : '';
  return `<form class="flag-override" data-form="flag-override" data-key="${escape(flag.key)}"><div class="field"><label class="field-label" for="${id}-choice">Who gets it</label><select id="${id}-choice" name="choice">${options}</select></div>${picker}<div class="field"><label class="field-label" for="${id}-reason">Reason</label><input id="${id}-reason" name="reason" type="text" maxlength="300" autocomplete="off" value="${escape(flag.override?.reason ?? '')}" aria-describedby="${id}-reason-hint"><p class="field-hint" id="${id}-reason-hint">Needed unless the flag follows the settings; recorded in the audit trail. A choice here wins over the settings.</p></div>${button({ type: 'submit', label: 'Save', variant: 'secondary', size: 'sm', busy: view.busy === flag.key })}</form>`;
}

function flagCard(flag) {
  const facts = [
    `${kindWords[flag.metadata.kind] || flag.metadata.kind} · owner ${flag.metadata.owner}`,
    flag.metadata.expires ? `remove by ${flag.metadata.expires}` : 'no removal date',
    `rule from ${sourceWords[flag.source] ?? flag.source}`,
    `${valueText(flag.evaluation.value)} for you (${reasonWords[flag.evaluation.reason] || flag.evaluation.reason})`,
    `evaluations since start: ${Object.entries(flag.evaluations).map(([variant, count]) => `${variant} ${count}`).join(' · ') || 'none yet'}`,
  ];
  const marks = [flag.expired ? badge({ label: 'Past its removal date', tone: 'danger', size: 'sm' }) : '', flag.settled && flag.metadata.kind === 'release' ? badge({ label: `Serves only ${flag.settled}: ready to remove?`, tone: 'attention', size: 'sm' }) : '', flag.override ? badge({ label: reachText(flag.override), tone: 'attention', size: 'sm' }) : ''].filter(Boolean).join(' ');
  return `<article class="flag-card" aria-labelledby="flag-${escape(flag.key.replace(/[^a-z0-9]/g, '-'))}-title"><header><h3 class="flag-card-title" id="flag-${escape(flag.key.replace(/[^a-z0-9]/g, '-'))}-title">${escape(flag.metadata.title)} <code>${escape(flag.key)}</code></h3>${marks ? `<p>${marks}</p>` : ''}</header><ul class="flag-facts meta">${facts.map(fact => `<li>${escape(fact)}</li>`).join('')}</ul>${disclosure({ summary: flag.override ? `${reachText(flag.override)}, by ${flag.override.by}` : 'Change who gets it', body: overrideForm(flag) })}</article>`;
}

function auditLine(entry) {
  const words = { override_set: `turned <code>${escape(entry.flagKey)}</code> ${escape(entry.variant)}`, override_cleared: `let <code>${escape(entry.flagKey)}</code> follow the settings again`, rollout_set: `saved the rollout of <code>${escape(entry.flagKey)}</code>`, rollout_cleared: `removed the rollout of <code>${escape(entry.flagKey)}</code>`, segment_set: `saved <code>${escape(entry.flagKey)}</code>`, segment_deleted: `deleted <code>${escape(entry.flagKey)}</code>` };
  return `<li><span class="num">${timeAt(entry.at)}</span> · ${escape(entry.actor)} ${words[entry.action] ?? escape(entry.action)}${entry.reason ? `: “${escape(entry.reason)}”` : ''}</li>`;
}

function adminCards() {
  if (!isAdmin()) return '';
  if (view.adminError && !view.admin) return `<section class="card settings-card"><div class="card-body">${failureCallout({ title: 'Could not read the feature flags', failure: view.adminError, action: 'labs-retry' })}</div></section>`;
  if (!view.admin) return `<section class="card settings-card"><div class="card-body">${skeleton({ rows: 3 })}</div></section>`;
  const file = view.admin.file?.file ? `Watching <code>${escape(view.admin.file.file)}</code> every 5 seconds${view.admin.file.error ? `. The last change was rejected and the previous rules stay: ${escape(view.admin.file.error)}` : '.'}` : 'No flag file is mounted.';
  const where = `<div class="flag-sources meta"><p>${icon('file')}<span>${file}</span></p></div>`;
  const flags = view.admin.flags.length ? view.admin.flags.map(flagCard).join('') : '<p class="meta">This version has no feature flags.</p>';
  const audit = view.admin.audit.length ? `<ol class="flag-audit">${view.admin.audit.map(auditLine).join('')}</ol>` : '<p class="meta">Nothing has changed yet.</p>';
  return `<section class="card settings-card" aria-labelledby="flags-title"><header class="card-header"><div class="card-heading"><h2 class="card-title" id="flags-title">All feature flags</h2><p class="card-subtitle">Administrators only. Turn a flag on or off for everyone, or on for some Teams. Until you do, it follows the settings of this installation.</p></div></header><div class="card-body">${where}<div class="flag-cards">${flags}</div><h3 class="overline flag-audit-title">Audit trail</h3>${audit}</div></section>`;
}

function renderLabs() {
  const note = `<p class="settings-footnote">${icon('spark')}<span>A Labs feature can change or disappear. Your choice is stored on the server for your account.</span></p>`;
  renderHtml(shell(`<div class="settings-page">${labsCard()}${adminCards()}${note}</div>`, { title: 'Labs', subtitle: 'Features you can try early, and for administrators every feature flag.' }));
}

async function loadAdmin() {
  if (!isAdmin()) return;
  try { view.admin = await api('/api/admin/flags'); view.adminError = null; }
  catch (error) { if (error.status !== 401) view.adminError = failureOf(error); }
}

async function enterLabs() {
  disconnect(); state.session = null; state.view = 'labs';
  view.error = null; view.adminError = null;
  renderLabs();
  const [labs] = await Promise.allSettled([api('/api/flags'), loadAdmin()]);
  if (labs.status === 'fulfilled') { view.labs = labs.value; useFlagValues(labs.value.values); }
  else if (labs.reason.status !== 401) view.error = failureOf(labs.reason);
  if (state.view === 'labs') renderLabs();
}

async function refreshLabs() {
  view.labs = await api('/api/flags');
  useFlagValues(view.labs.values);
}

async function choose(element) {
  const [key, choice] = String(element.dataset.id).split('|');
  view.labs = await api(`/api/flags/${encodeURIComponent(key)}/choice`, { method: 'PUT', body: JSON.stringify({ choice }) });
  useFlagValues(view.labs.values);
  await loadAdmin();
  renderLabs();
  const entry = view.labs.labs.find(item => item.key === key);
  announce(entry ? `${entry.title}: ${valueText(entry.value).toLowerCase()} for you` : 'Saved');
}

/** Reads the form of one flag into the request that saves it: a variant for everyone, on for the ticked Teams, or none. */
export function overrideFrom(data) {
  const reason = String(data.reason ?? '');
  if (data.choice === 'none') return { variant: null, reason };
  if (data.choice !== 'teams') return { variant: data.choice, reason };
  return { variant: 'on', teams: Object.keys(data).filter(name => name.startsWith('team.')).map(name => name.slice('team.'.length)), reason };
}

async function saveOverride(data, form) {
  const key = form.dataset.key;
  const change = overrideFrom(data);
  view.busy = key;
  renderLabs();
  try {
    view.admin = await api(`/api/admin/flags/${encodeURIComponent(key)}/override`, { method: 'PUT', body: JSON.stringify(change) });
    await refreshLabs();
    notify(change.variant ? `${key} is ${change.variant} for ${change.teams ? change.teams.join(', ') : 'everyone'}.` : `${key} follows the settings again.`);
  } finally {
    view.busy = '';
    if (state.view === 'labs') renderLabs();
  }
}

/** Labs (`#settings/labs`): the person's opt-in and opt-out choices for Labs flags and, for administrators, every feature flag with its rule, source, who gets it and the audit trail. */
export default {
  id: 'labs',
  match: hash => hash === 'settings/labs' ? {} : null,
  enter: enterLabs,
  render: renderLabs,
  actions: { 'labs-retry': enterLabs, 'labs-choice': choose },
  forms: { 'flag-override': saveOverride },
};
