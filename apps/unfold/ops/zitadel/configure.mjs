#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

/** The longest access token lifetime Ploeg accepts for a person token unless `personTokens.maxLifetime` says otherwise. */
export const longestTokenSeconds = 300;
/** The key that holds the application's client secret in the Secret `unfold-credentials`, as `scripts/install-values.ts` names it. */
export const clientSecretEnv = 'UNFOLD_EXCHANGE_CLIENT_SECRET';

/** What a person can hold in Unfold, as the role keys `configure` makes in Zitadel; each key arrives in Unfold and Ploeg as a group. */
export const roles = {
  'unfold-admins': 'Unfold: administrator',
  'unfold-operators': 'Unfold: operator',
  'unfold-viewers': 'Unfold: viewer',
  'unfold/default/admin': 'Default Tenant: Admin',
  'unfold/default/member': 'Default Tenant: Developer',
  'unfold/default/viewer': 'Default Tenant: Viewer',
};
const administratorRoles = ['unfold-admins', 'unfold/default/admin'];

const actionName = 'unfoldGroups';
const tokenFlow = '2';
const tokenTriggers = { 'pre userinfo creation': '4', 'pre access token creation': '5' };

/** The Zitadel action that lists a person's roles in the Unfold project, and in no other project, as `groups`. */
export function groupsAction(unfoldProject) {
  return `function ${actionName}(ctx, api) {
  var held = ctx.v1.user.grants;
  var groups = [];
  if (held && held.grants) held.grants.forEach(function (grant) {
    if (grant.projectId === '${unfoldProject}') grant.roles.forEach(function (role) { if (groups.indexOf(role) < 0) groups.push(role); });
  });
  api.v1.claims.setClaim('groups', groups);
}`;
}

const scopes = ploegProject => ['openid', 'email', 'profile', 'offline_access', `urn:zitadel:iam:org:project:id:${ploegProject}:aud`];
const tokenUrl = zitadel => `${zitadel}/oauth/v2/token`;

/** The `signIn` part of an installation's settings file (`docs/contracts/installation.v1.schema.json`). */
export function signInSettings({ zitadel, clientId, ploegProject }) {
  return { signIn: { issuer: zitadel, clientId, name: 'Zitadel', scopes: scopes(ploegProject), tokenExchange: { url: tokenUrl(zitadel), clientId, audience: ploegProject } } };
}

/**
 * The same sign-in as Helm values, for an installation whose values are written by hand: exactly what the settings file
 * becomes. Helm replaces a list whole, so Unfold's consumer entry is complete here.
 */
export function helmValues({ zitadel, unfold, clientId, ploegProject, team }) {
  const administrators = { groups: ['unfold-admins'] };
  return {
    auth: { localLogin: false },
    config: {
      auth: { oidc: { issuer: zitadel, clientId, clientSecretEnv, displayName: 'Zitadel', scopes: scopes(ploegProject) } },
      ploeg: { personTokens: { tokenUrl: tokenUrl(zitadel), clientId, clientSecretEnv, audience: ploegProject } },
    },
    ploeg: {
      operator: {
        attribution: 'proven',
        personTokens: { issuer: zitadel, audience: 'urn:unfold:no-shared-audience' },
        consumers: [{
          name: 'unfold',
          tokenSecret: { name: 'ploeg-operator-unfold', key: 'token' },
          teams: [team],
          execute: true,
          maxBudgetUsd: 5,
          readTrackers: ['*'],
          audiences: [ploegProject],
          clientIds: [clientId],
          requireClaims: { groups: ['unfold-admins', 'unfold-operators'] },
          manageConnections: true,
          registerTargets: true,
          bindScopes: true,
          connectionRedirectUris: [`${unfold}/api/onboarding/github/callback`],
        }],
      },
      config: { connections: { requireClaims: administrators }, targetRegistration: { requireClaims: administrators } },
    },
  };
}

function scalar(value) {
  return typeof value === 'string' && /^[A-Za-z][\w./-]*$/.test(value) && !/^(true|false|null|yes|no|on|off|y|n)$/i.test(value) ? value : JSON.stringify(value);
}

/** Writes plain objects, lists and scalars as YAML; every string YAML could read as something else is quoted. */
export function toYaml(value, indent = '') {
  return Object.entries(value).map(([key, entry]) => {
    if (Array.isArray(entry) && entry.some(item => typeof item === 'object')) return `${indent}${key}:\n${entry.map(item => `${indent}  - ${toYaml(item, `${indent}    `).trimStart()}`).join('')}`;
    if (Array.isArray(entry)) return entry.length > 2 ? `${indent}${key}:\n${entry.map(item => `${indent}  - ${scalar(item)}\n`).join('')}` : `${indent}${key}: [${entry.map(scalar).join(', ')}]\n`;
    if (entry && typeof entry === 'object') return `${indent}${key}:\n${toYaml(entry, `${indent}  `)}`;
    return `${indent}${key}: ${scalar(entry)}\n`;
  }).join('');
}

function zitadelApi(url, token) {
  return async (method, path, body) => {
    const response = await fetch(`${url}${path}`, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(15_000) });
    const text = await response.text();
    if (!response.ok) throw new Error(`Zitadel refused ${method} ${path} with HTTP ${response.status}: ${text.slice(0, 400)}`);
    return text ? JSON.parse(text) : {};
  };
}

async function shortTokens(api, setLifetime, log) {
  const { settings } = await api('GET', '/admin/v1/settings/oidc');
  const seconds = Number.parseInt(settings.accessTokenLifetime, 10);
  if (seconds <= longestTokenSeconds) return;
  if (!setLifetime) throw new Error(`Access tokens of this Zitadel live ${seconds} seconds, and Ploeg accepts a person token of at most ${longestTokenSeconds}. Zitadel has one lifetime for all its applications. Run again with --set-token-lifetime to make it ${longestTokenSeconds} seconds, or change it in Zitadel under Default settings, OpenID Connect Settings.`);
  const { idTokenLifetime, refreshTokenIdleExpiration, refreshTokenExpiration } = settings;
  await api('PUT', '/admin/v1/settings/oidc', { accessTokenLifetime: `${longestTokenSeconds}s`, idTokenLifetime, refreshTokenIdleExpiration, refreshTokenExpiration });
  log(`Access tokens of this Zitadel now live ${longestTokenSeconds} seconds instead of ${seconds}.`);
}

async function findProject(api, organizationId, name) {
  const { projects = [] } = await api('POST', '/zitadel.project.v2.ProjectService/ListProjects', { filters: [{ projectNameFilter: { projectName: name, method: 'TEXT_FILTER_METHOD_EQUALS' } }] });
  return projects.find(entry => entry.name === name && entry.organizationId === organizationId)?.projectId;
}

async function createProject(api, organizationId, name, settings, log) {
  log(`Made the project ${name}.`);
  return (await api('POST', '/zitadel.project.v2.ProjectService/CreateProject', { organizationId, name, ...settings })).projectId;
}

async function projectRoles(api, projectId) {
  const { projectRoles: present = [] } = await api('POST', '/zitadel.project.v2.ProjectService/ListProjectRoles', { projectId });
  for (const [roleKey, displayName] of Object.entries(roles)) {
    if (!present.some(role => role.key === roleKey)) await api('POST', '/zitadel.project.v2.ProjectService/AddProjectRole', { projectId, roleKey, displayName, group: 'Unfold' });
  }
}

async function findApplication(api, projectId, name) {
  const { applications = [] } = await api('POST', '/zitadel.application.v2.ApplicationService/ListApplications', { filters: [{ projectIdFilter: { projectId } }] });
  return applications.find(entry => entry.name === name);
}

async function application(api, projectId, { name, found, callback }, newSecret, log) {
  const oidcConfiguration = {
    redirectUris: [callback],
    responseTypes: ['OIDC_RESPONSE_TYPE_CODE'],
    grantTypes: ['OIDC_GRANT_TYPE_AUTHORIZATION_CODE', 'OIDC_GRANT_TYPE_REFRESH_TOKEN', 'OIDC_GRANT_TYPE_TOKEN_EXCHANGE'],
    applicationType: 'OIDC_APP_TYPE_WEB',
    authMethodType: 'OIDC_AUTH_METHOD_TYPE_POST',
    accessTokenType: 'OIDC_TOKEN_TYPE_JWT',
    idTokenUserinfoAssertion: true,
  };
  if (!found) {
    const made = await api('POST', '/zitadel.application.v2.ApplicationService/CreateApplication', { projectId, name, oidcConfiguration });
    log(`Made the application ${name}.`);
    return made.oidcConfiguration;
  }
  const { clientId, redirectUris = [] } = found.oidcConfiguration;
  const missing = oidcConfiguration.redirectUris.filter(uri => !redirectUris.includes(uri));
  if (missing.length) await api('POST', '/zitadel.application.v2.ApplicationService/UpdateApplication', { projectId, applicationId: found.applicationId, name, oidcConfiguration: { ...oidcConfiguration, redirectUris: [...redirectUris, ...missing] } });
  if (!newSecret) { log(`Found the application ${name} and kept its client secret. Run again with --new-secret to replace it.`); return { clientId }; }
  const { clientSecret } = await api('POST', '/zitadel.application.v2.ApplicationService/GenerateClientSecret', { projectId, applicationId: found.applicationId });
  return { clientId, clientSecret };
}

async function groupsClaim(api, unfoldProject) {
  const action = { name: actionName, script: groupsAction(unfoldProject), timeout: '5s', allowedToFail: false };
  const { result = [] } = await api('POST', '/management/v1/actions/_search', {});
  let id = result.find(entry => entry.name === actionName)?.id;
  if (!id) id = (await api('POST', '/management/v1/actions', action)).id;
  else if (result.find(entry => entry.id === id).script !== action.script) await api('PUT', `/management/v1/actions/${id}`, action);
  const { flow } = await api('GET', `/management/v1/flows/${tokenFlow}`);
  for (const trigger of Object.values(tokenTriggers)) {
    const present = (flow.triggerActions?.find(entry => entry.triggerType.id === trigger)?.actions ?? []).map(entry => entry.id);
    if (!present.includes(id)) await api('POST', `/management/v1/flows/${tokenFlow}/trigger/${trigger}`, { actionIds: [...present, id] });
  }
}

async function administrator(api, projectId, organizationId, loginName, log) {
  const { result = [] } = await api('POST', '/zitadel.user.v2.UserService/ListUsers', { queries: [{ loginNameQuery: { loginName, method: 'TEXT_QUERY_METHOD_EQUALS' } }] });
  if (result.length !== 1) throw new Error(`Zitadel knows ${result.length} people with the login name ${loginName}. Create the person in Zitadel first, then run this again.`);
  const { userId } = result[0];
  const { authorizations = [] } = await api('POST', '/zitadel.authorization.v2.AuthorizationService/ListAuthorizations', { filters: [{ projectId: { id: projectId } }] });
  const held = authorizations.find(entry => entry.user.id === userId);
  const present = (held?.roles ?? []).map(role => role.key);
  const roleKeys = [...new Set([...present, ...administratorRoles])];
  if (!held) await api('POST', '/zitadel.authorization.v2.AuthorizationService/CreateAuthorization', { userId, projectId, organizationId, roleKeys });
  else if (roleKeys.length > present.length) await api('POST', '/zitadel.authorization.v2.AuthorizationService/UpdateAuthorization', { id: held.id, roleKeys });
  log(`${loginName} is an administrator of Unfold.`);
}

async function checkTarget(api, unfold, expectedOrganizationId, applicationName) {
  const name = applicationName === undefined ? 'Unfold workbench' : applicationName;
  if (typeof name !== 'string' || !name || name !== name.trim() || /[\r\n]/.test(name)) throw new Error('Give --application-name a name without leading or trailing spaces or line breaks.');
  const organizationId = (await api('GET', '/management/v1/orgs/me')).org?.id;
  if (!organizationId) throw new Error('Zitadel did not return the organisation id of the service account.');
  if (expectedOrganizationId !== undefined && expectedOrganizationId !== organizationId) throw new Error('The service account belongs to a different organisation. Check the token and --organization-id.');
  const existingProject = await findProject(api, organizationId, 'Unfold');
  const found = existingProject && await findApplication(api, existingProject, name);
  const callback = `${unfold}/api/auth/oidc/callback`;
  if (applicationName !== undefined && found) {
    const redirects = found.oidcConfiguration?.redirectUris;
    if (redirects?.length !== 1 || redirects[0] !== callback) throw new Error(`The application ${name} must have only ${callback} as its redirect. Check --unfold or choose another --application-name.`);
  }
  return { organizationId, existingProject, client: { name, found, callback } };
}

/**
 * Sets up everything in Zitadel that Unfold and Ploeg need to sign people in and prove them, in the organisation of the
 * service account whose token is given. Running it again finds what is there and adds only what is missing.
 */
export async function configure({ zitadel, token, unfold, admin, team = 'delivery', organizationId: expectedOrganizationId, applicationName, setTokenLifetime = false, newSecret = false, log = console.log }) {
  const api = zitadelApi(zitadel, token);
  const { organizationId, existingProject, client } = await checkTarget(api, unfold, expectedOrganizationId, applicationName);
  await shortTokens(api, setTokenLifetime, log);
  const unfoldProject = existingProject ?? await createProject(api, organizationId, 'Unfold', { projectRoleAssertion: true }, log);
  const ploegProject = await findProject(api, organizationId, 'Ploeg') ?? await createProject(api, organizationId, 'Ploeg', {}, log);
  await projectRoles(api, unfoldProject);
  const { clientId, clientSecret } = await application(api, unfoldProject, client, newSecret, log);
  await groupsClaim(api, unfoldProject);
  if (admin) await administrator(api, unfoldProject, organizationId, admin, log);
  return { clientSecret, settings: signInSettings({ zitadel, clientId, ploegProject }), values: helmValues({ zitadel, unfold, clientId, ploegProject, team }) };
}

function origin(value, flag) {
  if (!value) throw new Error(`Give ${flag} the https address`);
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash) throw new Error(`${flag} must be an https address without a path, such as https://${flag.slice(2)}.example.com`);
  return url.origin;
}

async function main() {
  const { values: flags } = parseArgs({ options: {
    zitadel: { type: 'string' }, unfold: { type: 'string' }, admin: { type: 'string' }, team: { type: 'string' },
    'organization-id': { type: 'string' }, 'application-name': { type: 'string' },
    out: { type: 'string', default: 'sign-in' }, 'set-token-lifetime': { type: 'boolean' }, 'new-secret': { type: 'boolean' },
  } });
  const token = process.env.ZITADEL_TOKEN ?? (process.env.ZITADEL_TOKEN_FILE && readFileSync(process.env.ZITADEL_TOKEN_FILE, 'utf8').trim());
  if (!token) throw new Error('Set ZITADEL_TOKEN to a personal access token of a Zitadel service account that is an instance owner');
  const { clientSecret, settings, values } = await configure({
    zitadel: origin(flags.zitadel, '--zitadel'), unfold: origin(flags.unfold, '--unfold'), token,
    admin: flags.admin, team: flags.team, organizationId: flags['organization-id'], applicationName: flags['application-name'],
    setTokenLifetime: flags['set-token-lifetime'], newSecret: flags['new-secret'],
  });
  const out = resolve(flags.out);
  mkdirSync(out, { recursive: true, mode: 0o700 });
  writeFileSync(join(out, 'installation.yaml'), toYaml(settings));
  writeFileSync(join(out, 'values.yaml'), toYaml(values));
  if (clientSecret) writeFileSync(join(out, 'credentials.env'), `${clientSecretEnv}=${clientSecret}\n`, { mode: 0o600 });
  console.log(`Wrote installation.yaml, values.yaml${clientSecret ? ' and credentials.env' : ''} in ${out}.${!clientSecret && existsSync(join(out, 'credentials.env')) ? ' Left credentials.env as it was.' : ''}`);
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) await main().catch(error => { console.error(error.message); process.exitCode = 1; });
