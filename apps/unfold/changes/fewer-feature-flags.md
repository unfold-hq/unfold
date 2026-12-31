---
type: changed
---
Webhooks, SCIM, Slack, billing, audit export and Tenant export work as soon as you set them up, without a feature flag.

These flags are gone: `repositories.stored`, `notifications.push`, `notifications.slack`, `runs.course-alerts`, `linked.split-page`, `billing.export`, `events.webhooks`, `identity.scim`, `audit.export` and `tenant.export`. A deployment that still names one starts as before and logs `flag.unknown`; remove the name from its configuration.

A part you had switched off with its flag while its settings were present is on after this upgrade. Remove its settings to keep it off.
