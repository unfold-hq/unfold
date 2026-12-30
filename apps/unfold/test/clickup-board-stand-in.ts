import { once } from 'node:events';
import { createServer } from 'node:http';

export type BoardTask = { id: string; list: string; name: string; markdown_content: string; time_estimate?: number; custom_item_id?: number; custom_fields?: { id: string; value: unknown }[]; assignees?: unknown; created: number };

/** A ClickUp that keeps the tasks and dependencies it is given: two Workspaces, two Lists, choice, number, label and people fields. `answers` can hold a refusal, a hang or a lost answer for the next creates. */
export async function clickupBoardStandIn({ token = 'pk_1_BOARD', pause = 0 } = {}) {
  const tasks: BoardTask[] = [];
  const waits: [string, string][] = [];
  const answers: ('refuse' | 'limit' | 'lose')[] = [];
  const statuses = [{ status: 'backlog', type: 'open' }, { status: 'done', type: 'closed' }];
  const lists: Record<string, object> = {
    777: { id: '777', name: 'Backlog planner', folder: { id: '51', name: 'Planner', hidden: false }, space: { id: '901', name: 'Clients' }, archived: false, statuses },
    778: { id: '778', name: 'Try-out', folder: { id: '51', name: 'Planner', hidden: false }, space: { id: '901', name: 'Clients' }, archived: false, statuses },
  };
  const fields = [
    { id: 'f-client', name: 'Client', type: 'drop_down', required: true, type_config: { options: [{ id: 'o-acme', name: 'Acme' }, { id: 'o-beta', name: 'Beta' }] } },
    { id: 'f-hours', name: 'Kind of hours', type: 'drop_down', type_config: { options: [{ id: 'o-dev', name: 'Development' }, { id: 'o-des', name: 'Design' }] } },
    { id: 'f-order', name: 'Order', type: 'number', type_config: {} },
    { id: 'f-area', name: 'Area', type: 'labels', type_config: { options: [{ id: 'l-web', label: 'Web' }] } },
    { id: 'f-owner', name: 'Owner', type: 'users', required: true, type_config: {} },
    { id: 'f-ok', name: 'Approved by client', type: 'checkbox', type_config: {} },
  ];
  const server = createServer(async (incoming, response) => {
    let raw = '';
    for await (const chunk of incoming) raw += chunk;
    if (pause) await new Promise(resolve => setTimeout(resolve, pause));
    const reply = (status: number, value: unknown) => { response.writeHead(status, { 'content-type': 'application/json' }); response.end(JSON.stringify(value)); };
    if (incoming.headers.authorization !== token) return reply(401, { err: 'Token invalid' });
    const url = new URL(incoming.url ?? '/', 'http://clickup.invalid');
    const path = url.pathname.replace('/api/v2', '');
    const at = `${incoming.method} ${path}`;
    if (at === 'GET /user') return reply(200, { user: { id: 1, username: 'Ada Lovelace', email: 'ada@acme.example' } });
    if (at === 'GET /team') return reply(200, { teams: [{ id: '9000', name: 'Other' }, { id: '9001', name: 'Acme agency' }] });
    if (at === 'GET /team/9000/space') return reply(200, { spaces: [] });
    if (at === 'GET /team/9001/space') return reply(200, { spaces: [{ id: '901', name: 'Clients' }] });
    if (at === 'GET /team/9001/custom_item') return reply(200, { custom_items: [{ id: 1001, name: 'Change request' }, { id: 1002, name: 'Bug' }] });
    if (at === 'GET /space/901/folder') return reply(200, { folders: [{ id: '51', name: 'Planner', hidden: false }] });
    if (at === 'GET /space/901/list') return reply(200, { lists: [] });
    if (at === 'GET /folder/51/list') return reply(200, { lists: Object.values(lists) });
    const list = /^\/list\/(\d+)(\/field|\/task)?$/.exec(path);
    if (list && lists[list[1]]) {
      if (incoming.method === 'GET' && !list[2]) return reply(200, lists[list[1]]);
      if (incoming.method === 'GET' && list[2] === '/field') return reply(200, { fields });
      if (incoming.method === 'GET') return reply(200, { tasks: tasks.filter(task => task.list === list[1] && task.created > Number(url.searchParams.get('date_created_gt') ?? 0)).map(task => ({ ...task, markdown_description: task.markdown_content })), last_page: true });
      const answer = answers.shift();
      if (answer === 'refuse') return reply(403, { err: 'No access' });
      if (answer === 'limit') return reply(429, { err: 'Rate limit reached' });
      const task = { ...JSON.parse(raw), id: `86t${String(tasks.length + 1).padStart(4, '0')}`, list: list[1], created: Date.now() } as BoardTask;
      tasks.push(task);
      if (answer === 'lose') { incoming.socket.destroy(); return; }
      return reply(200, { id: task.id });
    }
    const dependency = /^POST \/task\/([^/]+)\/dependency$/.exec(at);
    if (dependency) { waits.push([dependency[1], JSON.parse(raw).depends_on]); return reply(200, {}); }
    reply(404, { err: 'Not found' });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('The stand-in did not start.');
  return { token, tasks, waits, answers, fields, url: `http://127.0.0.1:${address.port}`, close: () => new Promise<void>(done => { server.closeAllConnections(); server.close(() => done()); }) };
}
