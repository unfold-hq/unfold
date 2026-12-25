---
type: how-to
audience: [operator]
owner: unfold
last_verified: 2026-12-25
verified_by: "Followed on a throwaway k3s 1.34 cluster with NetworkPolicy enforcement, from an image built from this checkout through the commands of steps 2 to 4, the cluster check included, to a signed-in administrator who connected ClickUp and started the GitHub App flow, with Ploeg 0.2.0-rc.163 and stand-ins for the identity provider and ClickUp. Not done with a real identity provider, GitHub or ClickUp, not with a sandbox runtime, and no agent reached a model. The authentik settings were read in Ploeg's and Unfold's code and pages, not clicked through. Adding another Team was followed on 2026-12-25 on a kind cluster with NetworkPolicy enforced, a real GitLab and a real Keycloak, while an agent of the first Team worked; the new Team then opened a merge request."
---

# Install from one settings file

To set up a fresh installation of Unfold with its Ploeg, describe it in one file of about twenty lines. A command in the Unfold image turns that file into the Helm values for both, and names every wrong or missing setting before anything reaches your cluster. Afterwards an administrator connects GitHub or GitLab, ClickUp and the repositories on the screen.

Use this for a new installation. If your code is on Forgejo, or you keep repositories and boards in Git, [write the values yourself](self-host-the-whole-stack.md#4-write-the-values) instead.

## Before you start

You need the cluster and services in [Before you start](self-host-the-whole-stack.md#before-you-start) of the full guide: Kubernetes with a network plugin that enforces NetworkPolicy, PostgreSQL, LiteLLM, an OpenID Connect provider and an ingress controller. Also:

* **A sandbox runtime** on the nodes, Kata Containers or gVisor ([Run agent code in a sandbox runtime](run-agent-code-in-a-sandbox-runtime.md)). For a trial you can do without.
* **Two host names:** one for Unfold, and one at which GitHub and ClickUp reach Ploeg from the internet.
* **Token exchange** (RFC 8693) at your identity provider. Ploeg connects a repository or board only for a person the provider vouches for.

On a cluster that other people run, first read [Install on a cluster other people run](install-on-a-cluster-other-people-run.md): it has the manifest to send them and the check that needs no rights on the whole cluster.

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

Colleagues need nothing more than their group at your identity provider: operators start work with every Team in the file, viewers read. To give somebody fewer Teams, name those in your second values file under `config.ploeg.userTeams` with the person's Unfold user id ([Set up sign-in](self-host-the-whole-stack.md#5-set-up-sign-in), step 5).

## 6. Turn on backups

Unfold backs its own database up when the file names a bucket, best one outside the cluster:

```yaml
backup:
  bucket: https://s3.eu-central-1.amazonaws.com/acme-backups
  region: eu-central-1
  prefix: unfold/production
```

Add the key pair of that bucket to the Secret `unfold-credentials`, under `UNFOLD_BACKUP_ACCESS_KEY_ID` and `UNFOLD_BACKUP_SECRET_ACCESS_KEY`. Then write the values again (step 2) and [check and install](#4-check-the-cluster-then-install) them with `helm upgrade`. Half a minute after the start, **Settings › Administration › Backups** shows the first one. [Backups](../../apps/unfold/docs/operations/storage.md#backups) says how often they are made and how one comes back.

Ploeg's PostgreSQL and the store key need [a backup of their own](self-host-the-whole-stack.md#10-back-up).

## Add another Team

A Team has its own workers, budget per task and cap per day. Add it to the settings file; work that is under way goes on during the change.

1. Name it in `installation.yaml`:

    ```yaml
    moreTeams:
      - name: marketing
        taskBudgetUsd: 3
        dailyCapUsd: 10
    ```

2. Give its workers a token, before the upgrade. Ploeg reads the list of tokens when it starts, and the upgrade restarts it. This keeps the tokens that are there and needs `jq`:

    ```sh
    team=marketing
    worker_token="$(openssl rand -hex 32)"
    kubectl -n unfold get secret ploeg-worker-bootstrap -o json \
      | jq --arg team "$team" --arg token "$worker_token" '
          (.data["registry.json"] | @base64d | fromjson + [{token: $token, team: $team, role: ""}] | tojson | @base64) as $registry
          | {data: {"registry.json": $registry, "\($team)--default": ($token | @base64)}}' \
      | kubectl -n unfold patch secret ploeg-worker-bootstrap --patch-file /dev/stdin
    ```

    If you keep your Secrets in a vault, add the key `marketing--default` and the entry in `registry.json` there instead.

3. Write `values.yaml` again (step 2), [check the cluster](#4-check-the-cluster-then-install), and upgrade with the same files as before:

    ```sh
    helm upgrade unfold oci://ghcr.io/unfold-hq/charts/unfold --version <version> -n unfold -f values.yaml
    ```

The Team is then one of the choices when you make or edit a project. Its workers ask for CPU and memory once a minute even when nothing waits, so leave room for one worker per Team. When they stop with `claim: HTTP 401`, the token is missing in `registry.json` or Ploeg has not restarted since you added it: `kubectl -n unfold rollout restart deployment/ploeg`.

## What the file decides for you

| Choice | Value | Why |
| --- | --- | --- |
| Changes in Ploeg | Proven by the person's own sign-in; name-and-password sign-in is off | Ploeg refuses to connect anything for a person it cannot check |
| Connecting accounts | On, for the administrators' group only. The screens offer only the forges and trackers under `connect` | They do it once, on the screen |
| Registering repositories and binding Lists | On, for the administrators' group. With GitLab also for whoever is Maintainer of the repository there; Unfold asks GitLab, for which people link their own account with the scope `read_api` | The person who answers for a repository decides whether agents work in it ([ADR-0071](../adr/adr-0071-whoever-maintains-a-repository-connects-it-to-a-project.md)) |
| Credentials people connect | In the namespace `unfold-connections`, or in OpenBao | Ploeg writes them; neither Unfold nor an agent reads them |
| Spending | One budget per task and one cap per day for each Team | Ploeg starts nothing over it |
| Workers | A CronJob that looks for work every minute | It needs no KEDA |
| Network | Agents reach the gateway and the forge. With a forge on the internet, that is every public address on its port | A NetworkPolicy knows no host names. A Service or an IP address in the file gives a rule for that one alone. A GitLab on a private address needs two rules in your second values file, which the cluster check writes out for you |

Every other value keeps the chart's default. [ADR 0077](../../apps/unfold/docs/adrs/0077-one-settings-file-becomes-the-helm-values-of-a-fresh-installation.md) records the reasons.
