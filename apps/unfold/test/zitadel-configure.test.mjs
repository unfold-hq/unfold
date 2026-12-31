import assert from 'node:assert/strict';
import { test } from 'node:test';
import { configure, groupsAction, roles } from '../ops/zitadel/configure.mjs';

const staging = 'https://staging.example.com';
const production = 'https://unfold.example.com';
const callback = origin => `${origin}/api/auth/oidc/callback`;
const settings = { zitadel: 'https://auth.example.com', token: 'unused', unfold: staging, organizationId: '455000000000000001', applicationName: 'Unfold staging', log() {} };

function broker(t, applications = [], { firstRun = false } = {}) {
  const calls = [];
  const writes = [];
  t.mock.method(globalThis, 'fetch', async (url, { method, body }) => {
    const path = new URL(url).pathname;
    const request = body && JSON.parse(body);
    calls.push(path);
    if (path === '/management/v1/orgs/me') return Response.json({ org: { id: settings.organizationId } });
    if (path.endsWith('/ListProjects')) {
      if (firstRun) return Response.json({});
      const { projectName: name } = request.filters[0].projectNameFilter;
      return Response.json({ projects: [{ name, projectId: name, organizationId: settings.organizationId }] });
    }
    if (path.endsWith('/ListApplications')) {
      assert.equal(request.filters[0].projectIdFilter.projectId, 'Unfold');
      return Response.json({ applications });
    }
    if (method === 'GET' && path === '/admin/v1/settings/oidc') return Response.json({ settings: { accessTokenLifetime: '300s' } });
    if (path.endsWith('/ListProjectRoles')) return Response.json({ projectRoles: Object.keys(roles).map(key => ({ key })) });
    if (path === '/management/v1/actions/_search') return Response.json({ result: [{ name: 'unfoldGroups', id: 'action', script: groupsAction('Unfold') }] });
    if (path === '/management/v1/flows/2') return Response.json({ flow: { triggerActions: ['4', '5'].map(id => ({ triggerType: { id }, actions: [{ id: 'action' }] })) } });
    writes.push({ path, request });
    if (path.endsWith('/CreateProject')) return Response.json({ projectId: request.name });
    if (path.endsWith('/CreateApplication')) {
      const applicationId = String(applications.length + 1);
      const created = { ...request, applicationId, oidcConfiguration: { ...request.oidcConfiguration, clientId: `client-${applicationId}` } };
      applications.push(created);
      return Response.json(created);
    }
    if (path.endsWith('/GenerateClientSecret') || path.endsWith('/UpdateApplication')) return Response.json({});
    assert.fail(`Unexpected request ${method} ${path}`);
  });
  return { calls, writes };
}

test('the first run creates both projects in the pinned organisation and only the requested client', async t => {
  const { writes } = broker(t, [], { firstRun: true });
  await configure(settings);
  assert.deepEqual(writes.map(({ request }) => [request.name, request.organizationId ?? request.projectId]), [
    ['Unfold', settings.organizationId], ['Ploeg', settings.organizationId], ['Unfold staging', 'Unfold'],
  ]);
});

test('an empty or ambiguous application name cannot fall back to the shared client', async t => {
  const { calls } = broker(t);
  for (const applicationName of ['', ' ', ' staging', 'staging ', 'staging\nproduction']) {
    await assert.rejects(configure({ ...settings, applicationName }), /--application-name/);
  }
  assert.deepEqual(calls, []);
});

test('a different organisation stops setup before even reading the instance-wide token lifetime', async t => {
  const { calls } = broker(t);
  await assert.rejects(configure({ ...settings, organizationId: '455000000000000002', setTokenLifetime: true }), /--organization-id/);
  assert.deepEqual(calls, ['/management/v1/orgs/me']);
});

test('a named application with a missing, different or additional redirect stops setup before any write', async t => {
  const app = { name: settings.applicationName };
  const { calls, writes } = broker(t, [app]);
  for (const redirectUris of [undefined, [], [callback(production)], [callback(staging), callback(production)]]) {
    app.oidcConfiguration = { redirectUris };
    await assert.rejects(configure({ ...settings, newSecret: true, setTokenLifetime: true }), /--application-name/);
  }
  assert.ok(!calls.includes('/admin/v1/settings/oidc'));
  assert.deepEqual(writes, []);
});

test('separate applications keep their own redirects and client ids and rotate only the named client', async t => {
  const applications = [];
  const { writes } = broker(t, applications);
  const first = await configure(settings);
  const second = await configure({ ...settings, unfold: production, applicationName: 'Unfold production' });
  assert.deepEqual(applications.map(app => [app.name, app.oidcConfiguration.redirectUris]), [
    ['Unfold staging', [callback(staging)]],
    ['Unfold production', [callback(production)]],
  ]);
  assert.equal(first.settings.signIn.clientId, 'client-1');
  assert.equal(second.settings.signIn.tokenExchange.clientId, 'client-2');
  assert.deepEqual(second.values.ploeg.operator.consumers[0].clientIds, ['client-2']);
  assert.deepEqual(await configure(settings), first);
  assert.equal(writes.length, 2);
  await configure({ ...settings, newSecret: true });
  assert.equal(writes.length, 3);
  assert.match(writes[2].path, /\/GenerateClientSecret$/);
  assert.equal(writes[2].request.applicationId, '1');
});

test('without either option the shared workbench still adds a redirect and keeps its client', async t => {
  const { writes } = broker(t, [{ name: 'Unfold workbench', applicationId: 'legacy', oidcConfiguration: { clientId: 'shared', redirectUris: [callback(production)] } }]);
  const result = await configure({ ...settings, applicationName: undefined, organizationId: undefined });
  assert.equal(result.settings.signIn.clientId, 'shared');
  assert.equal(writes.length, 1);
  assert.match(writes[0].path, /\/UpdateApplication$/);
  assert.deepEqual(writes[0].request.oidcConfiguration.redirectUris, [callback(production), callback(staging)]);
});
