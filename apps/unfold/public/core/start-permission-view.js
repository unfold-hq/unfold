import { escape } from './dom.js';
import { amountText, money, namedDate, parseAmount, plural } from './format.js';
import { startPermissionLimits, startPermissionText, utcDay } from './start-permission.js';
import { budgetInput, button, callout, card, demoNote, iconButton, skeleton } from './ui.js';

const day = value => namedDate(`${value}T12:00:00`);
const bounds = ({ perDay, budgetUsd, until }) => `at most ${plural(perDay, 'job')} a day, each at most ${money(budgetUsd)} for one attempt, up to and including ${day(until)}`;
const stop = (permission, label) => button({ label: 'Stop', size: 'sm', variant: 'danger-ghost', action: 'start-permission-end', ariaLabel: label, data: { permission: permission.id, person: permission.mine ? '' : permission.person } });

/**
 * Whether the person hears about work their AI clients start: `yes` when a channel sends them notices about it, `no`
 * when they could turn that on, and null when this Unfold sends none or it is not known.
 * @param {object|null} notices `GET /api/me/notifications`.
 * @returns {'yes'|'no'|null}
 */
export function hearsBack(notices) {
  if (!notices?.enabled || notices.demo) return null;
  const available = (notices.channels ?? []).filter(channel => channel.available).map(channel => channel.id);
  if (!available.length) return null;
  const { channels = [], handedOff } = notices.preferences ?? {};
  return handedOff !== false && channels.some(channel => available.includes(channel)) ? 'yes' : 'no';
}

const heard = {
  yes: '<p class="meta">You get a notice when their work needs you or its pull request is ready.</p>',
  no: '<p class="meta">Their work shows on Now, but nothing tells you when it needs you. <a href="#settings/notifications">Turn on notifications</a></p>',
};

function ownPermission(permission, hears) {
  return `<p>Yours start work here without asking: ${escape(bounds(permission))}.</p><p class="meta">${escape(`${permission.startedToday} of ${permission.perDay} started today.`)}</p>${heard[hears] ?? '<p class="meta">Their work shows on Now under Handed off by you.</p>'}<div class="project-actions">${button({ label: 'Change', size: 'sm', action: 'start-permission-edit' })}${stop(permission, 'Stop your AI clients from starting work here without asking')}</div>`;
}

const otherPermission = permission => `<li><span>${escape(`${permission.person}: ${bounds(permission)}.`)}</span>${permission.mayEnd ? stop(permission, `Stop the AI clients of ${permission.person} from starting work here without asking`) : ''}</li>`;

/**
 * The card beside a project that says whether AI clients start work there without asking, for the person and for
 * colleagues, with whether the person hears about that work and how to allow, change and stop it. Empty where this
 * Unfold serves no AI client over HTTPS. `notices` is `GET /api/me/notifications`, or null while it is not read.
 */
export function permissionCard({ permissions, mayEdit, notices = null }) {
  if (!permissions) return '';
  const own = permissions.find(permission => permission.mine);
  const others = permissions.filter(permission => !permission.mine);
  if (!mayEdit && !others.length) return '';
  const offer = mayEdit ? `<p class="meta">An AI client you connect to Unfold, such as Claude, asks you to confirm each job it starts here.</p>${button({ label: 'Start without asking', size: 'sm', action: 'start-permission-edit' })}` : '';
  return card({ id: 'project-permissions', title: 'AI clients', body: `${own ? ownPermission(own, hearsBack(notices)) : offer}${others.length ? `<ul class="project-permissions">${others.map(otherPermission).join('')}</ul>` : ''}` });
}

/**
 * What the form starts with: what the person allows now, or a careful first offer.
 * @param {object | undefined} permission
 * @param {number | null} projectBudget What the project sets for one attempt.
 * @param {number} now
 * @returns {{ perDay: string, budget: string, until: string }}
 */
export function permissionValues(permission, projectBudget, now) {
  if (permission) return { perDay: String(permission.perDay), budget: amountText(permission.budgetUsd), until: permission.until };
  return { perDay: String(startPermissionLimits.offeredPerDay), budget: projectBudget === null ? '' : amountText(projectBudget), until: utcDay(now, startPermissionLimits.offeredDays) };
}

/** The fields of the form that cannot be saved, each with what is wrong. */
export function permissionProblems({ perDay, budget, until }, now) {
  const problems = {};
  const jobs = Number(perDay);
  if (!perDay.trim() || !Number.isInteger(jobs) || jobs < 1 || jobs > startPermissionLimits.perDay) problems['permission-per-day'] = `Write a whole number from 1 to ${startPermissionLimits.perDay}.`;
  const amount = parseAmount(budget);
  if (!(amount >= 0.01) || amount > startPermissionLimits.budgetUsd) problems['permission-budget'] = `Write an amount of at most ${money(startPermissionLimits.budgetUsd)}, such as 5.00.`;
  const [first, last] = [utcDay(now), utcDay(now, startPermissionLimits.days)];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(until) || until < first || until > last) problems['permission-until'] = `Choose a day from ${day(first)} to ${day(last)}.`;
  return problems;
}

/** The body the form is saved with, with the exact text the person read in `statement`. */
export function permissionBody(values, offer) {
  const limits = { perDay: Number(values.perDay), budgetUsd: parseAmount(values.budget), until: values.until };
  return { ...limits, statement: startPermissionText({ ...offer, ...limits }) };
}

/** What the person agrees to, word for word, or what to fill in first. */
export function permissionAgreement({ values, offer, now }) {
  return Object.keys(permissionProblems(values, now)).length ? '<p class="meta">Fill in the three limits to read what you allow.</p>' : `<p class="project-agreement">${escape(permissionBody(values, offer).statement)}</p>`;
}

const field = ({ id, label, control, hint }) => `<div class="field"><label class="field-label" for="${id}">${label}</label>${control}<p class="field-hint" id="${id}-hint">${hint}</p><p class="field-error" id="${id}-error" data-error-for="${id}" role="alert" hidden></p></div>`;

function fields({ values, offer, now }) {
  const described = id => `aria-describedby="${id}-hint ${id}-error"`;
  return `${field({ id: 'permission-per-day', label: 'Jobs a day', control: `<input id="permission-per-day" name="perDay" type="number" inputmode="numeric" min="1" max="${startPermissionLimits.perDay}" step="1" required value="${escape(values.perDay)}" ${described('permission-per-day')}>`, hint: 'Counted per UTC day. After that they ask you again.' })}
    ${field({ id: 'permission-budget', label: 'At most for one attempt', control: budgetInput({ id: 'permission-budget', name: 'budget', value: values.budget, attrs: described('permission-budget') }), hint: offer.budgetUsd === null ? 'It can only lower what the Team may spend.' : `The project itself sets at most ${escape(money(offer.budgetUsd))}. The lower of the two counts.` })}
    ${field({ id: 'permission-until', label: 'Last day', control: `<input id="permission-until" name="until" type="date" required min="${utcDay(now)}" max="${utcDay(now, startPermissionLimits.days)}" value="${escape(values.until)}" ${described('permission-until')}>`, hint: `At most ${startPermissionLimits.days} days ahead. You can stop it any day before.` })}
    <section aria-labelledby="permission-text-title"><h3 class="project-links-title" id="permission-text-title">What you allow</h3><div id="permission-text">${permissionAgreement({ values, offer, now })}</div></section>`;
}

/** The sheet in which a person lets the AI clients they connected start work in a project. `model` is `{ values, offer, message, now, demo }`; without an offer it says what the project needs first. */
export function permissionForm(model) {
  const { offer = null, message = '', demo = false } = model;
  const body = offer ? fields(model) : message ? callout({ tone: 'neutral', icon: 'info', title: 'Not possible yet', body: `<p>${escape(message)}</p>` }) : skeleton({ rows: 3 });
  return `<form data-form="start-permission" class="sheet project-form" novalidate><header class="dialog-header sheet-header"><div class="sheet-heading"><h2 id="confirm-title">Let your AI clients start work</h2></div>${iconButton({ icon: 'x', label: 'Close', action: 'close-dialog' })}</header><div class="dialog-body sheet-body">${demo ? demoNote('What you change here stays in this demo') : ''}${body}</div>
    <div id="permission-failure" role="alert"></div>
    <footer class="dialog-footer">${button({ label: offer ? 'Cancel' : 'Close', action: 'close-dialog' })}${offer ? button({ label: 'Allow this', type: 'submit', variant: 'primary' }) : ''}</footer></form>`;
}
