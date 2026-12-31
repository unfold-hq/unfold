import { escape } from './dom.js';
import { waitNote } from './elapsed.js';
import { listPicker } from './list-picker.js';
import { andList } from './format.js';
import { button, callout, card, cluster, field, form, guidedSteps, pickList, skeleton, stack } from '../components/index.js';
import { capWording } from '../connections.js';
import { linkOwnButton, nameOf, ownAccountProblem } from './own-account.js';
import { administrator, anAdministrator } from './administrators.js';

const shownAtOnce = 50;
const searchFrom = 9;
const agentsWork = 'Agents read your code and open pull requests there. Nothing is merged without you.';

/** The accounts of every forge or tracker in `tools` that work now, each with its tool. */
export const accountsOf = tools => tools.flatMap(tool => tool.accounts.map(account => ({ ...account, tool })));

const yours = ({ choice }, options) => !choice.key || options.repositories.some(({ key, yours: mine }) => key === choice.key && mine);
const choosesLists = ({ repository }, options) => options.manage ? options.trackers.length > 0 : Boolean(repository && yours(repository, options)) && accountsOf(options.trackers).length > 0;

/** The steps this person answers: a List is asked only of whoever may send its work to the repository they chose. */
export const stepsOf = (draft, options) => choosesLists(draft, options) ? ['code', 'tasks', 'finish'] : ['code', 'finish'];

const answered = { code: draft => Boolean(draft.repository), tasks: draft => Boolean(draft.tasks), finish: () => false };

/** The step that is open: the one a person opened again, else the first without an answer. */
export function openStep(draft, options) {
  const steps = stepsOf(draft, options);
  return steps.includes(draft.open) ? draft.open : steps.find(step => !answered[step](draft)) ?? 'finish';
}

/** A project name out of a repository path: its last part, in words. */
export function nameFrom(repository) {
  const words = String(repository ?? '').split('/').at(-1).replace(/[-_.\s]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The Teams a project can name. With a List only a Team that has a spend cap can take its tasks. */
export const teamsFor = (draft, options) => options.teams.filter(team => !draft.list || team.spendCap);

/** The Team that takes tasks from the most Lists already, or none while no Team does: it is known to work, so a new project needs no Team of its own. */
const provenTeam = teams => teams.reduce((best, team) => (team.lists ?? 0) > (best?.lists ?? 0) ? team : best, null);

const addsFromScreen = draft => Boolean(draft.list || (draft.repository && !draft.repository.choice.key));

/** The Tenants a project can go to. A repository or List added from the screen belongs to the installation's own Tenant. */
export const tenantsFor = (draft, options) => addsFromScreen(draft) ? options.tenants.filter(tenant => tenant === options.home) : options.tenants;

/** The draft with the answers that have one possibility filled in, the Team that takes Lists already when there are several, and without a List, Team or Tenant that is not offered. */
export function withOnlyChoices(chosen, options) {
  const draft = chosen.repository && !choosesLists(chosen, options) ? { ...chosen, tasks: '', list: null } : chosen;
  const offered = teamsFor(draft, options);
  const teams = offered.map(team => team.id);
  const tenants = tenantsFor(draft, options);
  return { ...draft, team: teams.includes(draft.team) ? draft.team : teams.length === 1 ? teams[0] : provenTeam(offered)?.id ?? '', tenant: tenants.includes(draft.tenant) ? draft.tenant : tenants.includes(options.home) ? options.home : tenants[0] ?? '' };
}

/**
 * Every repository a project can take, in one list: first those Ploeg knows, then those the connected accounts reach,
 * each once and through an account that may write to it when there is one, before all the account it has to itself.
 * @param {object} options A `GET /api/client-projects/options` answer.
 * @param {Record<string, { repositories?: object[], more?: boolean, error?: string }>} reached What each forge account reaches, by account id.
 * @param {string[]} [named] The keys the project names already.
 */
export function repositoryChoices(options, reached, named = []) {
  const known = options.repositories.map(({ key, name, projects }) => ({ id: `key:${key}`, name, usable: !named.includes(key), note: named.includes(key) ? 'In this project' : projects.length ? `Also in ${projects.join(', ')}` : '', choice: { key } }));
  const names = new Set(options.repositories.map(({ forge, name }) => `${forge}:${name.toLowerCase()}`));
  const others = accountsOf(options.forges).flatMap(({ id, tool, repository: only }) => (reached[id]?.repositories ?? []).filter(entry => !names.has(`${tool.kind}:${entry.repository.toLowerCase()}`)).map(entry => ({ id: `${tool.kind}:${id}:${entry.repository}`, name: entry.repository, usable: entry.canWrite, own: Boolean(only), note: entry.canWrite ? '' : 'Unfold may only read it', choice: { forge: tool.kind, connection: id, repository: entry.repository } })));
  const byName = (one, other) => one.name.localeCompare(other.name);
  const usableFirst = (one, other) => Number(other.usable) - Number(one.usable);
  const reachedOnce = new Map();
  for (const { own, ...entry } of others.sort((one, other) => usableFirst(one, other) || Number(other.own) - Number(one.own))) {
    const place = `${entry.choice.forge}:${entry.name.toLowerCase()}`;
    if (!reachedOnce.has(place)) reachedOnce.set(place, entry);
  }
  return [...known.sort(byName), ...[...reachedOnce.values()].sort((one, other) => usableFirst(one, other) || byName(one, other))];
}

const connectedName = tools => andList(tools.map(tool => tool.name));
const own = options => options.forges.flatMap(tool => tool.you ?? []);

const leave = (tool, label, variant = 'secondary') => button({ label, size: 'sm', variant, href: tool.href, action: 'project-leave' });

function repair(tool, what) {
  if (tool.state === 'waiting') return callout({ tone: 'attention', title: `An owner still has to approve Unfold on ${tool.name}`, body: `<p>After that you choose ${what} here.</p>` });
  if (!tool.href) return tool.state === 'broken' ? callout({ tone: 'attention', title: `Unfold can no longer reach ${tool.name}`, body: `<p>${escape(anAdministrator())} repairs it. Until then you choose from what is here.</p>` }) : '';
  if (tool.lost?.length) return callout({ tone: 'neutral', title: `Unfold can no longer reach ${tool.name} as ${andList(tool.lost)}`, body: `<p>You can choose ${what} of your other ${tool.accounts.length === 1 ? 'account' : 'accounts'} here.</p>`, actions: leave(tool, `Repair ${tool.name}`) });
  return tool.state === 'broken' ? callout({ tone: 'attention', title: `Unfold can no longer reach ${tool.name}`, body: `<p>Repair the connection to choose ${what} from it.</p>`, actions: leave(tool, `Repair ${tool.name}`, 'primary') }) : '';
}

function repositoryList(choices, query, reading) {
  const wanted = query.trim().toLowerCase();
  const found = wanted ? choices.filter(choice => choice.name.toLowerCase().includes(wanted)) : choices;
  const search = choices.length >= searchFrom || wanted ? field({ id: 'project-repository-query', label: 'Find a repository', type: 'search', value: query, autocomplete: 'off', spellcheck: false, data: { projectQuery: '' } }) : '';
  const items = found.slice(0, shownAtOnce).map(({ id, name, usable, note }) => ({ icon: 'branch', title: name, note, ...(usable ? { action: 'project-pick-repository', data: { choice: id } } : {}) }));
  const empty = wanted ? `No repository has “${query.trim()}” in its name.` : 'There is no repository here that Unfold may see.';
  const more = found.length > shownAtOnce ? `<p class="meta">Showing ${shownAtOnce} of ${found.length}. Type part of a name to find the others.</p>` : '';
  return `${search}${pickList({ itemsId: 'project-repositories', label: 'Repositories', items, empty, reading: reading ? skeleton({ rows: 2 }) : '' })}${more}`;
}

const maintainsNothing = you => `You maintain no repository in ${nameOf(you.provider)}. A Maintainer of the code or ${administrator()} adds it.`;
const lookAgain = button({ id: 'project-look', label: 'Look again', icon: 'refresh', size: 'sm', variant: 'ghost', action: 'project-look' });

function connectCode(options) {
  const connectable = options.forges.filter(tool => tool.href && tool.state === 'absent');
  const unlinked = own(options).find(you => you.state === 'unlinked');
  if (unlinked) return `<p>${agentsWork}</p><p>Link your own ${escape(nameOf(unlinked.provider))} account, and choose from the repositories you maintain there.</p>${cluster([linkOwnButton(unlinked, 'primary')])}`;
  const without = own(options).find(you => you.state === 'nothing');
  if (without) return `<p>${escape(maintainsNothing(without))}</p>${cluster([lookAgain])}`;
  if (!options.manage) return `<p>There is no repository here yet. Ask ${escape(administrator())} to connect one.</p>`;
  if (!connectable.length) return '<p>This installation connects no code from the screen. The person who installed Unfold adds the repositories.</p>';
  return `<p>${agentsWork}</p>${cluster(connectable.map(tool => leave(tool, `Connect ${tool.name}`, connectable.length === 1 ? 'primary' : 'secondary')))}`;
}

function missingOwnRepository(options) {
  const unlinked = own(options).find(you => you.state === 'unlinked');
  if (unlinked) return missing(['Not in the list?', `Link your own ${nameOf(unlinked.provider)} account, and the repositories you maintain there show up too.`], [linkOwnButton(unlinked, 'ghost')]);
  const linked = options.forges.filter(tool => tool.you?.state === 'linked');
  const without = own(options).find(you => you.state === 'nothing');
  if (!linked.length) return missing(['Not in the list?', without ? maintainsNothing(without) : `${anAdministrator()} adds it.`], without ? [lookAgain] : []);
  if (!linked.some(tool => reachesMore(tool.accounts))) return missing(['Not in the list?', `${anAdministrator()} connects it in ${connectedName(linked)} first.`], [lookAgain]);
  return missing(['Not in the list?', `It shows up once you are Maintainer of it in ${connectedName(linked)}. Are you already? Then ${administrator()} looks at what Unfold may reach there.`], [lookAgain]);
}

const missing = (sentences, actions) => stack([`<p class="meta">${escape(sentences.join(' '))}</p>`, actions.length ? cluster(actions) : ''].filter(Boolean), { gap: 'sm' });

const reachesMore = accounts => accounts.find(({ repository }) => !repository);

function connectMoreOfGitlab(accounts) {
  const wide = reachesMore(accounts);
  return wide ? `Connect more of GitLab, or make ${wide.account || 'the Unfold account'} a Maintainer of it there.` : 'Connect more of GitLab, and choose it there.';
}

function missingRepository(options) {
  if (!options.manage) return missingOwnRepository(options);
  const connected = options.forges.filter(tool => tool.href && tool.accounts.length);
  const others = options.forges.filter(tool => tool.href && tool.state === 'absent');
  if (!connected.length && !others.length) return '';
  const access = connected.map(({ kind, name, accounts }) => kind === 'gitlab' ? connectMoreOfGitlab(accounts) : `Give Unfold access to it on ${name}.`);
  const actions = [
    ...(connected.length ? [lookAgain] : []),
    ...connected.map(tool => leave(tool, tool.kind === 'gitlab' ? 'Connect more of GitLab' : `Change access on ${tool.name}`, 'ghost')),
    ...others.map(tool => leave(tool, `Connect ${tool.name}`, 'ghost')),
  ];
  return missing(['Not in the list?', ...access], actions);
}

/**
 * Chooses the repository a project works in, from everything the installation reaches, or connects a forge first.
 * @param {{ options: object, reached: object, query: string, named?: string[] }} view
 */
export function repositoryPicker({ options, reached, query, named = [] }) {
  const accounts = accountsOf(options.forges);
  const reading = accounts.some(({ id }) => !reached[id] || reached[id].more);
  const choices = repositoryChoices(options, reached, named);
  const repairs = options.forges.map(tool => repair(tool, 'repositories')).join('') + own(options).map(ownAccountProblem).join('');
  if (!choices.length && !accounts.length) return repairs || connectCode(options);
  const failed = accounts.filter(({ id }) => reached[id]?.error).map(({ id, account, tool }) => callout({ tone: 'attention', title: `Unfold could not read the repositories of ${account || tool.name}`, body: `<p>${escape(reached[id].error)}</p>`, actions: button({ label: 'Try again', icon: 'refresh', size: 'sm', action: 'project-look' }) })).join('');
  return `${repairs}${failed}${repositoryList(choices, query, reading)}${missingRepository(options)}`;
}

function accountChoice(accounts, chosen) {
  if (accounts.length < 2) return '';
  return field({ id: 'project-tracker-account', label: 'Account', type: 'select', value: chosen, data: { projectTracker: '' }, options: accounts.map(({ id, account, tool }) => ({ value: id, label: `${tool.name}, ${account || id}` })) });
}

/**
 * Chooses the List agents take their tasks from, or connects a tracker first.
 * @param {{ options: object, picker: object }} view
 */
export function taskPicker({ options, picker }) {
  const accounts = accountsOf(options.trackers);
  const repairs = options.trackers.map(tool => repair(tool, 'the List')).join('');
  const account = accounts.find(entry => entry.id === picker.account) ?? accounts[0];
  if (account) {
    const taken = new Map(options.lists.filter(list => list.connection === account.id).map(list => [list.id, list.project]));
    return `${repairs}<p>Agents start on the tasks you assign to <strong>${escape(account.account || 'the Unfold member')}</strong> in this List.</p>${accountChoice(accounts, account.id)}${listPicker(picker, { top: account.tool.name, taken })}`;
  }
  if (!options.manage) return repairs || `<p>No tracker is connected here yet. ${escape(anAdministrator())} connects it once; after that you choose the List here.</p>`;
  const connectable = options.trackers.filter(tool => tool.href && tool.state === 'absent');
  return repairs || (connectable.length ? `<p>Assign a task to Unfold in your tracker, and an agent starts on it.</p>${cluster(connectable.map(tool => leave(tool, `Connect ${tool.name}`, 'primary')))}` : '');
}

const taskStep = view => `${taskPicker(view)}${cluster([button({ id: 'project-here', label: 'Without a List: I start work in Unfold', variant: 'ghost', action: 'project-start-here' })])}`;

const capLine = team => team.spendCap ? `At most ${capWording(team.spendCap)}.` : team.spendCap === null ? 'It has no spending limit yet.' : '';

const sharedWith = team => team.projects?.length ? `It also works on ${andList(team.projects)}${team.spendCap ? ', within the same limit' : ''}.` : '';
const aboutTeam = team => [capLine(team), sharedWith(team)].filter(Boolean).join(' ');

function teamField(draft, offered) {
  const teams = teamsFor(draft, offered);
  if (!teams.length) {
    const missing = offered.teams.length ? { title: 'No Team has a spending limit yet', text: 'Tasks from a List only go to a Team that cannot overspend. The person who installed Unfold sets the limit.' } : { title: 'There is no Team of agents yet', text: 'The person who installed Unfold adds one.' };
    return callout({ tone: 'attention', title: missing.title, body: `<p>${missing.text}</p>` });
  }
  const chosen = teams.find(team => team.id === draft.team);
  if (teams.length === 1) return `<p>Team <strong>${escape(teams[0].id)}</strong> does the work. ${escape(aboutTeam(teams[0]))}</p>`;
  const options = [...(chosen ? [] : [{ value: '', label: 'Choose a Team' }]), ...teams.map(team => ({ value: team.id, label: team.id }))];
  return field({ id: 'project-team', label: 'Team', type: 'select', value: chosen?.id ?? '', options, data: { projectField: 'team' }, hint: chosen && aboutTeam(chosen) || 'The agents that do the work.' });
}

function tenantField(draft, options) {
  const tenants = tenantsFor(draft, options);
  if (tenants.length < 2) return '';
  return field({ id: 'project-tenant', label: 'Tenant', type: 'select', value: draft.tenant, options: tenants.map(name => ({ value: name, label: name })), data: { projectField: 'tenant' } });
}

/** Whether the project can be made: it has a name, and a Team where there is one to choose. */
export const canCreate = (draft, options) => Boolean(draft.name.trim() && draft.repository) && (Boolean(draft.team) || (!draft.list && !options.teams.length));

function finishStep({ draft, options, busy, busySince, problem }) {
  const name = field({ id: 'project-name', name: 'name', label: 'Name', value: draft.name, maxlength: 80, required: true, autocomplete: 'off', data: { projectName: '' } });
  const create = button({ id: 'project-create', type: 'submit', label: 'Create project', variant: 'primary', disabled: !canCreate(draft, options), busy: busy === 'create' });
  const waits = busy === 'create' ? waitNote(`Unfold connects ${draft.repository.name}${draft.list ? ` and ${draft.list.name}` : ''}.`, busySince) : '';
  return form({ name: 'project-create', fields: [name, teamField(draft, options), tenantField(draft, options)].filter(Boolean), error: problem ? `The project was not made. ${problem}` : '', actions: [create], noteHtml: waits });
}

const titles = { code: 'Where is the code?', tasks: 'Where do the tasks come from?', finish: 'Name the project' };
const answers = { code: draft => draft.repository.name, tasks: draft => draft.list?.name ?? 'You start work in Unfold' };
const bodies = { code: repositoryPicker, tasks: taskStep, finish: finishStep };

const changeable = (step, answer) => `<span>${escape(answer)}</span> ${button({ label: 'Change', ariaLabel: `Change: ${titles[step]}`, variant: 'ghost', size: 'xs', action: 'project-step', data: { step } })}`;

function projectStep(view, step) {
  const { draft, options } = view;
  const now = step === openStep(draft, options);
  const done = !now && answered[step](draft);
  return { id: `project-step-${step}`, title: titles[step], state: done ? 'done' : now ? 'now' : 'todo', resultHtml: done ? changeable(step, answers[step](draft)) : '', body: now ? bodies[step](view) : '' };
}

const cannotMake = text => callout({ tone: 'neutral', title: 'You cannot make a project', body: `<p>${escape(text)}</p>` });
const unread = error => callout({ tone: 'danger', title: 'Unfold could not open this page', body: `<p role="alert">${escape(error)}</p>`, actions: button({ label: 'Try again', icon: 'refresh', size: 'sm', action: 'project-reload' }) });

/**
 * The New project page: where the code is, where the tasks come from and a name, one question open at a time.
 * @param {{ options: object|null, error: string, denied?: string, draft: object, reached: object, query: string, picker: object, busy: string, busySince: number, problem: string }} view
 */
export function newProjectMarkup(view) {
  const { options, error, denied = '' } = view;
  if (denied) return cannotMake(denied);
  if (!options) return error ? unread(error) : skeleton({ rows: 4 });
  if (!options.tenants.length) return cannotMake('Ask an operator or administrator to make one.');
  const steps = guidedSteps(stepsOf(view.draft, options).map(step => projectStep(view, step)), { label: 'New project' });
  return card({ body: steps });
}

/**
 * Adds one repository or one List to a project that exists.
 * @param {object} view The state of {@link newProjectMarkup}, with `named`, the repositories the project has.
 * @param {'code'|'tasks'} what
 */
export function addToProjectMarkup(view, what) {
  const { options, error, problem, busy, busySince } = view;
  if (!options) return error ? unread(error) : skeleton({ rows: 4 });
  const failure = problem ? callout({ tone: 'danger', title: what === 'code' ? 'This repository was not added' : 'This List was not added', body: `<p role="alert">${escape(problem)}</p>` }) : '';
  if (busy) return card({ body: waitNote(what === 'code' ? 'Unfold adds the repository.' : 'Unfold adds the List.', busySince) });
  return `${failure}${card({ body: stack([what === 'code' ? repositoryPicker(view) : taskPicker(view)]) })}`;
}

/** What a draft is sent as. */
export function setupBody(draft) {
  return { name: draft.name.trim(), team: draft.team, ...(draft.tenant ? { tenant: draft.tenant } : {}), repository: draft.repository.choice, ...(draft.list ? { list: draft.list } : {}) };
}
