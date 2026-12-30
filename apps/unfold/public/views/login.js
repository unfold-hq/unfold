import { state, disconnect, forgetUserData } from '../core/state.js';
import { insight } from '../core/insight.js';
import { api } from '../core/api.js';
import { clearBuffers } from '../core/report-capture.js';
import { $, escape } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { language, offeredLanguages, openIn } from '../core/language.js';
import { boot } from '../core/navigation.js';
import { brandPanel, button, callout, cluster, field, form, note, pageHeader, stack } from '../components/index.js';

const returnKey = 'unfold.returnTo';
const firstRetryMs = 5000;
const longestRetryMs = 30_000;

let accountName = '';
let invalid = false;
let retry = { timer: 0, tries: 0 };

const providerFailures = {
  oidc_discovery: 'Unfold cannot reach your identity provider or cannot read its settings.',
  oidc_keys: 'Unfold cannot read the signing keys of your identity provider.',
  oidc_exchange: 'Your identity provider did not finish the sign-in.',
};

/** Words the `login_error` code a failed single sign-on comes back with, or an empty string without one. */
export function loginFailure(code) {
  if (!code) return '';
  if (Object.hasOwn(providerFailures, code)) return `${providerFailures[code]} Try again in a minute. If it keeps failing, tell your administrator (${code}).`;
  if (code === 'oidc_busy') return 'Too many sign-ins are waiting to finish. Try again in a few minutes.';
  if (code === 'account_disabled') return 'Your account is turned off. Ask an administrator to turn it on.';
  if (code === 'oidc_not_entitled') return 'You signed in, but your account is in none of the groups this workbench admits. Ask an administrator for the unfold group.';
  if (code === 'oidc_state') return 'The sign-in attempt expired. Start it again.';
  if (code === 'access_denied') return 'You cancelled the sign-in at the identity provider.';
  return `Single sign-on failed: ${code}.`;
}

/** Remembers the current hash before single sign-on leaves the page, so the deep link survives the round trip. */
export function rememberReturnHash() {
  try { if (location.hash && location.hash !== '#now') sessionStorage.setItem(returnKey, location.hash); } catch {}
}

/** Returns and forgets the hash remembered before single sign-on, or an empty string. */
export function takeReturnHash() {
  try { const hash = sessionStorage.getItem(returnKey) || ''; sessionStorage.removeItem(returnKey); return /^#[^<>"'\s]{1,500}$/.test(hash) ? hash : ''; } catch { return ''; }
}

function singleSignOn({ name }) {
  return stack([
    button({ label: `Continue with ${name}`, href: '/api/auth/oidc', action: 'sso', variant: 'primary', size: 'lg', icon: 'user' }),
    note({ text: 'Your organisation account. Your role follows your groups.' }),
  ], { gap: 'xs' });
}

function localAccount(error, secondary) {
  const refused = invalid && error ? { 'aria-describedby': 'login-error' } : {};
  const reveal = button({ id: 'login-reveal', icon: 'eye', action: 'login-reveal', ariaLabel: 'Show password', title: 'Show password', variant: 'ghost', size: 'sm', pressed: false });
  return form({
    name: 'login', id: 'login', error,
    fields: [
      field({ id: 'login-name', name: 'name', label: 'Account name', value: accountName, required: true, autocomplete: 'username', spellcheck: false, attrs: { autocapitalize: 'none', ...refused } }),
      field({ id: 'login-password', name: 'password', type: 'password', label: 'Password', required: true, autocomplete: 'current-password', trail: reveal, attrs: invalid && error ? { 'aria-invalid': 'true', ...refused } : {} }),
      `<div id="login-caps" hidden>${note({ icon: 'alert', text: 'Caps Lock is on.' })}</div>`,
    ],
    actions: button({ type: 'submit', label: 'Sign in', variant: secondary ? 'secondary' : 'primary', size: 'lg' }),
  });
}

const otherLanguages = () => offeredLanguages.length > 1 && cluster(offeredLanguages.filter(({ code }) => code !== language).map(({ code, name }) => button({ label: name, action: 'sign-in-language', variant: 'ghost', size: 'sm', data: { language: code }, attrs: { lang: code } })));

/** What the sign-in page asks, for the methods in `state.authMethods`: single sign-on first when configured, the password form only while local sign-in is on. */
export function formPanel(error) {
  const { oidc } = state.authMethods;
  const local = state.authMethods.local !== false || !oidc;
  return stack([
    pageHeader({ title: 'Sign in' }),
    state.sessionExpired && !error && callout({ tone: 'attention', icon: 'clock', title: 'Your session expired', body: '<p>Sign in again to continue where you were.</p>' }),
    !local && error && `<div id="login-error" role="alert">${callout({ tone: 'danger', body: `<p>${escape(error)}</p>` })}</div>`,
    oidc && singleSignOn(oidc),
    oidc && local && '<p class="subtle">Or use a local account:</p>',
    local && localAccount(error, Boolean(oidc)),
    note({ text: local ? 'No account yet? An administrator creates accounts.' : 'No access yet? Ask an administrator to add you to an unfold group.' }),
    otherLanguages(),
  ], { gap: 'lg' });
}

const door = content => `<main class="signin" id="main" tabindex="-1">${brandPanel({ title: 'Agents do the work. You decide what ships.' })}<div class="signin-form">${content}</div></main>`;

/** Whether Unfold gave no answer to who somebody is, so that asking them to sign in would be wrong. */
export const outOfReach = ({ status }) => status === 0 || status === 429 || status >= 500;

/** What stands in place of the sign-in page while Unfold does not answer. */
export function unreachablePanel(reason) {
  return stack([
    pageHeader({ title: 'Unfold does not answer' }),
    `<p role="alert">${escape(reason)}</p>`,
    cluster(button({ id: 'boot-retry', label: 'Try now', icon: 'refresh', action: 'boot-retry' })),
    note({ text: 'This page keeps trying and opens by itself. Your work and your sign-in are kept.' }),
  ], { gap: 'lg' });
}

function askAgain() {
  clearTimeout(retry.timer);
  return boot();
}

/** Says that Unfold does not answer and tries again by itself, first after five seconds and later every half minute. */
export function renderUnreachable({ message }) {
  document.title = 'Unfold does not answer';
  if ($('#boot-retry') && $('.signin [role="alert"]')?.textContent === message) $('#boot-retry').disabled = false;
  else $('#app').innerHTML = door(unreachablePanel(message));
  clearTimeout(retry.timer);
  retry = { timer: setTimeout(askAgain, Math.min(longestRetryMs, firstRetryMs * 2 ** retry.tries)), tries: retry.tries + 1 };
}

/** Draws the sign-in page, with single sign-on first when configured, `error` when a sign-in failed and a note when the session expired. */
export async function renderLogin(error = '') {
  if (!state.authMethods) { try { state.authMethods = await (await fetch('/api/auth/methods', { credentials: 'same-origin' })).json(); } catch { state.authMethods = { local: true, oidc: null }; } }
  document.title = 'Sign in · Unfold';
  const params = new URLSearchParams(location.search);
  if (params.get('login_error')) { error = error || loginFailure(params.get('login_error')); invalid = false; history.replaceState(null, '', `${location.pathname}${location.hash}`); }
  if (!error) invalid = false;
  $('#app').innerHTML = door(formPanel(error));
  const target = invalid || accountName ? $('#login-password') : state.authMethods.oidc ? null : $('#login-name');
  target?.focus({ preventScroll: true });
}

async function signIn(data) {
  accountName = String(data.name || '');
  try { await api('/api/login', { method: 'POST', body: JSON.stringify(data) }); clearBuffers(location.hash); state.sessionExpired = false; invalid = false; accountName = ''; await boot(); }
  catch (error) { invalid = error.status === 401 || error.status === 400; renderLogin(error.message); }
}

async function signOut() { insight.flush(); await api('/api/logout', { method: 'POST', body: '{}' }); insight.configure(false); state.sessionExpired = false; state.bootstrap = null; disconnect(); forgetUserData(); renderLogin(); }

function revealPassword(control) {
  const input = $('#login-password');
  if (!input) return;
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  control.setAttribute('aria-pressed', String(show));
  control.innerHTML = show ? icon('eye-off') : icon('eye');
  input.focus();
}

function capsLock(event) {
  if (event.target?.id !== 'login-password' || typeof event.getModifierState !== 'function') return false;
  const hint = $('#login-caps');
  if (hint) hint.hidden = !event.getModifierState('CapsLock');
  return false;
}

/** The sign-in page and signing out. */
export default {
  id: 'login',
  render: () => renderLogin(),
  actions: { logout: signOut, 'sign-in-language': control => openIn(control.dataset.language), sso: () => rememberReturnHash(), 'login-reveal': revealPassword, 'boot-retry': control => { control.disabled = true; return askAgain(); } },
  forms: { login: signIn },
  keys: [capsLock],
};
