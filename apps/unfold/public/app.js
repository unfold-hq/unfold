import { setTrackers } from './core/trackers.js';
import { setKnownModels } from './core/run-profile.js';
import { setAdministrators } from './core/administrators.js';
import { state, disconnect, forgetUserData } from './core/state.js';
import { api, forgetEarlyAnswers, onUnauthorized } from './core/api.js';
import { $, notify } from './core/dom.js';
import { configureFormat } from './core/format.js';
import { prefs, prefsKey, applyAppearance } from './core/prefs.js';
import { live } from './core/live.js';
import { mayTick, tickElapsed, tickWaits } from './core/elapsed.js';
import { createGlobalKeys } from './core/keys.js';
import { useNavigation, openPage, readSessions } from './core/navigation.js';
import { createArrivingRegistry, findRoute } from './core/registry.js';
import { buildHash, parseHash, redirect } from './core/route.js';
import { startViews } from './views/start.js';
import { loginFailure, outOfReach, renderLogin, renderUnreachable, takeReturnHash } from './views/login.js';
import { updateChrome, updateLiveState, closeTransientChrome, handleChromeClick, handleChromeFocusOut, keepMenuInWindow, dismissRailTip } from './shell.js';
import { refreshCounts, onCountsChange } from './core/counts.js';
import { refreshStatusSignal, onStatusSignal } from './core/status-signal.js';
import { refreshReports, onReportUpdates } from './core/report-follow.js';
import { linkFailure } from './core/link-failure.js';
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

const registry = createArrivingRegistry(startViews, async () => (await import('./views/index.js')).views);
const landing = 'now';
const signedOut = 'login';
const unknownView = 'sessions';

async function act(name, element, event) {
  const action = registry.now.actions.get(name) ?? (await registry.complete()).actions.get(name);
  await action?.handler(element, event);
}

const globalKeys = createGlobalKeys({ dispatch: (name, event) => { act(name, null, event).catch(error => notify(error.message, true)); } });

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
  if (!state.bootstrap) return registry.now.views.get(signedOut).render();
  const { views } = registry.now;
  const view = views.get(state.view);
  return (view?.render ? view : views.get(unknownView) ?? views.get(landing)).render();
}

async function route({ first = false } = {}) {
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
    const { hash } = location;
    const found = findRoute(registry.now, path) ?? (path ? findRoute(await registry.complete(), path) : null);
    if (location.hash !== hash || !state.bootstrap) return;
    if (found?.view.enter) await found.view.enter({ ...found.params, query });
    else {
      openPage(found ? found.view.id : landing, { sessionsJustRead: first });
      for (const page of registry.now.pages) if (page.load && state.view === page.id) await page.load();
    }
    if (path && !found) notify('This address opens no page in Unfold. You are on Now.');
    const viewed = screenFields(state.view, path);
    insight.track('screen.viewed', viewed);
    confusion.viewed({ ...viewed, at: performance.now() });
  } catch (error) { if (error.status !== 401) notify(error.message, true); if (state.bootstrap) { state.view = landing; registry.now.views.get(landing).render(); } }
}

function dispatchField(table, event) {
  for (const [selector, { handler }] of table) {
    const element = event.target.closest(selector);
    if (element) handler(element, event);
  }
}

function linkOutcome(params) {
  const linked = params.get('linked');
  if (linked) return { notice: `${{ gitlab: 'GitLab', clickup: 'ClickUp' }[linked] || linked} is linked to your account.`, failed: false };
  const error = params.get('link_error');
  return error ? { notice: linkFailure(error), failed: true } : null;
}

const goTo = hash => history.replaceState(null, '', `${location.pathname}${hash}`);
const opensLanding = () => !location.hash || location.hash === `#${landing}`;

async function readBootstrap() {
  const sessions = readSessions().catch(() => {});
  const bootstrap = await api('/api/bootstrap');
  await sessions;
  state.bootstrap = bootstrap;
  setTrackers(bootstrap.trackers);
  setKnownModels(bootstrap.knownModels);
  setAdministrators(bootstrap.administrators);
  insight.configure(bootstrap.insight?.events);
}

async function boot() {
  const params = new URLSearchParams(location.search);
  const link = linkOutcome(params);
  if (link) goTo(`#${(!link.failed && projectToReturnTo()) || 'settings/connections'}`);
  try {
    await readBootstrap();
    const returnTo = takeReturnHash();
    if (returnTo && opensLanding()) goTo(returnTo);
    else if (state.bootstrap.onboarding?.land && opensLanding()) goTo('#settings/connections');
    await route({ first: true });
    if (state.view !== landing) refreshCounts().catch(() => {});
    refreshStatusSignal().catch(() => {});
    refreshReports().catch(() => {});
    startWhatsNew(); startGuides(); startHelp();
    if (link) notify(link.notice, link.failed);
    if (params.get('login_error')) { goTo(location.hash); notify(loginFailure(params.get('login_error')), true); }
  } catch (error) {
    if (state.bootstrap) notify(error.message, true);
    else if (outOfReach(error)) renderUnreachable(error);
    else renderLogin(error.message.includes('Sign in') ? '' : error.message);
  } finally { forgetEarlyAnswers(); }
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
  try { await act(button.dataset.action, button, event); }
  catch (error) { button.disabled = false; notify(error.message, true); }
});
document.addEventListener('focusout', handleChromeFocusOut);
document.addEventListener('toggle', keepMenuInWindow, true);
document.addEventListener('keydown', dismissRailTip, true);
document.addEventListener('input', event => dispatchField(registry.now.inputs, event));
const dates = typedDates(event => dispatchField(registry.now.changes, event));
document.addEventListener('keydown', dates.key);
document.addEventListener('change', dates.change);
document.addEventListener('focusout', dates.leave);
document.addEventListener('submit', async event => {
  const form = event.target.closest('[data-form]');
  if (!form) return;
  event.preventDefault();
  const data = Object.fromEntries(new FormData(form));
  const submit = form.querySelector('[type="submit"]'); if (submit) submit.disabled = true;
  const { form: name } = form.dataset;
  try { await (registry.now.forms.get(name) ?? (await registry.complete()).forms.get(name))?.handler(data, form, event); }
  catch (error) { notify(error.message, true); }
  finally { if (submit) submit.disabled = false; }
});
document.addEventListener('keydown', event => { if (globalKeys(event)) return; for (const binding of registry.now.keys) if (binding(event)) return; });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') live.recover(); else live.wake(); });
window.addEventListener('online', () => live.recover());
document.addEventListener('close', () => live.wake(), true);
window.addEventListener('storage', preferencesChanged);
window.addEventListener('hashchange', () => { closeTransientChrome(); state.focusHeading = true; void route(); });
window.addEventListener('beforeunload', disconnect);
popOnHover(document, '.app-brand, .brand-panel', { ink: 'brand-ink', fold: 'brand-fold' });
flyWhileLoading(document.querySelector('#app > .boot'));
receiveShares();
if (location.hash && !findRoute(registry.now, parseHash(location.hash).path)) registry.complete().catch(() => {});
void boot().finally(() => registry.complete().catch(() => {}));
