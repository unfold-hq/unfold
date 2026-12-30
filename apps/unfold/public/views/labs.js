import { state, onForget, disconnect } from '../core/state.js';
import { api } from '../core/api.js';
import { escape, notify, announce } from '../core/dom.js';
import { badge, button, callout, card, controlRow, dl, emptyState, field, fieldset, form, note, openRow, row, rows, segmented, stack, timeAt, toggle } from '../components/index.js';
import { useFlagValues } from '../core/flags.js';
import { failureOf } from '../core/failure.js';
import { administers, notReadYet, renderSettings } from './settings-page.js';

const view = { labs: null, admin: null, error: null, adminError: null, busy: '' };
onForget(() => Object.assign(view, { labs: null, admin: null, error: null, adminError: null, busy: '' }));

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
  const control = segmented({ label: `${entry.title}: your choice`, action: 'labs-choice', items: [['default', 'Default'], ['on', 'On'], ['off', 'Off']].map(([choice, label]) => ({ id: `${entry.key}|${choice}`, label, selected: entry.choice === choice })) });
  const expiry = entry.expires ? ` Planned to become permanent or be removed by ${entry.expires}.` : '';
  return controlRow({ label: entry.title, hint: `${entry.description}${expiry}`, control, extra: `<p class="meta">${escape(`${valueText(entry.value)} for you · ${why(entry)}`)}</p>` });
}

function labsCard() {
  if (!view.labs) return notReadYet({ error: view.error, title: 'Could not read Labs', retry: 'labs-retry' });
  const empty = emptyState({ icon: 'spark', title: 'Nothing in Labs right now', body: 'When a new feature is ready to try, it appears here first.', compact: true });
  return card({ id: 'labs', title: 'To try now', subtitle: 'Try features before everyone gets them. Your choice applies to you on every device and wins over the default.', flush: true, body: rows(view.labs.labs.map(labsRow), { emptyHtml: empty }) });
}

const choiceOf = override => !override ? 'none' : override.teams?.length ? 'teams' : override.variant;
const flagId = flag => `flag-${flag.key.replace(/[^a-z0-9]/g, '-')}`;

function overrideForm(flag) {
  const id = flagId(flag);
  const teams = [...new Set([...view.admin.teams, ...(flag.override?.teams ?? [])])];
  const reach = [{ value: 'none', label: 'Follow the settings' }, { value: 'on', label: 'On for everyone' }, ...(teams.length ? [{ value: 'teams', label: 'On for the Teams below' }] : []), { value: 'off', label: 'Off for everyone' }];
  const picker = teams.length ? fieldset({ id: `${id}-teams`, legend: 'Teams', hidden: choiceOf(flag.override) !== 'teams', body: teams.map(team => toggle({ id: `${id}-team-${team}`, name: `team.${team}`, label: team, kind: 'checkbox', checked: Boolean(flag.override?.teams?.includes(team)) })) }) : '';
  return form({ name: 'flag-override', data: { key: flag.key }, fields: [
    field({ id: `${id}-choice`, name: 'choice', label: 'Who gets it', type: 'select', options: reach, value: choiceOf(flag.override), width: 'md', data: teams.length ? { showsTeams: `${id}-teams` } : undefined }),
    picker,
    field({ id: `${id}-reason`, name: 'reason', label: 'Reason', maxlength: 300, autocomplete: 'off', value: flag.override?.reason ?? '', hint: 'Needed unless the flag follows the settings; recorded in the audit trail. A choice here wins over the settings.' }),
  ], actions: button({ type: 'submit', label: 'Save', size: 'sm', busy: view.busy === flag.key }) });
}

function flagRow(flag) {
  const { metadata, evaluation } = flag;
  const marks = [flag.expired ? badge({ label: 'Past its removal date', tone: 'danger', size: 'sm' }) : '', flag.settled && metadata.kind === 'release' ? badge({ label: `Serves only ${flag.settled}: ready to remove?`, tone: 'attention', size: 'sm' }) : ''];
  const facts = dl([
    ['Name', `<code>${escape(flag.key)}</code>`],
    ['Kind', escape(kindWords[metadata.kind] || metadata.kind)],
    ['Owner', escape(metadata.owner)],
    ['Remove by', escape(metadata.expires || 'No date')],
    ['Rule from', escape(sourceWords[flag.source] ?? flag.source)],
    ['For you', escape(`${valueText(evaluation.value)} (${reasonWords[evaluation.reason] || evaluation.reason})`)],
    ['Asked since start', escape(Object.entries(flag.evaluations).map(([variant, count]) => `${variant} ${count}`).join(' · ') || 'Not yet')],
  ], { rows: true });
  const who = flag.override ? `${reachText(flag.override)}, by ${flag.override.by}` : 'Follows the settings';
  return openRow({ id: flagId(flag), title: metadata.title, text: who, badge: marks.join(''), body: stack([facts, overrideForm(flag)], { gap: 'lg' }) });
}

function auditRow(entry) {
  const key = `<code>${escape(entry.flagKey)}</code>`;
  const words = { override_set: `turned ${key} ${escape(entry.variant)}`, override_cleared: `let ${key} follow the settings again`, rollout_set: `saved the rollout of ${key}`, rollout_cleared: `removed the rollout of ${key}`, segment_set: `saved ${key}`, segment_deleted: `deleted ${key}` };
  return row({ textHtml: `${escape(entry.actor)} ${words[entry.action] ?? escape(entry.action)}${entry.reason ? `: “${escape(entry.reason)}”` : ''}`, meta: timeAt(entry.at) });
}

function flagFileNote({ file } = {}) {
  if (!file?.file) return note({ icon: 'file', text: 'No flag file is mounted.' });
  if (file.error) return callout({ tone: 'danger', title: 'The last change of the flag file was rejected', body: `<p>The rules from before stay. <code>${escape(file.file)}</code>: ${escape(file.error)}</p>` });
  return note({ icon: 'file', html: `Watching <code>${escape(file.file)}</code> every 5 seconds.` });
}

function adminCards() {
  if (!administers()) return [];
  if (!view.admin) return [notReadYet({ error: view.adminError, title: 'Could not read the feature flags', retry: 'labs-retry' })];
  return [
    card({ id: 'flags', title: 'All feature flags', count: view.admin.flags.length, subtitle: 'Administrators only. Turn a flag on or off for everyone, or on for some Teams. Until you do, it follows the settings of this installation.', flush: true, body: rows(view.admin.flags.map(flagRow), { empty: 'This version has no feature flags.' }) }),
    flagFileNote(view.admin),
    card({ id: 'flag-audit', title: 'Who changed a flag', flush: true, body: rows(view.admin.audit.map(auditRow), { empty: 'Nothing has changed yet.', ordered: true }) }),
  ];
}

function renderLabs() {
  const kept = note({ icon: 'spark', text: 'A Labs feature can change or disappear. Your choice is stored on the server for your account.' });
  renderSettings([labsCard(), kept, ...adminCards()], { title: 'Labs', subtitle: 'Features you can try early, and for administrators every feature flag.' });
}

async function loadAdmin() {
  if (!administers()) return;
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
  changes: { '[data-shows-teams]': control => { document.getElementById(control.dataset.showsTeams).hidden = control.value !== 'teams'; } },
};
