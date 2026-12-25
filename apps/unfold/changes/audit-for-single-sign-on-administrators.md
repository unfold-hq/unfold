---
type: fixed
---
Check and read the audit trail as an administrator who signs in with single sign-on.

An administrator from an `auth.oidc.roles.admin` group belongs to no Tenant, so **Settings › Administration › Check the audit trail** answered "You are not an administrator of this Tenant. Ask one of its administrators", and on most installations there was nobody to ask. While `tenancy.enforce` is off, such an administrator now reads the audit of the whole installation. With it on, only an Admin of the Tenant does, as before.
