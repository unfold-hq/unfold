import { workspaceNamespace, type Installation, type InstallationTeam } from './installation.ts';
import { callbackPath } from './forge-connections.ts';
import { ploegSteps } from './onboarding.ts';

type Peer = Record<string, unknown>;
type EgressRule = { to: Peer[]; ports: { protocol: 'TCP'; port: number }[] };

/** One Secret the installer creates before the first install: its keys and what each holds. */
export type InstallationSecret = { name: string; keys: { key: string; holds: string }[] };

/** Ploeg's Service, which the Unfold chart names itself (`ploeg.fullnameOverride`). */
const ploegService = 'ploeg';
const ploegPort = 8080;
const consumer = 'unfold';
const exchangeSecretEnv = 'UNFOLD_EXCHANGE_CLIENT_SECRET';
const backupKeyEnvs = ['UNFOLD_BACKUP_ACCESS_KEY_ID', 'UNFOLD_BACKUP_SECRET_ACCESS_KEY'];
const operatorTokenEnv = 'PLOEG_OPERATOR_UNFOLD_TOKEN';
const operatorTokenSecret = { name: 'ploeg-operator-unfold', key: 'token' };
/**
 * Ploeg asks for this audience as soon as a consumer names a client. No provider issues it: Unfold's tokens carry an
 * audience of their own. The client is named for providers such as Keycloak, which write it in `azp` where authentik
 * writes the audience's client.
 */
const unusedSharedAudience = 'urn:unfold:no-shared-audience';
const github = 'https://github.com';
/** All Unfold asks of a person's own GitLab account on a fresh installation: to read which repositories they maintain. */
const readsWhoMaintains = ['read_api'];
/** The shortest a CronJob can wait; every agent waits for the next tick. */
const everyMinute = '* * * * *';
/** Private and node-local ranges, which a rule for an address outside the cluster never opens; Ploeg's chart leaves out the same. */
const notPublic = ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '100.64.0.0/10', '169.254.0.0/16', '127.0.0.0/8'];

const origin = (address: string): string => new URL(address).origin;
const withoutSlash = (address: string): string => address.replace(/\/+$/, '');
const inNamespace = (name: string): Peer => ({ namespaceSelector: { matchLabels: { 'kubernetes.io/metadata.name': name } } });

/** The egress rule that reaches `address`, found the way Ploeg's chart finds its own (`ploeg.netpol.endpointRule`). */
function egressTo(address: string): EgressRule {
  const url = new URL(address);
  const labels = url.hostname.split('.');
  const peer: Peer = /^[0-9]+(\.[0-9]+){3}$/.test(url.hostname) ? { ipBlock: { cidr: `${url.hostname}/32` } }
    : labels.length === 1 ? { podSelector: {} }
      : labels.length >= 3 && labels[2] === 'svc' ? inNamespace(labels[1])
        : { ipBlock: { cidr: '0.0.0.0/0', except: notPublic } };
  return { to: [peer], ports: [{ protocol: 'TCP', port: Number(url.port) || (url.protocol === 'https:' ? 443 : 80) }] };
}

const distinct = <T>(items: T[]): T[] => [...new Map(items.map(item => [JSON.stringify(item), item])).values()];

const teamsOf = ({ team, moreTeams }: Installation): InstallationTeam[] => [team, ...moreTeams];
const workerToken = ({ name }: InstallationTeam): string => `${name}--default`;

/** Whether one confidential client does both, as ZITADEL asks for; its secret then also belongs to the sign-in. */
export const oneClientSignsInAndExchanges = ({ signIn }: Installation): boolean => signIn.clientId === signIn.tokenExchange.clientId;

/** The Helm values of the Unfold chart, Ploeg's under `ploeg`, for one fresh installation. */
export function installationValues(settings: Installation): Record<string, unknown> {
  const { signIn, models, team, agents, connect, connectionStore, database, ingress, backup } = settings;
  const teams = teamsOf(settings);
  const teamNames = teams.map(({ name }) => name);
  const largestTaskBudgetUsd = Math.max(...teams.map(({ taskBudgetUsd }) => taskBudgetUsd));
  const url = origin(settings.url);
  const gateway = withoutSlash(models.gateway).replace(/\/v1$/, '');
  const inference = `${gateway}/v1`;
  const forges = [...(connect.github ? [github] : []), ...(connect.gitlab ? [origin(connect.gitlab)] : [])];
  const sandbox = agents.runtimeClass === 'none' ? '' : agents.runtimeClass;
  const exchange = signIn.tokenExchange;
  const exchangeIssuer = exchange.issuer ?? signIn.issuer;
  const namesItsClient = exchange.clientId !== exchange.audience;
  const { claim, admin, operator, viewer } = signIn.groups;
  const administrators = { [claim]: [admin] };
  /** Unfold lets an operator add only the GitLab repositories GitLab says they maintain. */
  const whoAddsRepositories = connect.gitlab ? { [claim]: [admin, operator] } : administrators;
  const { pair, gitlab } = ploegSteps;
  const allow = [
    ...(connect.github ? [{ port: 'forge', kind: pair.forge, instance: pair.forge, methods: ['github_app_manifest', 'github_app_installation'] }] : []),
    ...(connect.gitlab ? [{ port: 'forge', kind: gitlab.forge, instance: gitlab.instance, methods: ['gitlab_service_account', 'token'] }] : []),
    ...(connect.clickup ? [{ port: 'tracker', kind: pair.tracker, instance: pair.tracker, methods: ['token'] }] : []),
  ];

  return {
    mode: 'live',
    baseUrl: url,
    auth: { localLogin: false },
    credentialsSecret: 'unfold-credentials',
    credentialRefs: { [operatorTokenEnv]: operatorTokenSecret },
    storeKey: { existingSecret: 'unfold-store-key', allowFileOnDataVolume: false },
    ingress: ingress ? { enabled: true, className: ingress.className, host: new URL(url).hostname, tlsSecret: ingress.tlsSecret } : { enabled: false },
    workspaceNamespace,
    ...(sandbox ? { workspacePodRuntimeClassName: sandbox } : { workspaceAllowUnsandboxed: true }),
    ...(agents.storageClass ? { workspaceStorageClass: agents.storageClass } : {}),
    workspaceEgress: distinct([gateway, ...forges].map(egressTo)),
    config: {
      maxBudgetUsd: largestTaskBudgetUsd,
      repositories: [],
      models: models.names.map(name => ({ id: name, name, providerId: 'gateway', modelId: name })),
      litellm: { baseUrl: inference },
      auth: { oidc: { issuer: signIn.issuer, clientId: signIn.clientId, ...(oneClientSignsInAndExchanges(settings) ? { clientSecretEnv: exchangeSecretEnv } : {}), scopes: signIn.scopes, displayName: signIn.name, groupsClaim: claim, roles: { admin: [admin], operator: [operator], viewer: [viewer] } } },
      ploeg: {
        url: `http://${ploegService}:${ploegPort}`,
        tokenEnv: operatorTokenEnv,
        teams: teamNames,
        sharedTeams: teamNames,
        connects: allow.map(({ kind }) => kind),
        personTokens: { tokenUrl: exchange.url, clientId: exchange.clientId, clientSecretEnv: exchangeSecretEnv, audience: exchange.audience },
      },
      execution: { team: team.name },
      ...(connect.gitlab ? { links: { gitlab: { baseUrl: origin(connect.gitlab), scopes: readsWhoMaintains } } } : {}),
      ...(backup ? { backup: { url: withoutSlash(backup.bucket), region: backup.region, prefix: backup.prefix } } : {}),
    },
    ploeg: {
      env: { PLOEG_PUBLIC_WEBHOOK_BASE: origin(settings.webhookUrl), PLOEG_REPORT_WORK_ITEM_URL: `${url}/#work/{id}` },
      database: { existingSecret: { name: database.secret, key: 'uri' } },
      operator: {
        attribution: 'proven',
        personTokens: {
          issuer: exchangeIssuer,
          subjectNamespace: signIn.issuer,
          ...(namesItsClient ? { audience: unusedSharedAudience } : {}),
          ...(exchange.keysUrl ? { jwksUrl: exchange.keysUrl } : {}),
        },
        consumers: [{
          name: consumer,
          teams: teamNames,
          execute: true,
          bindScopes: true,
          registerTargets: true,
          manageConnections: true,
          readTrackers: ['*'],
          connectionRedirectUris: [`${url}${callbackPath}`],
          maxBudgetUsd: largestTaskBudgetUsd,
          audiences: [exchange.audience],
          ...(namesItsClient ? { clientIds: [exchange.clientId] } : {}),
          requireClaims: { [claim]: [admin, operator] },
          tokenSecret: operatorTokenSecret,
        }],
      },
      secretStore: connectionStore.openbao
        ? { type: 'openbao', openbao: { ...connectionStore.openbao, address: withoutSlash(connectionStore.openbao.address) } }
        : { type: 'kubernetes', kubernetes: { namespace: connectionStore.kubernetesNamespace } },
      config: {
        connections: {
          enabled: true,
          requireClaims: administrators,
          allow,
          instances: {
            ...(connect.github ? { [pair.forge]: { kind: pair.forge, url: github } } : {}),
            ...(connect.gitlab ? { [gitlab.instance]: { kind: gitlab.forge, url: origin(connect.gitlab) } } : {}),
            ...(connect.clickup ? { [pair.tracker]: { kind: pair.tracker } } : {}),
          },
        },
        targetRegistration: { enabled: true, connections: ['*'], requireClaims: whoAddsRepositories },
        teams: Object.fromEntries(teamNames.map(name => [name, { trackerBindings: { connections: ['*'], max: 20 } }])),
      },
      executor: {
        enabled: true,
        type: 'cronjob',
        cronjob: { schedule: everyMinute },
        forge: connect.github ? pair.forge : gitlab.forge,
        runtimeClassName: sandbox,
        harness: { image: agents.image },
        litellm: { baseUrl: inference, adminUrl: gateway },
        spendCap: { usd: team.dailyCapUsd, period: 'day' },
        teams: teams.map(({ name, taskBudgetUsd, dailyCapUsd }) => ({ name, model: `litellm_proxy/${models.names[0]}`, budget: String(taskBudgetUsd), ...(name === team.name ? {} : { spendCap: { usd: dailyCapUsd, period: 'day' } }) })),
        workerAuth: { additionalLLMPolicies: teams.map(({ name, taskBudgetUsd }) => ({ team: name, role: 'operator', budgetUsd: taskBudgetUsd, models: models.names, ttl: '4h' })) },
      },
      security: { workerAdmission: { runtimeClassNames: sandbox ? [sandbox] : [] } },
      networkPolicy: {
        runtimeForgeUrls: forges,
        ...(database.namespace ? { database: { peers: [inNamespace(database.namespace)] } } : {}),
        ploegd: {
          ingressFrom: ingress && ingress.namespace ? [inNamespace(ingress.namespace)] : [],
          extraEgress: distinct([exchange.keysUrl ?? exchangeIssuer, ...(connect.clickup ? ['https://api.clickup.com'] : [])].map(egressTo)),
        },
      },
    },
  };
}

/** Every Secret those values name, in the namespace of the release. */
export function installationSecrets(settings: Installation): InstallationSecret[] {
  const { database, ingress, signIn, backup } = settings;
  const teams = teamsOf(settings);
  return [
    { name: database.secret, keys: [{ key: 'uri', holds: 'the connection URI of Ploeg\'s PostgreSQL database' }] },
    { name: 'agent-litellm-master', keys: [{ key: 'LITELLM_MASTER_KEY', holds: 'the master key of the model gateway' }] },
    { name: 'ploeg-worker-signing', keys: [{ key: 'key', holds: 'at least 32 random bytes' }] },
    { name: 'ploeg-worker-bootstrap', keys: [
      ...teams.map(team => ({ key: workerToken(team), holds: teams.length === 1 ? 'a random token, the worker token' : `a random token, the worker token of ${team.name}` })),
      { key: 'registry.json', holds: `[${teams.map(({ name }) => `{"token": "<the worker token${teams.length === 1 ? '' : ` of ${name}`}>", "team": "${name}", "role": ""}`).join(', ')}]` },
    ] },
    { name: operatorTokenSecret.name, keys: [{ key: operatorTokenSecret.key, holds: 'a random token of at least 32 characters' }] },
    { name: 'unfold-store-key', keys: [{ key: 'key', holds: '32 random bytes as base64 or hex' }] },
    { name: 'unfold-credentials', keys: [
      { key: exchangeSecretEnv, holds: `the client secret of ${signIn.tokenExchange.clientId} at your identity provider` },
      ...(backup ? backupKeyEnvs.map((key, part) => ({ key, holds: `${['the id', 'the secret'][part]} of a key that may list, read, write and delete under ${backup.prefix}/ in the backup bucket` })) : []),
    ] },
    ...(ingress ? [{ name: ingress.tlsSecret, keys: [{ key: 'tls.crt', holds: `the certificate for ${new URL(settings.url).hostname}` }, { key: 'tls.key', holds: 'its private key' }] }] : []),
  ];
}
