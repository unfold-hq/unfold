import type { FiledIssue, TaskSourceConfig } from '../tasks.ts';
import type { BoardField, IssueFiling, ScopeEntry, TaskBoard, TaskProviderAdapter, TaskRequest } from './registry.ts';
import { authorize } from './repository-issues.ts';
import { apiWebRoot, entries, field, listPage, nativeTaskId, numericId, plainComment, readOne, record, requireSuffix, TaskError, updated, withoutMarks } from './shared.ts';

const clickupTaskId = /^[a-zA-Z0-9_-]{1,128}$/;
const webHost = 'app.clickup.com';
const taskUrl = (id: string): string => `https://${webHost}/t/${encodeURIComponent(id)}`;
const containerId = /^[a-zA-Z0-9_-]{1,64}$/;
const homeList = (value: unknown): string => { const list = value && typeof value === 'object' ? (value as Record<string, unknown>).list : undefined; return list && typeof list === 'object' ? String((list as Record<string, unknown>).id ?? '') : ''; };
const named = (value: unknown): value is Record<string, unknown> & { id: string | number; name: string } => Boolean(value) && typeof value === 'object' && (typeof (value as Record<string, unknown>).id === 'string' || typeof (value as Record<string, unknown>).id === 'number') && containerId.test(String((value as Record<string, unknown>).id)) && typeof (value as Record<string, unknown>).name === 'string' && ((value as Record<string, unknown>).name as string).trim().length > 0;
const mostListed = 500;
const live = (value: Record<string, unknown>) => value.archived !== true;

function containers(value: unknown, key: string, kind: string, project: boolean, children: boolean): ScopeEntry[] {
  const list = record(value)[key];
  if (!Array.isArray(list)) throw new TaskError(502, 'task_response_invalid', 'ClickUp returned an unsupported list of containers.');
  return list.filter(named).filter(live).slice(0, mostListed).map(entry => ({ kind, id: String(entry.id), name: field(entry.name, 500).trim(), project, children }));
}

async function spaceChildren(id: string, request: TaskRequest): Promise<ScopeEntry[]> {
  const folders = (await request(`/space/${encodeURIComponent(id)}/folder`, { archived: 'false' })).value;
  const lists = (await request(`/space/${encodeURIComponent(id)}/list`, { archived: 'false' })).value;
  const visible = containers({ folders: entries(record(folders).folders, mostListed).filter(folder => folder.hidden !== true) }, 'folders', 'folder', false, true);
  return [...visible, ...containers(lists, 'lists', 'list', true, false)];
}

const markedId = /^[0-9a-z]{6,12}$/;
const customId = /^[A-Z][A-Z0-9_]{1,9}-[1-9][0-9]{0,9}$/;
const lookupMisses = new Set([400, 401, 403, 404]);

async function customTask(source: TaskSourceConfig, key: string, workspaces: string[], request: TaskRequest): Promise<string | undefined> {
  for (const workspace of workspaces.slice(0, 3)) {
    const found = await request(`/task/${encodeURIComponent(key)}`, { custom_task_ids: 'true', team_id: workspace }).then(answer => record(answer.value), (error: unknown) => {
      if (error instanceof TaskError && lookupMisses.has(error.status)) return undefined;
      throw error;
    });
    if (found && homeList(found) === source.project && typeof found.id === 'string' && clickupTaskId.test(found.id)) return found.id;
  }
  return undefined;
}

async function workspaceIds(request: TaskRequest): Promise<string[]> {
  return entries(record((await request('/team')).value).teams).map(team => String(team.id ?? '')).filter(id => containerId.test(id));
}

/** ClickUp's own Markdown, tidied for Unfold's renderer: images become links that say so, and the inline HTML ClickUp mixes in (underline, line breaks) becomes plain text. */
export function clickupMarkdown(text: string): string {
  return text
    .replace(/!\[([^\]\n]{0,500})\]\((https?:\/\/[^)\s]{1,2048})\)/g, (_, alt: string, href: string) => `[${alt.trim() ? `Image: ${alt.trim()}` : 'Image'}](${href})`)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(?:u|span|font|mark)(?:\s[^<>]{0,500})?>/gi, '');
}

/** Unfold's report as a ClickUp description: the table of page facts becomes a list, because a table is not among the Markdown ClickUp documents for a description. */
export function clickupDescription(markdown: string): string {
  return markdown.replace(/^\| *\| *\|\n\| --- \| --- \|\n/gm, '').replace(/^\| (.+?) \| (.+) \|$/gm, '- **$1:** $2');
}

/** Markdown as the plain text of a ClickUp comment, which shows its marks as typed characters: links keep their address in brackets. */
export function clickupComment(markdown: string): string {
  return withoutMarks(clickupDescription(markdown).replace(/^_(.+)_$/gm, '$1')).trim();
}

/** Report a problem on ClickUp: a task in a List, a Markdown description, attachments, and its status, tags and comments. Comments are plain text. The token's own account is the user id `GET /user` answers with. */
export const clickupIssues: IssueFiling = {
  bodyFormat: 'markdown',
  loginField: 'user.id',
  describe: project => `ClickUp · List ${project}`,
  async create(_source, target, title, body, call): Promise<FiledIssue> {
    const id = String(record(await call('POST', `/list/${target}/task`, { name: title.replace(/[\r\n]+/g, ' '), markdown_content: clickupDescription(body), notify_all: false })).id ?? '');
    if (!clickupTaskId.test(id)) throw new TaskError(502, 'task_response_invalid', 'The tracker did not answer with a task id.');
    return { id, number: id, url: taskUrl(id) };
  },
  async attach(_source, _target, issue, file, call) {
    const form = new FormData();
    form.append('attachment', new Blob([file.bytes], { type: file.type }), file.name);
    await call('POST', `/task/${encodeURIComponent(issue.id)}/attachment`, form);
    return undefined;
  },
  holds: async (_source, _target, issue) => issue.url === taskUrl(issue.id),
  async state(_source, _target, issue, _version, login, call) {
    const task = record(await call('GET', `/task/${encodeURIComponent(issue.id)}`));
    const listed = record(await call('GET', `/task/${encodeURIComponent(issue.id)}/comment`).catch(() => ({})));
    const comments = entries(listed.comments).map(entry => {
      const user = record(entry.user ?? {});
      const author = String(user.id ?? '');
      return { id: String(entry.id ?? ''), author: String(user.username ?? user.email ?? author), text: plainComment(entry.comment_text, 'text'), at: updated(entry.date, true) ?? '', mine: Boolean(login) && author === login };
    }).filter(comment => comment.text && comment.at).sort((a, b) => a.at.localeCompare(b.at)).slice(-10);
    const type = record(task.status ?? {}).type;
    const closed = task.archived === true || type === 'closed' || type === 'done';
    const closedAt = closed ? updated(task.date_closed ?? task.date_done, true) : undefined;
    return { open: !closed, ...(closedAt ? { closedAt } : {}), labels: entries(task.tags).map(tag => String(tag.name ?? '')).filter(Boolean), assigned: entries(task.assignees).length > 0, comments };
  },
  async comment(_source, _target, issue, body, call) {
    await call('POST', `/task/${encodeURIComponent(issue.id)}/comment`, { comment_text: clickupComment(body), notify_all: false });
  },
};

const fieldKinds: Record<string, BoardField['kind']> = { drop_down: 'choice', labels: 'choice', number: 'number' };
const labelled = (value: Record<string, unknown>) => String(value.name ?? value.label ?? '').trim().slice(0, 200);
const labelsPrefix = 'labels:';

async function ticketTypes(space: string, request: TaskRequest): Promise<{ id: string; name: string }[]> {
  try {
    const all = (await workspaceIds(request)).slice(0, 10);
    let workspace = all.length === 1 ? all[0] : undefined;
    for (const id of workspace ? [] : all) {
      const spaces = entries(record((await request(`/team/${encodeURIComponent(id)}/space`, { archived: 'false' })).value).spaces, mostListed);
      if (spaces.some(entry => String(entry.id) === space)) { workspace = id; break; }
    }
    if (!workspace) return [];
    return entries(record((await request(`/team/${encodeURIComponent(workspace)}/custom_item`)).value).custom_items, mostListed).filter(named).map(type => ({ id: String(type.id), name: labelled(type) }));
  } catch (error) {
    if (error instanceof TaskError && lookupMisses.has(error.status)) return [];
    throw error;
  }
}

/** Written-out work as tasks of a ClickUp List: a Markdown description, a time estimate, one value per choice field and what each task waits on. */
export const clickupBoard: TaskBoard = {
  async shape(project, request) {
    const { name, path, archived, statuses } = await clickup.setup!.describe(project, request);
    const list = record((await request(`/list/${encodeURIComponent(project)}`)).value);
    const fields = entries(record((await request(`/list/${encodeURIComponent(project)}/field`)).value).fields, mostListed).filter(entry => typeof entry.id === 'string' && labelled(entry));
    const usable = fields.flatMap((entry): BoardField[] => {
      const kind = fieldKinds[String(entry.type)];
      if (!kind) return [];
      const options = kind === 'choice' ? entries(record(entry.type_config ?? {}).options, mostListed).filter(option => typeof option.id === 'string' && labelled(option)).map(option => ({ id: String(option.id), name: labelled(option) })) : [];
      if (kind === 'choice' && !options.length) return [];
      return [{ id: entry.type === 'labels' ? `${labelsPrefix}${entry.id}` : String(entry.id), name: labelled(entry), kind, required: entry.required === true, options }];
    });
    const elsewhere = fields.filter(entry => entry.required === true && !fieldKinds[String(entry.type)]).map(labelled);
    return { name, path, archived, status: statuses.find(status => !status.closed)?.name ?? '', fields: usable, types: await ticketTypes(String(record(list.space ?? {}).id ?? ''), request), elsewhere };
  },
  async create(project, { title, body, hours, type, values }, call) {
    const custom_fields = values.map(({ field: { id }, value }) => id.startsWith(labelsPrefix) ? { id: id.slice(labelsPrefix.length), value: [value] } : { id, value });
    const made = record(await call('POST', `/list/${encodeURIComponent(project)}/task`, {
      name: title.replace(/[\r\n]+/g, ' '), markdown_content: body, notify_all: false,
      ...(hours ? { time_estimate: Math.round(hours * 3_600_000) } : {}), ...(type ? { custom_item_id: Number(type) } : {}), ...(custom_fields.length ? { custom_fields } : {}),
    }));
    const id = String(made.id ?? '');
    if (!clickupTaskId.test(id)) throw new TaskError(502, 'task_response_invalid', 'The tracker did not answer with a task id.');
    return { id, number: id, url: taskUrl(id) };
  },
  async find(project, mark, since, request) {
    const answer = record((await request(`/list/${encodeURIComponent(project)}/task`, { page: '0', include_closed: 'true', include_markdown_description: 'true', subtasks: 'true', date_created_gt: String(Date.parse(since) - 60_000) })).value);
    const found = entries(answer.tasks, mostListed).find(task => [task.markdown_description, task.description, task.text_content].some(text => typeof text === 'string' && text.split(mark).slice(1).some(rest => !/^\d/.test(rest))));
    const id = String(found?.id ?? '');
    return clickupTaskId.test(id) ? { id, number: id, url: taskUrl(id) } : undefined;
  },
  async waitsOn(ticket, other, call) { await call('POST', `/task/${encodeURIComponent(ticket)}/dependency`, { depends_on: other }); },
  async waits(ticket, request) {
    const { dependencies } = record((await request(`/task/${encodeURIComponent(ticket)}`)).value);
    return [...new Set(entries(dependencies).filter(entry => entry.task_id === ticket && typeof entry.depends_on === 'string' && clickupTaskId.test(entry.depends_on)).map(entry => String(entry.depends_on)))];
  },
};

/**
 * ClickUp tasks of one home List, read with a personal token or a linked account. Hand-off assigns a team's ClickUp
 * user; a user is found among the List's members and then the Workspace members, by username or email address,
 * because Ploeg routes ClickUp assignees by either. Hand-off notes are plain text and notify nobody.
 */
export const clickup: TaskProviderAdapter = {
  name: 'clickup',
  label: 'ClickUp',
  connectPage: '#settings/connect-clickup',
  descriptionFormat: 'markdown',
  idMark: '#',
  commentsAnswerQuestions: true,
  markPrefix: 'CU-',
  priorities: { names: ['', 'urgent', 'high', 'normal', 'low'], oneIsHighest: true },
  linkedAccount: 'clickup',
  rateLimit: 'ClickUp lets each account ask 100 times a minute on most plans.',
  displayDescription: clickupMarkdown,
  taskId: clickupTaskId,
  apiRoot: (_url, path) => requireSuffix(path, '/api/v2'),
  project(value) {
    if (!numericId.test(value)) throw new Error('ClickUp and Vikunja sources require a positive numeric list or project ID');
    return value;
  },
  webRoot: apiWebRoot,
  issues: clickupIssues,
  board: clickupBoard,
  taskUrl: (_source, id) => taskUrl(id),
  ploegTaskId(candidate) {
    if (candidate.kind === 'mark') return markedId.test(candidate.id) ? candidate.id : undefined;
    return candidate.kind === 'url' && candidate.host === webHost ? /^\/t\/(?:[0-9]{1,20}\/)?([0-9a-z]{6,12})$/.exec(candidate.path)?.[1] : undefined;
  },
  async resolveReference(source, candidate, _webHost, request) {
    const native = clickup.ploegTaskId!(candidate);
    if (native) return { externalId: native };
    if (candidate.kind === 'key') { const id = customId.test(candidate.key) ? await customTask(source, candidate.key, await workspaceIds(request), request) : undefined; return id ? { externalId: id } : undefined; }
    if (candidate.kind !== 'url' || candidate.host !== webHost) return undefined;
    const custom = /^\/t\/([0-9]{1,20})\/([A-Z][A-Z0-9_]{1,9}-[1-9][0-9]{0,9})$/.exec(candidate.path);
    const id = custom ? await customTask(source, custom[2], [custom[1]], request) : undefined;
    return id ? { externalId: id } : undefined;
  },
  headers: (source, headers) => authorize(source, headers, ''),
  parse(source, value, limit) {
    const id = nativeTaskId(clickupTaskId, value.id);
    if (String(record(value.list).id) !== source.project) throw new TaskError(404, 'task_outside_source', 'This task is outside the configured home list.');
    const title = field(value.name, 500);
    const description = field(value.markdown_description ?? value.text_content ?? value.description, limit, true);
    const { type, status: name } = record(value.status);
    const status = value.archived === true || type === 'closed' || type === 'done' ? 'closed' : type === 'open' || type === 'custom' || type === 'unstarted' ? 'open' : 'unknown';
    const column = status === 'open' && typeof name === 'string' ? name.trim().toLowerCase() : '';
    const boardReadiness = column === 'ready' ? 'ready' : ['backlog', 'needs you', 'in progress', 'in review'].includes(column) ? 'hold' : undefined;
    const updatedAt = updated(value.date_updated, true);
    const nativeRevision = value.date_updated !== undefined && value.date_updated !== null ? field(String(value.date_updated), 128) : undefined;
    return { id, title, description, status, boardReadiness, updatedAt, nativeRevision, project: source.project };
  },
  details(_source, value, read) {
    const priority = value.priority && typeof value.priority === 'object' ? Number((value.priority as Record<string, unknown>).id) : NaN;
    return { labels: read.labels(value.tags, 'name', 'tag_bg'), assignees: read.people(value.assignees, 'username', 'email'), priority: Number.isSafeInteger(priority) && priority > 0 && priority <= 100 ? priority : undefined, dueAt: read.date(value.due_date, true), identifier: read.label(value.custom_id, 64) };
  },
  list: (source, page, reading) => listPage(page, reading, {
    path: `/list/${source.project}/task`,
    query: { page: String(page - 1), include_closed: 'false', include_timl: 'false', include_markdown_description: 'true', subtasks: 'true', order_by: 'updated', reverse: 'true' },
    pageSize: 100,
    tasks: value => record(value).tasks,
    skip: value => homeList(value) !== source.project,
    lastPage: value => typeof record(value).last_page === 'boolean' ? record(value).last_page === true : undefined,
  }),
  read: (_source, id, truncate, reading) => readOne(id, truncate, reading, `/task/${encodeURIComponent(id)}`, { include_markdown_description: 'true' }),
  setup: {
    levels: [{ kind: 'workspace', label: 'Workspace' }, { kind: 'space', label: 'Space' }, { kind: 'folder', label: 'Folder' }, { kind: 'list', label: 'List' }],
    async children(parent, request) {
      if (!parent) return containers((await request('/team')).value, 'teams', 'workspace', false, true);
      if (!containerId.test(parent.id)) throw new TaskError(400, 'setup_scope_invalid', 'Choose a Workspace, Space or Folder from the list.');
      if (parent.kind === 'workspace') return containers((await request(`/team/${encodeURIComponent(parent.id)}/space`, { archived: 'false' })).value, 'spaces', 'space', false, true);
      if (parent.kind === 'space') return spaceChildren(parent.id, request);
      if (parent.kind === 'folder') return containers((await request(`/folder/${encodeURIComponent(parent.id)}/list`, { archived: 'false' })).value, 'lists', 'list', true, false);
      throw new TaskError(400, 'setup_scope_invalid', 'Choose a Workspace, Space or Folder from the list.');
    },
    async describe(project, request) {
      const value = record((await request(`/list/${encodeURIComponent(project)}`)).value);
      if (String(value.id ?? '') !== project) throw new TaskError(502, 'task_response_invalid', 'ClickUp returned a different List than requested.');
      const folder = value.folder && typeof value.folder === 'object' ? value.folder as Record<string, unknown> : {};
      const space = value.space && typeof value.space === 'object' ? value.space as Record<string, unknown> : {};
      const path = [typeof space.name === 'string' ? space.name : '', folder.hidden === true || typeof folder.name !== 'string' ? '' : folder.name].map(part => part.trim()).filter(Boolean).map(part => part.slice(0, 200));
      const statuses = entries(value.statuses).filter(status => typeof status.status === 'string' && status.status.trim()).map(status => ({ name: String(status.status).slice(0, 100), closed: status.type === 'closed' || status.type === 'done' }));
      return { name: field(value.name, 500).trim(), path, archived: value.archived === true, statuses };
    },
    async account(request) {
      const user = record(record((await request('/user')).value).user);
      return [user.username, user.email].find((name): name is string => typeof name === 'string' && name.trim().length > 0)?.trim().slice(0, 255);
    },
    serviceAccount: {
      noun: 'ClickUp user',
      steps: [
        'Invite a new member to your ClickUp Workspace with an email address your agency controls, such as unfold@your-agency.example. Make it a Member rather than a guest, so it can open the Lists you connect. On a paid plan a Member takes a seat.',
        'Accept the invitation and sign in to ClickUp as that user.',
        'Open the avatar menu, then Settings › Apps. Under API Token choose Generate, and copy the token. It starts with pk_.',
        'Give that user access to every List you connect here.',
        'Paste the token below. Unfold checks it, stores it encrypted and never shows it again.',
      ],
      docs: 'https://developer.clickup.com/docs/authentication',
      tokenLabel: 'API token of that ClickUp user',
      tokenPattern: /^pk_[A-Za-z0-9_]{8,200}$/,
      tokenShape: 'a ClickUp personal API token, which starts with pk_',
      member: {
        why: 'ClickUp has no bot accounts, so Unfold needs a member of its own, which takes one seat. With your own token, Unfold’s comments would look like yours, and its work would stop when you leave.',
        steps: [
          'Invite a new address, such as unfold@your-company.example, to your ClickUp Workspace as a Member. Give it access to the Lists Unfold may work in.',
          'Accept that invitation in a private browser window, so you are signed in there as the new member.',
          'In that window, open the avatar menu, then Settings › Apps. Choose Generate under API Token and copy the token.',
        ],
        signInStep: 'Open this page in that same window and choose Sign in to ClickUp.',
      },
    },
  },
  handoff: {
    commentFormat: 'text',
    handles: user => [user.username, user.email].filter((name): name is string => typeof name === 'string' && name.length > 0).map(name => name.toLowerCase()),
    personHandles: person => (person.name ? [person.username, person.name] : [person.username]).map(name => name.toLowerCase()),
    async project(_source, id, request) {
      const list = String(record(record((await request(`/task/${encodeURIComponent(id)}`)).value).list).id ?? '');
      return numericId.test(list) ? list : undefined;
    },
    userLookups: source => [[`/list/${source.project}/member`, {}, value => entries(record(value).members, mostListed)], ['/team', {}, value => entries(record(value).teams).flatMap(team => entries(team.members, mostListed)).map(member => member.user && typeof member.user === 'object' && !Array.isArray(member.user) ? member.user as Record<string, unknown> : {})]],
    setAssignee: (_source, id, userId, assigned, write) => write('PUT', `/task/${encodeURIComponent(id)}`, { assignees: { add: assigned ? [userId] : [], rem: assigned ? [] : [userId] } }),
    comment: (_source, id, body, write) => write('POST', `/task/${encodeURIComponent(id)}/comment`, { comment_text: body, notify_all: false }),
  },
};
