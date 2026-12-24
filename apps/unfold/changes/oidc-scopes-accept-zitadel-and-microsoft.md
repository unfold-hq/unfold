---
type: fixed
---
Single sign-on now accepts every valid scope name in `auth.oidc.scopes`, such as the ones Zitadel and Microsoft Entra ID use.

Unfold refused to start when a scope held a digit, a capital or a slash, or was longer than 64 characters. A scope may now be any OAuth 2.0 scope name of at most 200 characters. An entry with a space in it is still refused.
