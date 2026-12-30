import { state, onForget, disconnect } from '../core/state.js';
import { api } from '../core/api.js';
import { $, escape, renderHtml, notify } from '../core/dom.js';
import { badge, button, callout, skeleton } from '../core/ui.js';
import { count, date, dateTime, dayLabel, plural, time } from '../core/format.js';
import { icon } from '../core/icons.js';
import { failureCallout, failureOf } from '../core/failure.js';
import { shell } from '../shell.js';
import { confirmAction } from './dialogs.js';

const fresh = () => ({ data: null, error: null, asked: '' });
const view = fresh();
onForget(() => Object.assign(view, fresh()));

const roleLabels = { admin: 'Administrator', operator: 'Operator', viewer: 'Viewer' };
const isAdmin = () => state.bootstrap?.user?.role === 'admin';
const listed = names => names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? '';

function until(value, now) {
  const day = dayLabel(value, now);
  return `${day === 'Today' ? '' : `${day.toLowerCase()} `}${time(value)}`;
}

/** What one account has open now, as one sentence: its sign-ins and the channels its notices go to, or since when it is off. */
export function personLine(person, now = Date.now()) {
  if (person.off) return `Off since ${dateTime(new Date(person.off.at))}, by ${person.off.by === 'administrator' ? 'an administrator' : 'the identity provider'}. Nobody can sign in with it.`;
  const { browsers, editors } = person.signedIn;
  const places = [browsers ? plural(browsers, 'browser') : '', editors ? plural(editors, 'editor') : ''].filter(Boolean);
  const signedIn = places.length ? `Signed in: ${listed(places)}${browsers ? `, ${browsers > 1 ? 'the last browser' : 'the browser'} until ${until(person.signedIn.until, now)}` : ''}.` : 'Not signed in now.';
  return `${signedIn} ${person.notices.length ? `Gets notices in ${listed(person.notices)}.` : 'Gets no notices.'}`;
}

/** What to do when somebody leaves, for an installation whose identity provider does or does not say so. */
export function leavingCallout({ leaving, sessionHours }) {
  if (leaving === 'provider') return callout({ tone: 'neutral', title: 'Somebody leaves? Turn them off at your identity provider', body: '<p>It tells Unfold at once, and the account here turns off by itself.</p>' });
  if (leaving === 'here') return callout({ tone: 'neutral', title: 'Somebody leaves? Turn their account off here', body: '<p>Every sign-in ends at once and their notices stop. What they made stays.</p>' });
  return callout({ tone: 'neutral', title: 'Somebody leaves? Turn them off in two places', body: `<p>First at your identity provider, so they cannot sign in anywhere. Then here: your identity provider does not tell Unfold, so a browser that is signed in keeps working for up to ${escape(plural(sessionHours, 'hour'))}, an editor for longer, and notices do not stop.</p>`, actions: button({ label: 'Set up SCIM', size: 'sm', href: '#settings/scim' }) });
}

function personRow(person) {
  const marks = [badge({ tone: 'neutral', label: roleLabels[person.role] ?? person.role, size: 'sm' }), person.you ? badge({ tone: 'neutral', label: 'You', size: 'sm' }) : '', person.off ? badge({ tone: 'danger', label: 'Off', size: 'sm' }) : ''].filter(Boolean).join(' ');
  const change = person.you ? ''
    : !person.off ? button({ label: 'Turn off', size: 'sm', variant: 'danger-ghost', action: 'person-off', data: { id: person.id }, ariaLabel: `Turn off ${person.name}` })
    : person.off.by === 'administrator' ? button({ label: 'Turn on', size: 'sm', action: 'person-on', data: { id: person.id }, ariaLabel: `Turn on ${person.name}` }) : '';
  return `<li class="settings-item"><span class="settings-item-icon" aria-hidden="true">${icon('user')}</span><div class="settings-item-main"><p class="settings-item-title">${escape(person.name)} ${marks}</p><p class="settings-item-text">${escape(personLine(person))}</p>${change ? `<div class="settings-item-meta">${change}</div>` : ''}</div></li>`;
}

function removal(person) {
  if (person.removed) return { hint: 'Unfold no longer knows who this was. The copy shows what is left.' };
  if (!person.off) return { hint: `To remove ${person.name}, turn the account off first.` };
  return { hint: 'Removing them cannot be undone. What agents made for them stays, without their name.', button: button({ label: 'Remove them', size: 'sm', variant: 'danger-ghost', icon: 'trash', action: 'person-remove', data: { id: person.id }, ariaLabel: `Remove ${person.name} from Unfold` }) };
}

/** The card for a person who asks what Unfold keeps about them: a copy of it, and removing them once they left. */
function askedCard(people, asked) {
  const person = people.find(entry => entry.id === asked) ?? people.find(entry => entry.off && !entry.removed) ?? people[0];
  if (!person) return '';
  const { hint, button: remove = '' } = removal(person);
  const options = people.map(entry => `<option value="${escape(entry.id)}"${entry.id === person.id ? ' selected' : ''}>${escape(entry.name)}</option>`).join('');
  return `<section class="card settings-card" aria-labelledby="people-asked-title"><header class="card-header"><div class="card-heading"><h2 class="card-title" id="people-asked-title">Somebody asks what you keep about them</h2><p class="card-subtitle">Give them a copy of everything in Unfold that names them, or remove them after they left.</p></div></header><div class="card-body settings-form"><div class="field"><label class="field-label" for="people-asked">Person</label><select id="people-asked">${options}</select><p class="field-hint">${escape(hint)}</p></div><div class="settings-item-meta"><a class="button secondary sm" href="/api/admin/people/${encodeURIComponent(person.id)}/data" download aria-label="${escape(`Download the copy for ${person.name}`)}">${icon('download')}<span>Download their copy</span></a>${remove}</div></div></section>`;
}

/** The whole page for what `GET /api/admin/people` answered; `asked` is the person chosen under "Somebody asks what you keep about them". */
export function peopleContent(data, asked = '') {
  const on = data.people.filter(person => !person.off);
  const off = data.people.filter(person => person.off);
  const unheard = data.alerted === 0 ? callout({ tone: 'attention', title: 'No administrator hears when the platform stops', body: '<p>Nobody whose account is on chose that notice. An outage then shows only to somebody who has Unfold open.</p>', actions: button({ label: 'Choose your notices', size: 'sm', href: '#settings/notifications' }) }) : '';
  const card = (id, title, subtitle, people) => people.length ? `<section class="card settings-card" aria-labelledby="${id}"><header class="card-header"><div class="card-heading"><h2 class="card-title" id="${id}">${escape(title)} <span class="num meta">${escape(count(people.length))}</span></h2><p class="card-subtitle">${escape(subtitle)}</p></div></header><ul class="settings-items">${people.map(personRow).join('')}</ul></section>` : '';
  return `${unheard}${leavingCallout(data)}${card('people-on', 'Can sign in', 'Everybody who signed in at least once or got an account.', on)}${card('people-off', 'Turned off', 'What they made stays, and nobody can sign in as them.', off)}${askedCard(data.people, asked)}`;
}

function content() {
  if (!isAdmin()) return callout({ tone: 'neutral', title: 'Administrators manage people', body: '<p>Ask an administrator to turn an account on or off.</p>' });
  if (view.error && !view.data) return failureCallout({ title: 'Could not read the people of this Unfold', failure: view.error, action: 'people-retry' });
  if (!view.data) return `<div aria-busy="true">${skeleton({ rows: 3 })}</div>`;
  return peopleContent(view.data, view.asked);
}

function render() {
  renderHtml(shell(`<div class="settings-page">${content()}</div>`, { title: 'People', subtitle: 'Who can use this Unfold, and what stops when somebody leaves.' }));
}

async function load() {
  view.error = null;
  try { view.data = await api('/api/admin/people'); }
  catch (error) { if (error.status !== 401) view.error = failureOf(error); }
  if (state.view === 'people') render();
}

async function enter() {
  disconnect(); state.session = null; state.view = 'people';
  render();
  if (isAdmin()) await load();
}

const named = id => view.data?.people.find(person => person.id === id);

async function setAccess(id, on) {
  const { person } = await api(`/api/admin/people/${encodeURIComponent(id)}/access`, { method: 'PUT', body: JSON.stringify({ on }) });
  notify(on ? `${person.name} can sign in again.` : `${person.name} is off. Every sign-in has ended.`);
  await load();
}

async function remove(id) {
  const before = named(id)?.name;
  const { person, auditUntil } = await api(`/api/admin/people/${encodeURIComponent(id)}/data`, { method: 'DELETE' });
  notify(`${before} is now “${person.name}” in Unfold.${auditUntil ? ` The audit trail names them until ${date(auditUntil)}.` : ''}`);
  await load();
}

/** What removing a person deletes, changes and leaves, for the dialog that asks to confirm it. */
export const removalConsequences = auditDays => [
  'Gone: their settings, notices, chats with Unfold, cards and linked accounts.',
  'Stays under the name “Removed person”: work, spend and who decided what.',
  `Stays with their name until it is ${plural(auditDays, 'day')} old: the audit trail, which proves that nobody changed it.`,
  'Not touched: what people typed in tasks and messages, your forge, your task tracker, your logs and your backups.',
];

/** People (`#settings/people`, administrators): who can get in, where they are signed in and who gets notices, and turning an account off when somebody leaves. */
export default {
  id: 'people',
  match: hash => hash === 'settings/people' ? {} : null,
  enter,
  render,
  actions: {
    'people-retry': () => { view.error = null; render(); return load(); },
    'person-off': control => confirmAction(`Turn off ${named(control.dataset.id)?.name ?? 'this account'}?`, 'Every browser and editor that is signed in stops at once, and so do the notices. Work they handed to the agents goes on. You can turn the account on again here.', 'Turn off', () => setAccess(control.dataset.id, false), { tone: 'danger', dismiss: 'Keep it on' }),
    'person-on': control => setAccess(control.dataset.id, true),
    'person-remove': control => confirmAction(`Remove ${named(control.dataset.id)?.name ?? 'this person'} from Unfold?`, 'This cannot be undone. Did they ask for a copy? Download it first.', 'Remove them', () => remove(control.dataset.id), { tone: 'danger', dismiss: 'Keep them', details: removalConsequences(view.data.auditDays) }),
  },
  changes: { '#people-asked': control => { view.asked = control.value; render(); $('#people-asked')?.focus(); } },
};
