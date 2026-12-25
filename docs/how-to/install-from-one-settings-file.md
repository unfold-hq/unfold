---
type: how-to
audience: [operator]
owner: unfold
last_verified: 2026-12-24
verified_by: "Followed on a throwaway k3s 1.34 cluster with NetworkPolicy enforcement, from an image built from this checkout through the commands of steps 2 to 4, the cluster check included, to a signed-in administrator who connected ClickUp and started the GitHub App flow, with Ploeg 0.2.0-rc.163 and stand-ins for the identity provider and ClickUp. Not done with a real identity provider, GitHub or ClickUp, not with a sandbox runtime, and no agent reached a model. The authentik settings were read in Ploeg's and Unfold's code and pages, not clicked through."
---

# Install from one settings file

To set up a fresh installation of Unfold with its Ploeg, describe it in one file of about twenty lines. A command in the Unfold image turns that file into the Helm values for both, and names every wrong or missing setting before anything reaches your cluster. Afterwards an administrator connects GitHub or GitLab, ClickUp and the repositories on the screen.

Use this for a new installation. If your code is on Forgejo, or you keep repositories and boards in Git, [write the values yourself](self-host-the-whole-stack.md#4-write-the-values) instead.

## Before you start

You need the cluster and services in [Before you start](self-host-the-whole-stack.md#before-you-start) of the full guide: Kubernetes with a network plugin that enforces NetworkPolicy, PostgreSQL, LiteLLM, an OpenID Connect provider and an ingress controller. Also:

* **A sandbox runtime** on the nodes, Kata Containers or gVisor ([Run agent code in a sandbox runtime](run-agent-code-in-a-sandbox-runtime.md)). For a trial you can do without.
* **Two host names:** one for Unfold, and one at which GitHub and ClickUp reach Ploeg from the internet.
* **Token exchange** (RFC 8693) at your identity provider. Ploeg connects a repository or board only for a person the provider vouches for.

## 1. Fill in the settings file

Take the version you are going to install from [the releases](https://github.com/unfold-hq/unfold/releases), and start from the example it carries:

```sh
docker run --rm ghcr.io/unfold-hq/unfold:<version> node scripts/install-values.ts --example > installation.yaml
```

Change every address and name to yours. The [installation file reference](../../apps/unfold/docs/operations/installation-file.md) explains each setting; what the example leaves out has a default. The file names Secrets and never holds one, so it can go in Git.

Two things are easy to get wrong:

* **`signIn.tokenExchange.issuer`** is the issuer in the *exchanged* token. authentik gives each provider its own, so name it. Leave it out for a provider with one issuer for everything, such as a Keycloak realm.
* **An id of digits only,** such as a ZITADEL client id, goes in quotes.

## 2. Write the Helm values

```sh
docker run --rm -i ghcr.io/unfold-hq/unfold:<version> node scripts/install-values.ts < installation.yaml > values.yaml
```

The command reads the file and contacts nothing. When something is wrong it writes no values and lists all of it:

```text
The settings file has 3 problems:
  line 3: webhookUrl must be reachable from the internet, because GitHub and ClickUp deliver their webhooks there, and ploeg.internal is not
  line 10: signIn.tokenExchange.issuer is required with authentik, which never gives the exchanged token the issuer of the sign-in: name https://auth.example.com/ when the provider of the exchanged token uses the global issuer, or https://auth.example.com/application/o/<its slug>/ when it has its own
  line 16: team.taskBudgetUsd must not be above team.dailyCapUsd (20), or Ploeg would never start a task
```

Do not edit `values.yaml`. Change the settings file and write it again, and put any other [chart value](../../apps/unfold/ops/helm/unfold/README.md) in a second file.

## 3. Do what the command lists

Once the file is right, the command prints what the values expect: the Secrets with their keys, a namespace, one route and four things at your identity provider.

**Secrets.** Create them through your secret mechanism, or make the random ones like this, with `delivery` as the name of your Team:

```sh
kubectl create namespace unfold
kubectl create namespace unfold-connections
kubectl -n unfold create secret generic ploeg-operator-unfold --from-literal=token="$(openssl rand -hex 32)"
kubectl -n unfold create secret generic ploeg-worker-signing --from-literal=key="$(openssl rand -hex 32)"
kubectl -n unfold create secret generic unfold-store-key --from-literal=key="$(openssl rand -hex 32)"
worker_token="$(openssl rand -hex 32)"
kubectl -n unfold create secret generic ploeg-worker-bootstrap --from-literal=delivery--default="$worker_token" \
  --from-literal=registry.json="[{\"token\":\"$worker_token\",\"team\":\"delivery\",\"role\":\"\"}]"
```

Keep a copy of `unfold-store-key` in your vault: without it, what Unfold stored encrypted is lost. You bring the others yourself: the database address, the gateway's master key, the client secret and the certificate.

**The route for webhooks.** Send `/webhooks/` on the host of `webhookUrl` to the Service `ploeg`, port 8080. The chart makes no Ingress for it.

**Identity provider.** With Zitadel, a script does this for you and writes the `signIn` part of the file ([Set up sign-in with Zitadel](set-up-sign-in-with-zitadel.md)). In authentik that is an application with a public provider for sign-in, a second provider for the exchanged token, and a confidential client that may only exchange tokens ([Proving people to Ploeg](../../apps/unfold/docs/operations/live.md#proving-people-to-ploeg)). Where one confidential client does both, give `signIn.clientId` and `signIn.tokenExchange.clientId` the same id. Three things about the exchanged token decide whether Ploeg accepts a person:

* it carries the groups claim, as the sign-in does;
* it names the person by the same `sub` as the sign-in;
* it lives at most five minutes.

## 4. Check the cluster, then install

Compare the values with your cluster, before anything is installed. The report names each class, namespace, Secret and key that is missing or wrong:

```sh
helm upgrade --install unfold-preflight oci://ghcr.io/unfold-hq/charts/unfold --version <version> \
  -n unfold -f values.yaml --set install=false
helm test unfold-preflight -n unfold --logs
helm uninstall unfold-preflight -n unfold
```

Correct every `FAIL` and run it again ([what it compares](../../apps/unfold/ops/helm/unfold/README.md#check-the-cluster-first)). Then install:

```sh
helm install unfold oci://ghcr.io/unfold-hq/charts/unfold --version <version> -n unfold -f values.yaml
```

Add your own file after it when you have one: `-f values.yaml -f more.yaml`.

Helm returns before Unfold runs. It prints the command that follows the start until Unfold is ready, and the address where you sign in.

## 5. Connect your repositories and boards

Sign in at `url` as a member of the administrators' group and open **Projects › New project**. It asks where your code and your tasks are, connects them, and then says the next step until the first pull request ([how it works](../../apps/unfold/docs/browser-ui.md#projects)).

Until you say which Teams they may use, only administrators can start work. After a person's first sign-in, add their Unfold user id to `config.ploeg.userTeams` in your second values file ([Set up sign-in](self-host-the-whole-stack.md#5-set-up-sign-in), step 5).

Then set up [backups](self-host-the-whole-stack.md#10-back-up) before you rely on it.

## What the file decides for you

| Choice | Value | Why |
| --- | --- | --- |
| Changes in Ploeg | Proven by the person's own sign-in; name-and-password sign-in is off | Ploeg refuses to connect anything for a person it cannot check |
| Connecting accounts | On, for the administrators' group only | They do it once, on the screen |
| Registering repositories and binding Lists | On, for the administrators' group. With GitLab also for whoever is Maintainer of the repository there; Unfold asks GitLab, for which people link their own account with the scope `read_api` | The person who answers for a repository decides whether agents work in it ([ADR-0071](../adr/adr-0071-whoever-maintains-a-repository-connects-it-to-a-project.md)) |
| Credentials people connect | In the namespace `unfold-connections`, or in OpenBao | Ploeg writes them; neither Unfold nor an agent reads them |
| Spending | One budget per task and one cap per day for the Team | Ploeg starts nothing over it |
| Workers | A CronJob that looks for work every minute | It needs no KEDA |
| Network | Agents reach the gateway and the forge. With a forge on the internet, that is every public address on its port | A NetworkPolicy knows no host names. A Service or an IP address in the file gives a rule for that one alone. A GitLab on a private address needs two rules in your second values file, which the cluster check writes out for you |

Every other value keeps the chart's default. [ADR 0077](../../apps/unfold/docs/adrs/0077-one-settings-file-becomes-the-helm-values-of-a-fresh-installation.md) records the reasons.
