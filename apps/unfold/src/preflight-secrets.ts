import { createHash } from 'node:crypto';
import type { Finding, NamespaceFact, PreflightValues } from './preflight.ts';
import { storeKeyFromEnvironment } from './store.ts';

/** A Secret the values name: the value that names it, and the key read from it. `env` is the workbench variable the key fills. Without `key` the whole Secret is used. */
export type SecretReference = { value: string; namespace: string; name: string; key?: string; env?: string; optional?: boolean };

/** What the preflight keeps of one key in a Secret. The credential itself stays in the function that read it. */
export type SecretKeyFact = { bytes: number; whitespace: boolean; lineBreakAtEnd: boolean; storeKey: boolean; workerRegistry: boolean; digest: string };
export type SecretFact = { exists: boolean; keys: Record<string, SecretKeyFact> };

type Purpose = { of: (reference: SecretReference, values: PreflightValues) => boolean; create: string; accepts?: (fact: SecretKeyFact) => boolean; refused?: string };

const quickstart = 'https://github.com/ploeg-hq/ploeg/blob/development/docs/quickstart.md#5-create-ploegs-own-secrets';
const longEnough = ({ bytes }: SecretKeyFact) => bytes >= 32;
const isConsumer = ({ value }: SecretReference) => /^ploeg\.operator\.consumers\[\d+\]\.tokenSecret$/.test(value);
const sendsToPloeg = ({ env }: SecretReference, values: PreflightValues) => Boolean(env) && env === values.operatorTokenEnv;
const isAdministrator = ({ env }: SecretReference) => env === 'UNFOLD_ADMIN_PASSWORD';

const purposes: Purpose[] = [
  { of: ({ value }) => value === 'storeKey.existingSecret', create: '32 random bytes (openssl rand -base64 32)', accepts: ({ storeKey }) => storeKey, refused: 'is not 32 bytes as base64 or 64 hex characters, so Unfold refuses to start' },
  { of: (reference, values) => isConsumer(reference) || sendsToPloeg(reference, values), create: 'the token Unfold and Ploeg share (openssl rand -hex 32), the same in both Secrets', accepts: fact => longEnough(fact) && !fact.whitespace, refused: 'is shorter than 32 bytes or holds a space or line break, so Ploeg refuses it' },
  { of: ({ value }) => value.endsWith('.workerAuth.signingKeySecret'), create: 'a random signing key (openssl rand -hex 32)', accepts: longEnough, refused: 'is shorter than 32 bytes, so Ploeg refuses to start' },
  { of: ({ value }) => value.endsWith('.workerAuth.bootstrapSecret'), create: `the worker bootstrap registry (${quickstart})`, accepts: ({ workerRegistry }) => workerRegistry, refused: 'is not a JSON list of worker scopes with a token of at least 32 bytes each, so Ploeg refuses to start' },
  { of: ({ value }) => value === 'ploeg.database.existingSecret', create: 'the PostgreSQL connection URI (CloudNativePG creates <cluster>-app with it)' },
  { of: ({ value }) => value.endsWith('.litellm.masterKeySecret'), create: 'the model gateway\'s master key' },
  { of: ({ value }) => value === 'ingress.tlsSecret', create: 'the certificate for ingress.host, unless cert-manager writes it' },
  { of: ({ value, key }) => value === 'workspaceGitSecretName' && key === 'username', create: 'an account that may read the repositories' },
  { of: ({ value }) => value === 'workspaceGitSecretName', create: 'its password or access token' },
];
const purposeOf = (reference: SecretReference, values: PreflightValues) => purposes.find(({ of }) => of(reference, values));

const placeOf = ({ namespace, name }: SecretReference) => `${namespace}/${name}`;
const alwaysOptional = ({ value }: SecretReference) => /[iI]magePullSecrets/.test(value);
const isOptional = (reference: SecretReference) => Boolean(reference.optional) || alwaysOptional(reference);
const listed = (parts: string[]) => [...new Set(parts)].join(', ');
const describe = ({ key, value }: SecretReference) => key ? `${key} (${value})` : value;

function toCreate(references: SecretReference[], values: PreflightValues): string {
  const lines = references.filter(({ key }) => key).map(reference => {
    const create = purposeOf(reference, values)?.create;
    return create ? `${reference.key}: ${create}` : reference.key!;
  });
  return [...new Set(lines)].join('; ');
}

function secret(references: SecretReference[], values: PreflightValues, fact: SecretFact | null | undefined, namespace: NamespaceFact | null | undefined): Finding {
  const [{ name, namespace: place }] = references;
  const subject = `Secret ${name} in ${place}`;
  const required = references.filter(reference => !isOptional(reference));
  const gap = required.length ? 'FAIL' : 'WARN';
  if (namespace && !namespace.exists) return { status: 'WARN', subject, found: `The namespace ${place} does not exist yet, so this Secret does not either. ${listed(references.map(describe))} needs it.`, fix: `Create the namespace and the Secret before you install and set createWorkspaceNamespace: false, or create the Secret right after the installation.` };
  if (!fact) return { status: 'WARN', subject, found: 'The API server did not let this check read it.', fix: 'Run the helm upgrade command of this check again, which grants the read, and then the test.' };
  if (!fact.exists) return { status: gap, subject, found: `It does not exist. Needed for ${listed(references.map(describe))}.`, fix: `Create it with ${toCreate(references, values) || 'the keys these values expect'}. Or correct the name in the values.` };
  const absent = required.filter(({ key }) => key && !fact.keys[key]?.bytes);
  if (absent.length) return { status: 'FAIL', subject, found: `It has no value for ${listed(absent.map(describe))}. It has: ${Object.keys(fact.keys).filter(key => fact.keys[key].bytes).join(', ') || 'nothing'}.`, fix: `Add ${toCreate(absent, values)}. Or correct the key in the values.` };
  const held = references.flatMap(reference => reference.key && fact.keys[reference.key]?.bytes ? [{ reference, held: fact.keys[reference.key], purpose: purposeOf(reference, values) }] : []);
  const refused = held.find(({ held, purpose }) => purpose?.accepts && !purpose.accepts(held));
  if (refused) return { status: 'FAIL', subject, found: `${describe(refused.reference)} ${refused.purpose!.refused}.`, fix: `Replace it with ${refused.purpose!.create}.` };
  const broken = held.find(({ held, purpose }) => held.lineBreakAtEnd && !purpose?.accepts);
  if (broken) return { status: 'WARN', subject, found: `${describe(broken.reference)} ends in a line break, which is sent as part of the credential.`, fix: 'Write it again without the line break, for example with printf or kubectl create secret --from-literal.' };
  return { status: 'PASS', subject, found: held.length ? `Has ${listed(held.map(({ reference }) => describe(reference)))}.` : `Exists (${listed(references.map(describe))}).` };
}

function sharedToken(values: PreflightValues, secrets: Record<string, SecretFact | null>): Finding[] {
  if (values.mode !== 'live' || !values.ploeg.enabled || !values.operatorTokenEnv) return [];
  const subject = 'ploeg.operator.consumers';
  if (!values.ploeg.namesConsumers) return [{ status: 'FAIL', subject, found: 'Empty, so Ploeg refuses every request Unfold makes.', fix: `Add a consumer for Unfold whose tokenSecret holds the token in ${values.operatorTokenEnv}.` }];
  const held = (reference: SecretReference) => reference.key ? secrets[placeOf(reference)]?.keys[reference.key]?.digest : undefined;
  const sent = values.secrets.find(reference => sendsToPloeg(reference, values));
  const known = values.secrets.filter(isConsumer);
  if (!sent || !held(sent) || !known.length || !known.every(held)) return [];
  const match = known.find(reference => held(reference) === held(sent));
  if (match) return [{ status: 'PASS', subject, found: `${match.value} holds the token Unfold sends.` }];
  return [{ status: 'FAIL', subject, found: `No consumer holds the token Unfold sends as ${values.operatorTokenEnv}, so Ploeg refuses it.`, fix: `Give key ${sent.key} of Secret ${sent.name} and key ${known[0].key} of Secret ${known[0].name} the same value.` }];
}

function firstAdministrator(values: PreflightValues, secrets: Record<string, SecretFact | null>): Finding[] {
  if (values.mode !== 'live' || !values.passwordSignIn) return [];
  const reference = values.secrets.find(isAdministrator);
  const fact = reference && secrets[placeOf(reference)];
  if (!reference?.key || !fact) return [];
  const bytes = fact.keys[reference.key]?.bytes ?? 0;
  if (bytes >= 12) return [];
  const found = bytes ? 'UNFOLD_ADMIN_PASSWORD is shorter than 12 characters, so Unfold refuses to start.' : 'Without config.auth.oidc and UNFOLD_ADMIN_PASSWORD, a new installation has no account anyone can sign in with.';
  return [{ status: bytes ? 'FAIL' : 'WARN', subject: 'auth.localLogin', found, fix: `Add UNFOLD_ADMIN_PASSWORD with at least 12 characters to Secret ${reference.name}, or set config.auth.oidc.` }];
}

/** One line for each Secret the values name, and one each for the token Unfold and Ploeg share and the first administrator. */
export function checkSecrets(values: PreflightValues, secrets: Record<string, SecretFact | null>, namespaces: Record<string, NamespaceFact | null>): Finding[] {
  const named = values.secrets.filter(reference => !(isAdministrator(reference) && reference.optional));
  const places = [...new Set(named.map(placeOf))];
  return [
    ...places.map(place => {
      const references = named.filter(reference => placeOf(reference) === place);
      return secret(references, values, secrets[place], namespaces[references[0].namespace]);
    }),
    ...sharedToken(values, secrets),
    ...firstAdministrator(values, secrets),
  ];
}

function isWorkerRegistry(text: string): boolean {
  try {
    const scopes = JSON.parse(text);
    return Array.isArray(scopes) && scopes.every(scope => typeof scope?.token === 'string' && Buffer.byteLength(scope.token) >= 32);
  } catch { return false; }
}

function isStoreKey(text: string): boolean {
  try { return storeKeyFromEnvironment({ UNFOLD_STORE_KEY: text }) !== undefined; } catch { return false; }
}

/** Reduces a Secret from the API server to what {@link checkSecrets} needs, so no credential reaches a finding. `null` stands for a Secret that does not exist. */
export function secretFact(body: { data?: Record<string, string> } | null): SecretFact {
  return {
    exists: Boolean(body),
    keys: Object.fromEntries(Object.entries(body?.data ?? {}).map(([key, encoded]) => {
      const bytes = Buffer.from(encoded, 'base64');
      const text = bytes.toString('utf8');
      return [key, { bytes: bytes.length, whitespace: /\s/.test(text), lineBreakAtEnd: /^[^\r\n]+\r?\n$/.test(text), storeKey: isStoreKey(text), workerRegistry: isWorkerRegistry(text), digest: createHash('sha256').update(bytes).digest('hex') }];
    })),
  };
}
