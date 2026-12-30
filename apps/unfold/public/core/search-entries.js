import { sessionStatus, workItemState, workItemStates } from './states.js';
import { guideQuestion } from './guides.js';
import { list, text } from './search-match.js';
import { sessionId, workItemId } from './search-recent.js';

const internalRef = /^run-[0-9]+(?:-[0-9]+)?$/i;

/** The fact that says which Work Item a proposal came from. */
export const originFact = /^by a Run on #/;

/**
 * Every Work Item the tab has already loaded, one entry per id: the open detail, the Work lanes, the proposed
 * list, Now's groups (in `source.now.data`, then any older Now responses in `more`), what a ticket was looked up
 * to (`source.found.items`), the Runs list and the Activity feed. The first source that names a field wins it. A Run that is running puts its Work Item in the
 * `leased` state. Ids that are not Work Item ids are dropped.
 * @returns {{ id: string, title: string, team: string, state: string, externalId: string, provider: string, source: string, url: string, pullRequestUrl: string }[]}
 */
export function workItemIndex(source = {}, more = []) {
  const found = new Map();
  const add = (id, fields = {}) => {
    const key = String(id ?? '');
    if (!workItemId.test(key)) return;
    const known = found.get(key) || { id: key, title: '', team: '', state: '', externalId: '', provider: '', source: '', url: '', pullRequestUrl: '' };
    const origin = String(fields.sourceWorkItemId ?? '');
    found.set(key, {
      id: key,
      title: known.title || text(fields.title),
      team: known.team || text(fields.team),
      state: known.state || (Object.hasOwn(workItemStates, fields.state) ? fields.state : ''),
      externalId: known.externalId || text(fields.externalId),
      provider: known.provider || text(fields.provider),
      source: known.source || (workItemId.test(origin) && origin !== key ? origin : ''),
      url: known.url || text(fields.url),
      pullRequestUrl: known.pullRequestUrl || text(fields.pullRequestUrl) || text(fields.pullRequest?.url),
    });
  };
  const nows = [source.now?.data, ...more].filter(Boolean);
  const detail = source.ploegDetail?.item;
  if (detail) add(detail.id, detail);
  for (const lane of Object.values(source.ploeg?.lanes || {})) for (const item of list(lane?.items)) add(item?.id, item);
  for (const item of list(source.ploegProposed?.items)) add(item?.id, item);
  for (const now of nows) for (const item of list(now.waiting)) add(item?.id, item);
  for (const item of list(source.found?.items)) add(item?.id, item);
  const fromRun = (run, running) => add(run?.workItemId, { title: run?.workItemTitle, team: run?.team, externalId: run?.externalRef, state: running ? 'leased' : '' });
  for (const now of nows) for (const run of list(now.running)) fromRun(run, true);
  for (const now of nows) for (const run of list(now.recent)) fromRun(run, false);
  for (const run of list(source.ploegRuns?.runs)) fromRun(run, run?.state === 'running');
  for (const event of list(source.ploegFeed?.events)) add(event?.workItemId, { title: event?.workItemTitle, team: event?.team });
  return [...found.values()];
}

/**
 * The short facts that identify a Work Item under its title, most important first: its number, its tracker
 * reference (never a Ploeg-internal one such as `run-53-1`), the Work Item a proposal came from, and its Team.
 * When space runs out the palette drops them from the end, whole.
 */
export function workItemFacts(item, id = item?.id) {
  const facts = [`#${id}`];
  const reference = text(item?.externalId);
  if (reference && item.provider !== 'ploeg' && !internalRef.test(reference)) facts.push(reference);
  if (item?.state === 'proposed' && item.source) facts.push(`by a Run on #${item.source}`);
  if (text(item?.team)) facts.push(text(item.team));
  return facts;
}

const pages = [
  { id: 'now', label: 'Now', icon: 'inbox', keys: ['g', 'n'], keywords: 'home inbox waiting today start', count: 'waiting', tone: 'attention', describe: n => `${n} waiting on you` },
  { id: 'work', label: 'Work', icon: 'work', keys: ['g', 'w'], keywords: 'work items lanes team list board' },
  { id: 'proposed', label: 'Proposed', icon: 'proposed', keys: ['g', 'p'], keywords: 'approve reject proposals suggested', count: 'proposed', describe: n => `${n} proposed` },
  { id: 'runs', label: 'Runs', icon: 'runs', keys: ['g', 'r'], keywords: 'history agents executions attempts' },
  { id: 'activity', label: 'Activity', icon: 'activity', keys: ['g', 'a'], keywords: 'audit events feed log history' },
  { id: 'insights', label: 'Insights', icon: 'insights', keys: ['g', 'i'], keywords: 'spend cost budget money throughput overview' },
  { id: 'tasks', label: 'Tasks', icon: 'tasks', keys: ['g', 't'], keywords: 'tracker import vikunja clickup issues tickets' },
  { id: 'reports', label: 'Reports', icon: 'flag', keywords: 'feedback problems screenshots marker answer administrator', count: 'reports', tone: 'attention', describe: n => `${n} waiting for an answer`, reports: true },
  { id: 'take-on', label: 'Take on', icon: 'check-circle', keywords: 'approve hand back stop cancel phone proposals running queued taken over' },
  { id: 'sessions', label: 'Sessions', icon: 'sessions', keys: ['g', 's'], keywords: 'workbench teams interactive', count: 'sessions', tone: 'attention', describe: n => `${n} need you`, sessions: true },
];
const lanes = [
  { hash: 'work?lane=needs_human', label: 'Needs you', icon: 'alert', keywords: 'blocked stuck attention escalated human', count: 'needsYou', tone: 'attention', describe: n => `${n} need you` },
  { hash: 'work?lane=awaiting_review', label: 'Ready for review', icon: 'pull-request', keywords: 'pr pull request review awaiting merge', count: 'review', tone: 'review', describe: n => `${n} ready for review` },
  { hash: 'work?lane=leased', label: 'Running', icon: 'activity', keywords: 'leased working in progress busy', count: 'running', tone: 'live', describe: n => `${n} running` },
  { hash: 'work?lane=queued', label: 'Queued', icon: 'circle', keywords: 'waiting backlog next' },
  { hash: 'work?lane=open', label: 'Open Work Items', icon: 'list', keywords: 'all everything every lane newest' },
  { hash: 'work?lane=closed', label: 'Closed Work Items', icon: 'check-circle', keywords: 'done withdrawn finished archived history' },
];
const settings = [
  { hash: 'settings/notifications', label: 'Notifications', icon: 'bell', keywords: 'ntfy web push alerts notify phone quiet hours' },
  { hash: 'settings/environment', label: 'Environment', icon: 'globe', keywords: 'health system configuration checks gateway status' },
  { hash: 'settings/connections', label: 'Connections', icon: 'link', keywords: 'boards repositories webhooks wiring routing tracker forge ploeg connect linked own accounts github gitlab clickup claude token credentials signed-in editors apps' },
  { hash: 'settings/editors', label: 'Connect VS Code', icon: 'code', keywords: 'editor extension agents window sign in' },
  { hash: 'settings/claude-code', label: 'Connect Claude Code', icon: 'terminal', keywords: 'plugin sessions terminal sign in' },
  { hash: 'settings/connect-clickup', label: 'Connect ClickUp', icon: 'link', keywords: 'clickup list member token tasks tracker add', admin: true, connects: 'clickup' },
  { hash: 'settings/connections/github', label: 'Connect GitHub', icon: 'link', keywords: 'github app organisation repository install', admin: true, connects: 'github' },
  { hash: 'settings/connections/gitlab', label: 'Connect GitLab', icon: 'link', keywords: 'gitlab group project service account repository', admin: true, connects: 'gitlab' },
  { hash: 'settings/task-setup', label: 'Connect a tracker', icon: 'link', keywords: 'clickup vikunja jira workspace space folder list board pick test connection setup add task source' },
  { hash: 'projects', label: 'Projects', icon: 'folder', keywords: 'project goal brief context files repositories budget client' },
  { hash: 'projects/new', label: 'New project', icon: 'plus', keywords: 'make create project connect repository list code tasks setup', starts: true },
  { hash: 'teams', label: 'Teams', icon: 'layers', keywords: 'team builder agents harness model skills permissions budget record assign gate labs' },
  { hash: 'design', label: 'Style guide', icon: 'grid', keywords: 'design system components tokens colours' },
];

function counted(spec, counts) {
  const value = spec.count ? counts?.[spec.count] : null;
  return typeof value === 'number' && value > 0 ? { value, tone: spec.tone, label: spec.describe(value) } : null;
}

function notificationCommand(status) {
  if (status === 'on') return { label: 'Turn off desktop notifications', meta: 'You are told when something new waits on you' };
  if (status === 'off') return { label: 'Turn on desktop notifications', meta: 'While an Unfold tab is open, when something new waits on you' };
  const why = { unsupported: 'This browser cannot show them here', insecure: 'They need a secure (HTTPS) connection', denied: 'Blocked for this site. Allow notifications in the browser’s site settings.' }[status];
  return { label: 'Desktop notifications', meta: why, disabled: true };
}

function workItemEntry(item, fields) {
  const standing = item?.state ? workItemState(item.state) : null;
  const facts = workItemFacts(item);
  return { itemId: item.id, label: item.title || `Work Item #${item.id}`, facts, meta: facts.filter(fact => !originFact.test(fact)).join(' · '), standing, icon: standing?.glyph || 'work', tone: standing?.tone, hash: `work/${item.id}`, run: 'go', externalId: item.externalId, links: [item.url, item.pullRequestUrl].filter(Boolean), ...fields };
}

/**
 * Every palette entry for `context`: the recent Work Items and sessions, destinations (pages, Work lanes and
 * settings), commands, the loaded Work Items and the sessions. Each entry has an `id`, a `group`, a `label` and
 * what it does: a `hash` to open, a `run` command, or a shared chrome `action` (shortcuts, new session, sign
 * out). Work Items and sessions carry their state as `standing` and their identifying `facts`; `primary`
 * entries make up the palette before anything is typed.
 */
export function paletteEntries(context) {
  const { counts = {}, items = [], sessions = [], recent = [] } = context;
  const entries = [];
  const recentIds = new Set(recent.map(entry => `${entry.kind}:${entry.id}`));
  const byId = new Map(items.map(item => [item.id, item]));
  const sessionById = new Map(sessions.map(session => [String(session.id), session]));
  for (const entry of recent) {
    if (context.current && context.current.kind === entry.kind && context.current.id === entry.id) continue;
    if (entry.kind === 'work') {
      const item = byId.get(entry.id);
      if (item) { entries.push(workItemEntry({ ...item, title: item.title || entry.title }, { id: `recent-work-${entry.id}`, group: 'recent', primary: true, time: entry.at })); continue; }
      entries.push({ id: `recent-work-${entry.id}`, group: 'recent', primary: true, label: entry.title || `Work Item #${entry.id}`, facts: entry.title ? [`#${entry.id}`] : [], meta: entry.title ? `#${entry.id}` : '', icon: 'work', time: entry.at, hash: `work/${entry.id}`, run: 'go' });
    } else if (context.sessionsShown) {
      const session = sessionById.get(entry.id);
      if (!session && !entry.title) continue;
      entries.push({ id: `recent-session-${entry.id}`, group: 'recent', primary: true, label: text(session?.title) || entry.title, facts: ['Session'], meta: 'Session', standing: session ? sessionStatus(session) : null, icon: session ? sessionStatus(session).glyph : 'sessions', tone: session ? sessionStatus(session).tone : undefined, time: entry.at, hash: `session/${entry.id}`, run: 'go' });
    }
  }
  for (const page of pages) {
    if (page.sessions && !context.sessionsShown || page.reports && !context.reportsShown) continue;
    entries.push({ id: `go-${page.id}`, group: 'go', primary: true, label: page.label, keywords: page.keywords, icon: page.icon, keys: page.keys, single: true, count: counted(page, counts), hash: page.id, run: 'go' });
  }
  for (const lane of lanes) entries.push({ id: `go-${lane.hash}`, group: 'go', label: lane.label, parent: 'Work', keywords: lane.keywords, icon: lane.icon, tone: lane.tone, count: counted(lane, counts), hash: lane.hash, run: 'go' });
  for (const page of settings.filter(page => (!page.admin || context.admin) && (!page.starts || context.canStartWork) && (!page.connects || !context.connects || context.connects.includes(page.connects)))) entries.push({ id: `go-${page.hash}`, group: 'go', label: page.label, parent: 'Settings', keywords: page.keywords, icon: page.icon, hash: page.hash, run: 'go' });
  const dark = Boolean(context.dark);
  entries.push({ id: 'theme', group: 'commands', primary: true, label: dark ? 'Switch to light theme' : 'Switch to dark theme', keywords: 'theme appearance colour mode dark light', icon: dark ? 'sun' : 'moon', run: 'theme', value: dark ? 'light' : 'dark', restore: true });
  if (context.theme !== 'system') entries.push({ id: 'theme-system', group: 'commands', label: 'Follow the system theme', keywords: 'theme appearance automatic os', icon: 'monitor', run: 'theme', value: 'system', restore: true });
  entries.push({ id: 'live', group: 'commands', primary: true, label: context.paused ? 'Resume auto-refresh' : 'Pause auto-refresh', keywords: 'live updates refresh automatically polling', icon: context.paused ? 'play' : 'pause', run: 'live', restore: true });
  entries.push({ id: 'refresh', group: 'commands', primary: true, label: 'Refresh this page', keywords: 'reload update fetch again', icon: 'refresh', run: 'refresh', restore: true });
  if (context.canStartWork) entries.push({ id: 'start-work', group: 'commands', primary: true, label: 'Start work', keywords: 'new task idea ticket brief agent team create', icon: 'plus', action: 'start-work', restore: true });
  if (context.canCreate) entries.push({ id: 'new-session', group: 'commands', primary: true, label: 'New session', keywords: 'create start team objective', icon: 'plus', action: 'new', keys: context.view === 'sessions' ? ['n'] : null, single: true, restore: true });
  entries.push({ id: 'shortcuts', group: 'commands', primary: true, label: 'Show keyboard shortcuts', keywords: 'keys help hotkeys', icon: 'keyboard', action: 'shortcuts-open', keys: ['?'], single: true, restore: true });
  entries.push({ id: 'report', group: 'commands', label: 'Report a problem', keywords: 'bug issue feedback broken wrong missing screenshot picture marker draw mark up file', icon: 'flag', action: 'report-open' });
  entries.push({ id: 'report-mine', group: 'commands', label: 'Your reports', keywords: 'bug issue feedback status fixed reply follow', icon: 'inbox', action: 'report-mine' });
  entries.push({ id: 'preferences', group: 'commands', primary: true, label: 'Open preferences', keywords: 'prefs settings theme density format shortcuts options', icon: 'settings', hash: 'settings/preferences', run: 'go' });
  entries.push({ id: 'notify', group: 'commands', keywords: 'notifications desktop alerts bell notify', icon: 'bell', run: 'notify', restore: true, quiet: true, ...notificationCommand(context.notifications) });
  entries.push({ id: 'density', group: 'commands', label: context.density === 'compact' ? 'Use comfortable density' : 'Use compact density', keywords: 'density rows spacing compact comfortable', icon: 'list', run: 'density', restore: true });
  entries.push({ id: 'single-keys', group: 'commands', label: context.singleKeys ? 'Turn off single-key shortcuts' : 'Turn on single-key shortcuts', keywords: 'keyboard shortcuts speech accessibility keys', icon: 'keyboard', run: 'single-keys', restore: true });
  entries.push({ id: 'copy-link', group: 'commands', label: 'Copy link to this page', keywords: 'share url address clipboard', icon: 'copy', run: 'copy-link', restore: true });
  if (!context.demo) entries.push({ id: 'sign-out', group: 'commands', primary: true, label: 'Sign out', keywords: 'log out logout leave', icon: 'logout', action: 'logout' });
  for (const guide of context.guides ?? []) entries.push({ id: `guide-${guide.id}`, group: 'guides', label: guideQuestion(guide), keywords: guide.keywords, icon: 'help-circle', action: 'help-open', value: guide.id });
  entries.push({ id: 'practice', group: 'commands', label: 'Practice with a made-up task', keywords: 'tutorial tour learn try start help oefenen uitleg', icon: 'play', hash: 'practice', run: 'go' });
  for (const item of items) entries.push(workItemEntry(item, { id: `item-${item.id}`, group: 'items', boost: recentIds.has(`work:${item.id}`) ? 6 : 0 }));
  if (context.sessionsShown) {
    for (const session of sessions) {
      if (!sessionId.test(String(session?.id ?? ''))) continue;
      const status = sessionStatus(session);
      entries.push({ id: `session-${session.id}`, group: 'sessions', label: text(session.title) || 'Untitled session', keywords: 'session', standing: status, icon: status.glyph, tone: status.tone, hash: `session/${session.id}`, run: 'go', boost: recentIds.has(`session:${session.id}`) ? 6 : 0 });
    }
  }
  return entries;
}
