import { setTrackers } from './core/trackers.js';
import { setKnownModels } from './core/run-profile.js';
import { setAdministrators } from './core/administrators.js';
import { state, disconnect, forgetUserData } from './core/state.js';
import { api, onUnauthorized } from './core/api.js';
import { $, notify } from './core/dom.js';
import { configureFormat } from './core/format.js';
import { prefs, prefsKey, applyAppearance } from './core/prefs.js';
import { live } from './core/live.js';
import { mayTick, tickElapsed, tickWaits } from './core/elapsed.js';
import { createGlobalKeys } from './core/keys.js';
import { useNavigation, openPage } from './core/navigation.js';
import { createRegistry, findRoute } from './core/registry.js';
import { buildHash, parseHash, redirect } from './core/route.js';
import { views } from './views/index.js';
import { loginFailure, outOfReach, renderLogin, renderUnreachable, takeReturnHash } from './views/login.js';
import { updateChrome, updateLiveState, closeTransientChrome, handleChromeClick, handleChromeFocusOut, keepMenuInWindow, dismissRailTip } from './shell.js';
import { refreshCounts, onCountsChange } from './core/counts.js';
import { refreshStatusSignal, onStatusSignal } from './core/status-signal.js';
import { refreshReports, onReportUpdates } from './core/report-follow.js';
import { linkFailure } from './views/account.js';
import { insight, startInsight, linkOutTarget, screenFields } from './core/insight.js';
import { createConfusionRules, startConfusionDetector } from './core/confusion.js';
import { startCapture } from './core/report-capture.js';
import { receiveShares } from './core/shared-picture.js';
import { popOnHover } from './core/motion.js';
import { flyWhileLoading } from './core/boot-flight.js';
import { startWhatsNew, onWhatsNew } from './views/whats-new.js';
import { startGuides } from './views/walk.js';
import { helpWhenStuck, startHelp } from './views/help.js';
import { projectToReturnTo } from './core/project-draft.js';
import { typedDates } from './core/typed-dates.js';

const registry = createRegistry(views);
const landing = 'now';
const signedOut = 'login';
const unknownView = 'sessions';
const globalKeys = createGlobalKeys({ dispatch: (name, event) => { const action = registry.actions.get(name); if (action) Promise.resolve(action.handler(null, event)).catch(error => notify(error.message, true)); } });

const sharedPrefs = ['theme', 'density', 'format', 'singleKeyShortcuts', 'live'];
const readShared = () => Object.fromEntries(sharedPrefs.map(key => [key, prefs.get(key)]));
let applied = readShared();
prefs.subscribe((key, value) => { if (sharedPrefs.includes(key)) applied = { ...applied, [key]: value }; });

function applyPreferences() { applied = readShared(); configureFormat({ locale: applied.format }); applyAppearance(); }

function preferencesChanged(event) {
  if (event.key !== prefsKey && event.key !== null) return;
  const next = readShared();
  const changed = sharedPrefs.filter(key => next[key] !== applied[key]);
  if (!changed.length) return;
  applyPreferences();
  live.wake();
  if (!state.bootstrap) return;
  if (changed.every(key => key === 'live')) updateChrome(); else render();
}

function render() {
  if (!state.bootstrap) return registry.views.get(signedOut).render();
  const view = registry.views.get(state.view);
  return (view?.render ? view : registry.views.get(unknownView)).render();
}

async function route() {
  if (!state.bootstrap) return;
  const moved = redirect(location.hash);
  if (moved !== null) history.replaceState(null, '', `#${moved}`);
  const { path, query: { notice, ...query } } = parseHash(location.hash);
  if (notice) {
    history.replaceState(null, '', `#${buildHash(path, query)}`);
    insight.track('notice.opened', { ...screenFields('', path), props: { trigger: notice } });
  }
  state.ploegRequest++;
  try {
    const found = findRoute(registry, path);
    if (found?.view.enter) await found.view.enter({ ...found.params, query });
    else {
      await openPage(found ? found.view.id : landing);
      for (const page of registry.pages) if (page.load && state.view === page.id) await page.load();
    }
    if (path && !found) notify('This address opens no page in Unfold. You are on Now.');
    const viewed = screenFields(state.view, path);
    insight.track('screen.viewed', viewed);
    confusion.viewed({ ...viewed, at: performance.now() });
  } catch (error) { if (error.status !== 401) notify(error.message, true); if (state.bootstrap) { state.view = landing; registry.views.get(landing).render(); } }
}

function dispatchField(table, event) {
  for (const [selector, { handler }] of table) {
    const element = event.target.closest(selector);
    if (element) handler(element, event);
  }
}

async function boot() {
  const params = new URLSearchParams(location.search);
  const linkNotice = params.get('linked') ? `${({ gitlab: 'GitLab', clickup: 'ClickUp' })[params.get('linked')] || params.get('linked')} is linked to your account.` : params.get('link_error') ? linkFailure(params.get('link_error')) : '';
  if (linkNotice) history.replaceState(null, '', `${location.pathname}#${(params.get('linked') && projectToReturnTo()) || 'settings/connections'}`);
  try { state.bootstrap = await api('/api/bootstrap'); setTrackers(state.bootstrap.trackers); setKnownModels(state.bootstrap.knownModels); setAdministrators(state.bootstrap.administrators); insight.configure(state.bootstrap.insight?.events); state.sessions = await api('/api/sessions'); const returnTo = takeReturnHash(); if (returnTo && (!location.hash || location.hash === '#now')) history.replaceState(null, '', `${location.pathname}${returnTo}`); else if (state.bootstrap.onboarding?.land && (!location.hash || location.hash === '#now')) history.replaceState(null, '', `${location.pathname}#settings/connections`); await route(); if (state.view !== 'now') refreshCounts().catch(() => {}); refreshStatusSignal().catch(() => {}); refreshReports().catch(() => {}); startWhatsNew(); startGuides(); startHelp(); if (linkNotice) notify(linkNotice, Boolean(params.get('link_error'))); if (params.get('login_error')) { history.replaceState(null, '', `${location.pathname}${location.hash}`); notify(loginFailure(params.get('login_error')), true); } }
  catch (error) {
    if (state.bootstrap) notify(error.message, true);
    else if (outOfReach(error)) renderUnreachable(error);
    else renderLogin(error.message.includes('Sign in') ? '' : error.message);
  }
}

onUnauthorized(() => {
  const expired = Boolean(state.bootstrap);
  disconnect(); state.bootstrap = null; state.sessionExpired = state.sessionExpired || expired; forgetUserData(); insight.configure(false);
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
  renderLogin();
});
onCountsChange(updateChrome);
onStatusSignal(updateChrome);
onReportUpdates(updateChrome);
onWhatsNew(updateChrome);
live.subscribe(updateLiveState);
useNavigation({ render, boot });
applyPreferences();
live.start();
setInterval(() => {
  tickWaits($('#app'));
  if (mayTick({ visible: document.visibilityState !== 'hidden', paused: live.paused, lastUpdated: live.lastUpdated })) tickElapsed($('#app'));
}, 1000);
startInsight();
startCapture();

function currentPlace() {
  return screenFields(state.view, parseHash(location.hash).path);
}

const confusion = createConfusionRules({ track: (name, fields) => { insight.track(name, fields); helpWhenStuck(name); }, where: currentPlace });
startConfusionDetector({ document, rules: confusion });

function trackLinkOut(event) {
  const link = event.target.closest?.('a[href]');
  const target = link ? linkOutTarget(link.href, location.origin) : null;
  if (target) insight.track('link_out.opened', { ...currentPlace(), props: { target } });
}

document.addEventListener('click', trackLinkOut, true);
document.addEventListener('auxclick', event => { if (event.button === 1) trackLinkOut(event); }, true);
document.addEventListener('click', async event => {
  handleChromeClick(event);
  if (event.target.closest('.skip-link')) { event.preventDefault(); $('#main')?.focus(); return; }
  const button = event.target.closest('[data-action]');
  if (!button || button.disabled) return;
  const action = registry.actions.get(button.dataset.action);
  try { if (action) await action.handler(button, event); }
  catch (error) { button.disabled = false; notify(error.message, true); }
});
document.addEventListener('focusout', handleChromeFocusOut);
document.addEventListener('toggle', keepMenuInWindow, true);
document.addEventListener('keydown', dismissRailTip, true);
document.addEventListener('input', event => dispatchField(registry.inputs, event));
const dates = typedDates(event => dispatchField(registry.changes, event));
document.addEventListener('keydown', dates.key);
document.addEventListener('change', dates.change);
document.addEventListener('focusout', dates.leave);
document.addEventListener('submit', async event => {
  const form = event.target.closest('[data-form]');
  if (!form) return;
  event.preventDefault();
  const data = Object.fromEntries(new FormData(form));
  const submit = form.querySelector('[type="submit"]'); if (submit) submit.disabled = true;
  try { await registry.forms.get(form.dataset.form)?.handler(data, form, event); }
  catch (error) { notify(error.message, true); }
  finally { if (submit) submit.disabled = false; }
});
document.addEventListener('keydown', event => { if (globalKeys(event)) return; for (const binding of registry.keys) if (binding(event)) return; });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') live.recover(); else live.wake(); });
window.addEventListener('online', () => live.recover());
document.addEventListener('close', () => live.wake(), true);
window.addEventListener('storage', preferencesChanged);
window.addEventListener('hashchange', () => { closeTransientChrome(); state.focusHeading = true; void route(); });
window.addEventListener('beforeunload', disconnect);
popOnHover(document, '.app-brand, .brand-panel', { ink: 'brand-ink', fold: 'brand-fold' });
flyWhileLoading(document.querySelector('#app > .boot'));
receiveShares();
void boot();
