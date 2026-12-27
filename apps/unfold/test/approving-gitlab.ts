import { createServer } from 'node:http';
import { once } from 'node:events';
import type { TestContext } from 'node:test';

type Group = { full_path: string; name: string; archived?: boolean; marked_for_deletion_on?: string };
type Project = { path_with_namespace: string; archived?: boolean; marked_for_deletion_on?: string; id?: number; visibility?: string; permissions?: unknown; lint?: unknown };
type Outcome = { status: number; data: Record<string, unknown> };

/** What the person does at the GitLab a test stands in for: approve with a token, decline, or nothing yet. */
export type ApprovingGitlab = {
  base: string; asked: Record<string, string>[]; exchanged: Record<string, string>[]; revoked: string[]; groups: Group[]; projects: Project[]; pages: string[];
  issue: string; refuseDevice?: Outcome; refuseRevoke?: boolean; answer: Outcome;
  approve(token: string): void;
};

const pending: Outcome = { status: 400, data: { error: 'authorization_pending' } };

/** A GitLab that offers the device authorization grant (RFC 8628), names the groups its one person owns and the projects they maintain, and revokes. */
export async function approvingGitlab(t: TestContext): Promise<ApprovingGitlab> {
  const fake: ApprovingGitlab = {
    base: '', asked: [], exchanged: [], revoked: [], groups: [], projects: [], pages: [], issue: '', answer: pending,
    approve(token) { fake.issue = token; fake.answer = { status: 200, data: { access_token: token, refresh_token: `${token}-refresh`, token_type: 'Bearer', expires_in: 7200, scope: 'api' } }; },
  };
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const data = body ? JSON.parse(body) as Record<string, string> : {};
    const send = ({ status, data: value }: { status: number; data: unknown }) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)); };
    const url = new URL(req.url!, 'http://gitlab.invalid');
    if (req.method === 'POST' && url.pathname === '/oauth/authorize_device') {
      fake.asked.push(data);
      return send(fake.refuseDevice ?? { status: 200, data: { device_code: `device-${fake.asked.length}`, user_code: 'ABCD1234', verification_uri: `${fake.base}/oauth/device`, expires_in: 300, interval: 0.001 } });
    }
    if (req.method === 'POST' && url.pathname === '/oauth/token') { fake.exchanged.push(data); return send(fake.answer); }
    if (req.method === 'POST' && url.pathname === '/oauth/revoke') { fake.revoked.push(data.token); return send({ status: fake.refuseRevoke ? 403 : 200, data: {} }); }
    if (!fake.issue || req.headers.authorization !== `Bearer ${fake.issue}`) return send({ status: 401, data: {} });
    if (url.pathname === '/api/v4/user') return send({ status: 200, data: { id: 41, username: 'ada', web_url: `${fake.base}/ada` } });
    if (url.pathname === '/api/v4/groups' || url.pathname === '/api/v4/projects') {
      fake.pages.push(url.search);
      const size = Number(url.searchParams.get('per_page'));
      const page = Number(url.searchParams.get('page'));
      return send({ status: 200, data: (url.pathname.endsWith('groups') ? fake.groups : fake.projects).slice((page - 1) * size, page * size) });
    }
    const [, name, lint] = /^\/api\/v4\/projects\/([^/]+)(\/ci\/lint)?$/.exec(url.pathname) ?? [];
    const project = name && fake.projects.find(entry => entry.path_with_namespace === decodeURIComponent(name) || String(entry.id) === name);
    if (project && (!lint || project.lint)) return send({ status: 200, data: lint ? project.lint : project });
    send({ status: 404, data: {} });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  fake.base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  t.after(() => { server.close(); server.closeAllConnections(); });
  return fake;
}

/** Waits past the pause GitLab asked for, so that the next look asks it again. */
export const nextLook = () => new Promise(done => setTimeout(done, 5));
