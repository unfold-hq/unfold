---
type: how-to
audience: [operator]
owner: unfold
last_verified: 2026-12-25
verified_by: "Followed on 2026-12-25 between two kind clusters with Kubernetes 1.36 and Helm 4.3.1, with Ploeg 0.2.0-rc.213, a real GitLab 19.7, a stand-in for ClickUp and an S3 bucket: once in each direction, the second time with these commands and with an agent at work. Twelve seconds passed between stopping the old installation and installing the new one, and about a minute until people were back. The copy of step 2 ran beside the working installation with every row of the table applied while two tasks were worked on. Without the first row, a copy took a real task within a second. Not tried: KEDA, OpenBao and a gateway that moves as well."
---

# Move to another cluster

To move Unfold and its Ploeg to another Kubernetes cluster, stop them on the old one, copy Ploeg's database and the Secrets, and install the same values on the new one. Unfold brings its own data back from its [backup](../../apps/unfold/docs/operations/storage.md#backups). People keep their accounts and stay signed in, and tasks that were assigned in the meantime start by themselves.

**Never let two copies hold the same connections.** Ploeg hands out a task once, but only within its own database. A second Ploeg with the same ClickUp, GitLab or GitHub credentials takes the same tasks within seconds. Two agents then work on one branch, you pay for both, and the task and people's phones get every message twice. So the credentials move last, after the old Ploeg has stopped.

The commands use the names of [Install from one settings file](install-from-one-settings-file.md): the release `unfold` in the namespace `unfold`, and `unfold-connections` for the credentials that people connected on the screen. `old` and `new` are the two clusters in your kubeconfig, and `$OLD_DB` and `$NEW_DB` the connection URIs of Ploeg's database on each side.

## 1. Prepare the new cluster

1. Set up what Unfold needs there ([Before you start](self-host-the-whole-stack.md#before-you-start)): the network plugin, the sandbox runtime, the ingress, the certificates and PostgreSQL. Use a PostgreSQL that is no older than the one you have.
2. Let the new cluster reach the model gateway. If the gateway moves as well, give it the same model names.
3. Create the namespaces `unfold` and `unfold-connections`.
4. Create the roles that read Ploeg's tables, because a database dump holds none ([Prepare the new server](https://github.com/ploeg-hq/ploeg/blob/development/docs/how-to/move-to-another-database.md#1-prepare-the-new-server)).
5. Give Unfold a [bucket for its backups](../../apps/unfold/docs/operations/storage.md#backups) if it has none yet. Both clusters must reach it.
6. Compare the values you use now with what runs on the old cluster. A change somebody made by hand does not come along:

    ```sh
    kubectl config set-context old --namespace unfold
    helm --kube-context old get manifest unfold -n unfold | kubectl --context old diff -f -
    ```

Keep both host names, the one of Unfold and the one at which trackers and forges reach Ploeg. [Another host name](#if-a-host-name-changes) takes more work.

## 2. Practise without touching real work

You can start a copy on the new cluster while the old one keeps working, as long as the copy holds no credential with which it can act:

| Leave out or change | Because otherwise |
| --- | --- |
| Leave `unfold-connections` empty, and give a tracker or forge token that your values name a made-up value | The copy takes real tasks, and writes on tasks and merge requests |
| Set `ploeg.executor.enabled: false` | The copy starts agents |
| Give the gateway's master key a made-up value | A Run that was in progress looks dead in the copy after a few minutes, and the copy blocks the model key of the agent that is really working on it |
| Leave `config.notifications` out of the values | People get every notice twice |
| Use a key pair for the bucket that can only list and read | The copy adds its own backup, and that is then the newest one |

Copy the rest with the commands of step 4, and install with these values. To look around, point both host names at the new cluster in the `hosts` file of your own computer. You should see your people, projects and Work Items. Complaints about the tracker, the gateway and the backup in the logs of the copy are what you asked for.

Afterwards run `helm uninstall`, delete the volume `unfold-data` and drop the copied database, so that the real move starts clean.

## 3. Stop the old one

1. Lower the lifetime of the DNS records of both host names to a minute, a day ahead.
2. Ask people to accept, send back or cancel the changes of their own sessions in Unfold. The backup does not hold changes that wait for a review.
3. [Drain the workers](../../apps/ploeg/docs/how-to/drain-workers.md), which also covers Flux. You can skip this when a few tasks may cost money twice: an agent that is working when Ploeg stops finishes its change but cannot report it, and about five minutes later the new cluster starts that task over.
4. Press **Back up now** in **Settings › Administration › Backups**, and go on straight away. What people do in Unfold after this backup is lost.
5. Stop both:

    ```sh
    kubectl --context old -n unfold scale deployment/unfold deployment/ploeg --replicas=0
    kubectl --context old -n unfold wait --for=delete pod -l app.kubernetes.io/name=ploeg --timeout=2m
    ```

From here nobody can use Unfold. Trackers and forges get no answer to their webhooks, and Ploeg catches up on those later.

## 4. Copy the database and the Secrets

```sh
pg_dump --no-owner "$OLD_DB" | psql --set ON_ERROR_STOP=1 --single-transaction "$NEW_DB"
```

An error stops the copy and leaves the new database empty.

A secret mechanism such as External Secrets brings most Secrets to the new cluster by itself. The ones in `unfold-connections` are Ploeg's own, and it changes them while it runs because some tokens expire within hours. Copy those only now:

```sh
copy_secrets() {
  kubectl --context old -n "$1" get secrets --field-selector type!=helm.sh/release.v1 -o json \
    | jq '.items |= map(select(.metadata.ownerReferences == null)
        | {apiVersion, kind, type, data, metadata: (.metadata | {name, labels, annotations})}
        | del(.metadata.annotations["kubectl.kubernetes.io/last-applied-configuration"]))' \
    | kubectl --context new -n "$1" apply --server-side -f -
}
copy_secrets unfold-connections
copy_secrets unfold
```

Leave out the last line when a secret mechanism fills `unfold`. The commands write nothing to your disk. Then put the new database's address in the Secret that `ploeg.database.existingSecret` names.

`unfold-store-key` must be the same key. Without it Unfold cannot open its backup.

If you keep connections in OpenBao or Vault instead, let the new cluster's Ploeg sign in to the same store ([Configure a connection secret store](../../apps/ploeg/docs/how-to/configure-a-connection-secret-store.md)).

## 5. Start on the new cluster

```sh
helm --kube-context new install unfold oci://ghcr.io/unfold-hq/charts/unfold --version <version> -n unfold -f values.yaml
```

Take the version that ran on the old cluster, and upgrade another day. Unfold finds an empty volume and starts from the newest backup. Then point the DNS records of both host names at the new cluster.

Administrators get a notice that Unfold came back from a backup, with the time it was made.

## 6. Check

1. The log of Unfold has one line `backup.restored`, with the time of step 3.
2. **Settings › Connections** shows every account as connected.
3. Assign a small task and follow it to its pull request.
4. Merge a pull request that was opened before the move. Its Work Item becomes done, which proves that the forge reaches the new cluster.
5. If you use KEDA, `kubectl --context new -n unfold get scaledjobs` shows `READY` as `True`.

## 7. Keep the old one from starting again

A GitOps tool that still knows the old installation brings it back, and then two copies work on the same tasks. Take it out of the old cluster's repository first. Then uninstall it, and leave its database and the volume `unfold-data` for a week or two:

```sh
helm --kube-context old uninstall unfold -n unfold
kubectl --context old delete namespace unfold-connections
```

Do not press **Disconnect** on a screen of the old installation: that also takes the connection away from the new one.

**To go back** before the new cluster did any work, stop the new one, scale the old one up and point DNS back. Later than that, move back with this same page, in the other direction.

## If a host name changes

Trackers and forges call Ploeg at the address it had when a List or repository was added: `webhookUrl` in the settings file, or `PLOEG_PUBLIC_WEBHOOK_BASE` in the values. After a change Ploeg keeps working with what arrives at the old name, so:

1. Let the old name lead to the new cluster as well, and keep it that way.
2. Set the new name, and remove and add each List and repository again, on the page of its project. That registers a webhook at the new address.
3. Take the old name away once each of them was added again, and remove the old webhooks at the tracker and the forge.

Without the old name nothing is lost, but new tasks and merges are noticed at the next check, up to ten minutes later, and answers in comments may be missed.

Another host name for Unfold itself also signs everybody out, stops the notices of browsers that subscribed at the old address, and needs the new redirect address at your identity provider.

## Symptom, cause, fix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Tasks get every comment twice, or two agents push to one branch | Both installations run with the same credentials | Scale Ploeg to 0 on the old cluster, then step 7 |
| `role "ploeg_observer" does not exist` during the copy | Step 1.4 was skipped | Create the roles and copy again |
| Unfold does not start and names the bucket | The new cluster cannot reach it, or the key pair is missing | Fix that. Unfold does not start empty, so nothing is lost |
| Unfold starts, but without people and projects | `config.backup` is missing from the values | Uninstall, delete the volume `unfold-data`, and install with the bucket |
| A connection says it needs attention | Its Secret was copied before the old Ploeg stopped, and the token was replaced after that | Run `copy_secrets unfold-connections` again, or connect the account again on the screen |
