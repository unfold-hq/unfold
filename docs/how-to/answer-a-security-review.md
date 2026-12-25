---
type: how-to
audience: [owner, operator]
owner: unfold
last_verified: 2026-12-25
verified_by: "Every answer was tried on 2026-12-25 on a kind cluster with single sign-on (Keycloak), GitLab CE 19.7, LiteLLM 1.105.2 and a year of generated work: the period export, a tampered audit record, a person's copy and removal, a model that did not answer with a fallback configured, and a Developer project token that tried to merge, to push to the default branch and to read another project. The answers about disks and pod isolation were read from the pages they link, not tried again."
---

# Answer a security review

A client, an auditor or your own security officer asks how agents are kept in check and what you can prove. This page gives the usual questions, the short answer, and where to see it on your own installation. Answer from your installation, not from this page: most answers depend on a setting.

Open the screens as an administrator. "Who may see it" for each screen is in the [browser UI](../../apps/unfold/docs/browser-ui.md).

## What agents can do

| Question | Answer | See it for yourself |
| --- | --- | --- |
| Can an agent merge or deploy? | No. Neither Ploeg nor Unfold has a call that merges, and Ploeg's proxy refuses one from the agent. A person merges on your forge | Protect the default branch, so your forge refuses it as well. On GitLab a Run's token is a Developer of one project: with GitLab's default protection it may neither merge nor push to the default branch |
| Which repositories can it reach? | One: each Run that writes gets its own token for the repository of its task, may push only its own branch, and loses the token when it ends | Needs the per-Run tokens of [connect GitLab](connect-gitlab.md) or Ploeg's [managed workers](../../apps/ploeg/docs/ops/managed-workers.md). The forge lists the tokens by Run |
| Can it read our keys? | It gets placeholders. The model key and the forge token stay with a proxy beside it | [How agent code is contained](../concepts/how-agent-code-is-contained.md), for the settings that turn this on and for the pod it runs in |
| What stops it from spending without end? | Ploeg authorizes an amount before a Run starts, and the gateway refuses calls above it | **Runs** shows spent against authorized. [Investigate a Run's spend](../../apps/ploeg/docs/how-to/investigate-a-runs-spend.md) |
| How do we recognise its work later? | Pull requests and commits say that an agent made them | [AI output marking](../../apps/unfold/docs/contracts/ai-marking.md), with what each path marks and what it cannot enforce |

## Where the code goes

| Question | Answer | See it for yourself |
| --- | --- | --- |
| Which models get our code? | The ones your gateway offers the Team | **Status › Where your data goes** names the models that answered in the last 7 days. For another period or one Client, the last column of the [cost export](../../apps/unfold/docs/operations/focus-cost-export.md) names them per Run |
| Can it end up at another model when one is down? | No. A Run's key may call its own models only and forbids a fallback, so the Run stops | Any Run that did get another model is listed on the same card |
| Does it stay in the EU? | That is decided in the gateway, and neither Unfold nor Ploeg checks it afterwards | The gateway's own configuration and spend log. [Keep inference in EU regions at the gateway](self-host-the-whole-stack.md#2-keep-inference-in-eu-regions-at-the-gateway) |
| Does Unfold or Ploeg send anything to its makers? | No. Both run in your cluster and contact only the systems you connect. A notice in the browser also passes the browser maker's push service, encrypted | The network policies of both charts name every destination: [network guide](../../apps/ploeg/docs/ops/network.md) |

## Who did what

| Question | Answer | See it for yourself |
| --- | --- | --- |
| Who approved, stopped or changed something in June? | Every act of a person is recorded with the time, the person and what it was about | **Activity › Who did what**, choose the period and download it |
| Can somebody change those records? | Sign-ins, rights, administrator actions and downloads are also in an audit trail in which every record seals the one before it. Unfold checks it every day and tells the administrators when a record was changed or removed | **Settings › Administration › Check the audit trail**. Somebody who may write the database can still rewrite the whole chain. If that matters to you, [let Unfold sign it and store the signatures elsewhere, or send the records to your SIEM](../../apps/unfold/docs/operations/audit-siem.md) |
| Who can get in, and what happens when somebody leaves? | People sign in through your identity provider. Turned off there or in Unfold, they are signed out and their tokens stop working | **Settings › People**. [Provision and deprovision people](../../apps/unfold/docs/operations/provision-and-deprovision-people.md) |
| Who hears it when something breaks? | The administrators who turned on that notice, by push or mail | **Status** says how many administrators are told. [Notifications](../../apps/unfold/docs/operations/notifications.md) |

## What you keep

| Question | Answer | See it for yourself |
| --- | --- | --- |
| What do you keep about a person, and can you remove it? | An administrator downloads everything Unfold holds about somebody, and removes the person once their account is off. The audit trail keeps its records until its retention ends | **Settings › People › Somebody asks what you keep about them**. [Personal data](../../apps/unfold/docs/operations/personal-data.md) |
| How long do you keep our data? | Unfold's audit trail 400 days by default. Ploeg keeps its Runs, with the agents' transcripts, for as long as its database exists | [Ploeg's data retention](../../apps/ploeg/docs/ops/data-retention.md), with the settings that leave transcripts out |
| Is it encrypted? | Unfold encrypts the tokens people link and its own backups. Disks, traffic and the backups of Ploeg's database are your cluster's job | [Protect data at rest and in transit](protect-data-at-rest-and-in-transit.md) |
| Can you restore it? | Unfold backs its own database up to your bucket every 6 hours and comes back from it by itself. Ploeg's database is yours to back up | **Settings › Administration › Backups** lists the backups. [Back up](self-host-the-whole-stack.md#10-back-up). Restore both before you say yes |
| Can we take it with us? | An administrator exports everything Unfold holds for a Tenant as JSON Lines | [Leaving Unfold](../../apps/unfold/docs/operations/leaving-unfold.md) |

## The software itself

| Question | Answer | See it for yourself |
| --- | --- | --- |
| Is what you run what the project released? | Images and charts are signed and have a list of their parts (SBOM) | [Release artifacts](../operations/artifacts.md) for Unfold, [Verify a release](../../apps/ploeg/docs/ops/verify-a-release.md) for Ploeg |
| Did anybody attack it on purpose? | Ploeg has a [threat model](../../apps/ploeg/docs/security/threat-model.md) with every finding and its state, and an [attack drill](../../apps/ploeg/docs/ops/attack-drill.md) that runs in its pipeline | The same two pages. Nobody outside the project has tested it |
| Where do we report a hole? | Privately on GitHub | [Unfold](https://github.com/unfold-hq/unfold/security/policy) and [Ploeg](https://github.com/ploeg-hq/ploeg/security/policy) |

## What to say no to

Some answers are "no" today. Say so rather than promise it:

* No outside party has tested or certified Unfold or Ploeg.
* Nothing checks afterwards in which region a model ran.
* Ploeg deletes no Run by age.
* Unfold and Ploeg have no stable release yet, only release candidates.
