/** Which SCIM User attribute names the person a SCIM User is: one that equals the OIDC `sub` claim, or the email they sign in with. */
export type ScimLink = 'externalId' | 'userName' | 'email';

/**
 * The SCIM service provider: the environment variable holding the installation-wide bearer token, how SCIM Users the
 * installation token pushes link to sign-ins, and the sign-in claim that carries the customer identity provider's user
 * id, which links the SCIM Users a Tenant's own token pushes.
 */
export type ScimSettings = { tokenEnv?: string; linkBy: ScimLink; userIdClaim?: string };

/** The `identity` configuration block: SCIM provisioning, absent unless configured. */
export type IdentitySettings = { scim?: ScimSettings };

const envName = /^UNFOLD_[A-Z0-9_]{1,100}$/;
const claimName = /^[A-Za-z][A-Za-z0-9_.:-]{0,99}$/;
const minimumTokenLength = 32;

function object(raw: unknown, label: string, keys: string[]): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`${label} must be an object`);
  for (const key of Object.keys(raw)) if (!keys.includes(key)) throw new Error(`${label}.${key} is not a setting`);
  return raw as Record<string, unknown>;
}

function secretEnv(value: unknown, label: string, env: NodeJS.ProcessEnv): string {
  if (typeof value !== 'string' || !envName.test(value)) throw new Error(`${label} must name a UNFOLD_ environment variable`);
  const secret = env[value];
  if (!secret || secret.length < minimumTokenLength || secret.length > 4096 || /[^\x21-\x7e ]/.test(secret)) throw new Error(`${label} names ${value}, which must hold at least ${minimumTokenLength} printable characters`);
  return value;
}

/**
 * Reads the `identity` block. `scim.tokenEnv` and each transmitter's `authorizationEnv` name environment variables that
 * must be set, so a secret never sits in the configuration file. Without `scim.tokenEnv`, only the tokens Tenant
 * administrators issue reach SCIM. Both parts need single sign-on, because SCIM Users and SET subjects are matched to
 * the people single sign-on creates. `baseUrl` is the default SET audience.
 */
export function identitySettings(raw: unknown, context: { oidc: boolean; baseUrl?: string }, env: NodeJS.ProcessEnv = process.env): IdentitySettings {
  const value = object(raw, 'identity', ['scim']);
  if (!context.oidc && value.scim !== undefined) throw new Error('identity needs auth.oidc: SCIM Users are matched to the people single sign-on signs in');
  const settings: IdentitySettings = {};
  if (value.scim !== undefined) {
    const scim = object(value.scim, 'identity.scim', ['tokenEnv', 'linkBy', 'userIdClaim']);
    const linkBy = scim.linkBy ?? 'externalId';
    if (linkBy !== 'externalId' && linkBy !== 'userName' && linkBy !== 'email') throw new Error('identity.scim.linkBy must be externalId, userName or email');
    if (scim.userIdClaim !== undefined && (typeof scim.userIdClaim !== 'string' || !claimName.test(scim.userIdClaim))) throw new Error('identity.scim.userIdClaim must be a claim name of letters, digits, _ . : and -');
    settings.scim = {
      ...(scim.tokenEnv !== undefined ? { tokenEnv: secretEnv(scim.tokenEnv, 'identity.scim.tokenEnv', env) } : {}),
      linkBy,
      ...(scim.userIdClaim !== undefined ? { userIdClaim: scim.userIdClaim as string } : {}),
    };
  }
  return settings;
}

/** An issuer compared without a trailing slash, as OIDC discovery compares them. */
function normalIssuer(issuer: string): string { return issuer.replace(/\/+$/, ''); }
