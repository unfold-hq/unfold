---
type: reference
audience: [owner, operator, contributor]
owner: unfold
last_verified: 2026-12-25
verified_by: "Backups run on 2026-12-25 on a kind cluster against Garage 2.4.1: a deleted volume with 46,685 rows back in 7 seconds, a named backup, a copy before an upgrade, and a bucket that went away, with the notices on ntfy. Rotation and the lost key run on a kind cluster on 2026-12-24. The store key section written with the implementation on branch feat/no-shared-sandbox-credentials (src/store.ts, test/store-key.test.ts). Written with the implementation on branch feat/sqlite-hygiene: src/store.ts constructor, optimize and quickCheck, src/store-upkeep.ts and the upkeep hook in src/insight.ts; test/store-upkeep.test.ts passed. Durability trade-off from the 2026-10-20 research on single-replica restarts (section 3); the owner accepted it."
---

# Storage

Unfold keeps its state in one SQLite database, `unfold.sqlite`, with one writer process ([ADR 0002](../adrs/0002-native-node-and-single-writer-storage.md)). This page says how that database is tuned and checked, and what to do when a check fails. [Backups](#backups) says how a lost or damaged database comes back.

## Durability: `synchronous=NORMAL`

The database runs in WAL mode with `PRAGMA synchronous=NORMAL`. A commit is appended to the write-ahead log without waiting for the disk to confirm it; the disk is synced when the log is checkpointed into the database.

- **What it protects.** The database is never corrupted by a crash, a killed process or a power loss. A process that crashes or is killed loses nothing: the operating system still writes the log.
- **What it gives up.** A power loss or a node crash can lose the last commits before the most recent checkpoint. The database opens at an earlier, consistent state.
- **Why that is acceptable.** Ploeg owns work state; Unfold's own records, such as action records, events and views, can lose their newest rows without breaking an invariant. The owner accepted this trade-off on 2026-10-20.
- **What it buys.** Every mutating request writes at least one row. With `FULL`, each commit waits for one fsync, which on network-replicated storage such as Longhorn is a round trip to every replica.

A deployment that cannot accept losing recent commits on power loss needs `FULL` back, and an ADR that supersedes this choice.

## Planner statistics: `PRAGMA optimize`

Opening the database runs `PRAGMA optimize=0x10002`, which looks at every table and analyzes those whose statistics are missing or stale. While the server runs, the hourly maintenance tick runs `PRAGMA optimize` again once four hours have passed since the last run. Both are cheap when nothing changed, and they keep query plans sound as `events`, `product_event` and `action_records` grow.

## Integrity check: `PRAGMA quick_check`

Once a day the hourly maintenance tick runs `PRAGMA quick_check`. It never runs at boot: it reads the whole database, which takes a few hundred milliseconds on a database of about 90 MB and grows with it. The first check after a start is the first maintenance tick, a minute later, when the previous check is more than a day old. The time of the last check is stored in the database, so restarts do not postpone it.

A passing check logs `store.quick_check` with `ok: true` and how long it took. A failing check:

1. logs `store.quick_check` at level `error` with `ok: false` and the first problems SQLite reported,
2. sends a `fatal` error report tagged `feature: store`, `check: quick_check` through the configured error reporting ([error reports](live.md#error-reports)),
3. checks again the next day and reports again while the problem remains.

## The store key

Unfold encrypts its stored secrets (people's links, relay credentials, sign-in grants) with AES-256-GCM under one 32-byte key. Where that key lives:

- **`UNFOLD_STORE_KEY` set.** The key comes from the environment, as base64 or 64 hex characters. In the chart, `storeKey.existingSecret` and `storeKey.secretKey` name the Secret, or `externalSecrets.storeKey` names the vault entry an ExternalSecret copies into one ([chart README](../../ops/helm/unfold/README.md#secrets-and-the-store-key)). A key kept in `credentialsSecret` is named the same way, with `storeKey.existingSecret` set to that Secret and `storeKey.secretKey: UNFOLD_STORE_KEY`. The key then never touches the data volume, so a copy of the volume or a backup alone does not open the secrets.
- **Unset.** The workbench creates `unfold.sqlite.key` next to the database on first start and reads it from there. This is the default for a local or demo workbench. In live mode the chart renders it only while `storeKey.allowFileOnDataVolume` is `true`, and its install notes then warn that one copy of the volume opens every stored secret; with `false` it refuses to render.

A malformed `UNFOLD_STORE_KEY` stops the start rather than falling back to a file.

### Moving the key off the volume

1. Copy the existing key into your vault. The image has no shell, so let Node print it: `kubectl -n unfold exec deploy/unfold -- node -p 'fs.readFileSync("/data/workbench/unfold.sqlite.key","base64")'`. Using the same bytes means older backups still open with the key in the vault.
2. Point `storeKey.existingSecret` at the Secret that carries it and roll the workbench.
3. On start the workbench opens every stored secret with `UNFOLD_STORE_KEY`. A row only the key file opens is sealed again under `UNFOLD_STORE_KEY`, so a new key works too. Then the database is checkpointed, the key file is deleted and `store.key_adopted` is logged with the number of resealed rows.
4. If neither key opens a row, the start stops with `UNFOLD_STORE_KEY does not open the stored internal state` and nothing changes: the key file stays where it was.

With a new key rather than the file's bytes, a backup taken before the move needs the old key file, so keep it with those backups until they age out.

### Rotating the key

Unfold takes the key it replaces from `UNFOLD_STORE_KEY_PREVIOUS`. At start it opens each stored secret with the new key or else with the previous one, and seals what only the previous key opens again under the new key.

1. Put both keys in the vault entry or Secret: the new one, 32 random bytes as base64 (`openssl rand -base64 32`), under the name `storeKey` uses, and the old one beside it, for example as `previous`.
2. Name the old one in the values and upgrade.

    ```yaml
    credentialRefs:
      UNFOLD_STORE_KEY_PREVIOUS: {name: unfold-store-key, key: previous}
    ```

3. Look for `store.key_rotated` in the log of the workbench. It says how many secrets were sealed again. If neither key opens a secret, the start stops with `UNFOLD_STORE_KEY does not open the stored internal state` and nothing changes.
4. Take the entry out of `credentialRefs`, upgrade, and remove the old key from the Secret. Keep it in the vault with the backups taken under it until they age out.

A workbench that restarts with only the new key stops at start and changes nothing. Step 2 lets it start.

### When the key is lost

Without the key nobody can read the stored secrets, and the workbench does not start: `UNFOLD_STORE_KEY does not open the stored internal state`. Look for the key first: in the vault's older versions, in a copy of the Secret, or in `unfold.sqlite.key` on the volume or in a backup. Someone who finds it later cannot get back what step 2 removes, so copy the volume if there is any chance.

If it is gone, remove the secrets and go on with a new key. Accounts, sessions with their history, settings and the audit trail stay, because they are not sealed with it.

1. Put a new key in the Secret `storeKey` names, and restart the workbench. It stops at start with the message above.
2. Remove what the new key does not open, in a copy of the stopped pod:

    ```sh
    pod=$(kubectl -n unfold get pods -l app.kubernetes.io/name=unfold -o name | head -1)
    kubectl -n unfold debug "$pod" --copy-to=unfold-store-key --container=workbench --attach -- node scripts/store-key.ts forget
    kubectl -n unfold delete pod unfold-store-key
    ```

    It prints how many secrets of each kind it removed.
3. The workbench starts at its next attempt. `kubectl -n unfold rollout restart deploy/unfold` makes it start now.

What has to be done again:

- **People** sign in again when Unfold proves them to Ploeg, link their accounts again and connect their editors again.
- **An administrator** enters the tokens of the connections made on the screen again, and the secrets of webhooks.
- **Sessions** that were working, or whose change was not delivered yet, cannot go on. Duplicate them.

## Backups

Give Unfold a bucket and it backs its own database up while it keeps working. Without one it makes no backups, and a lost volume takes every account, connection, project, note and record of who did what with it. The agents' work is safe either way: that is in Ploeg, your forge and your tracker.

Unfold does this itself because nothing else can do it well from the outside. A snapshot of the volume can catch the database halfway a write, the image has no shell to copy a file with, and a job beside Unfold cannot mount a volume that only one pod may hold.

```yaml
config:
  backup:
    url: https://s3.eu-central-1.amazonaws.com/acme-backups
    region: eu-central-1
    prefix: unfold/production
credentialsSecret: unfold-credentials   # holds UNFOLD_BACKUP_ACCESS_KEY_ID and UNFOLD_BACKUP_SECRET_ACCESS_KEY
storeKey:
  existingSecret: unfold-store-key
```

- **The bucket.** Any S3-compatible one works. Keep it outside the cluster, so it is still there when the cluster is not. The key pair has to list, read, write and delete under the prefix. Without the right to delete, backups still work and the bucket's own lifecycle rule has to remove old ones, which also keeps them safe from somebody who takes over Unfold.
- **The prefix.** Give each installation its own. Two that share one would restore each other's backups. To practise with a copy of an installation, give the copy a key pair that can only list and read ([Move to another cluster](../../../../docs/how-to/move-to-another-cluster.md#2-practise-without-touching-real-work)).
- **The store key.** Unfold encrypts each backup with a key it derives from [`UNFOLD_STORE_KEY`](#the-store-key), so whoever reads the bucket reads nothing. A key in a file on the volume would be lost with the volume, so Unfold refuses to start with a bucket and no `UNFOLD_STORE_KEY`. Keep the key in your vault: without it no backup opens.
- **How often.** Every 6 hours, or what `backup.everyHours` says. All backups of the last two days stay, then the newest of each day and every one made before an upgrade, for 30 days or what `backup.keepDays` says. The newest three always stay.

Before a backup leaves, Unfold turns the copy into one file and runs [`quick_check`](#integrity-check-pragma-quick_check) on it. It needs free space on the volume for twice the database, and says so when there is too little.

**Settings › Administration › Backups** shows the newest backup, the ones in the bucket and a button to make one now. Nobody has to look there: when the newest backup is 6 hours later than planned, administrators who ask for [notices about the platform](notifications.md#when-the-platform-needs-an-administrator) get one with the reason. In the logs, `backup.made` and `backup.failed` say the same, and `backup.prune_failed` or `backup.delete_refused` that old ones stay.

A backup holds the database. It does not hold the changes of Unfold's own sessions that wait for a review (`candidates/` in the data directory), and it holds people who were [removed](personal-data.md) after it was made.

### Coming back after the volume is lost

Start Unfold with the same settings and the same store key on an empty volume. It takes the newest backup, checks it and starts with it. Administrators get a notice that says how old it was: what people did in Unfold after it is gone. Ploeg went on in the meantime, so Unfold shows its work again within minutes.

Try this once before people rely on Unfold. With Helm, the last command makes the new volume, and seconds later Unfold runs again:

```sh
kubectl -n unfold scale deployment/unfold --replicas=0
kubectl -n unfold delete pvc unfold-data
helm upgrade unfold oci://ghcr.io/unfold-hq/charts/unfold --version <version> -n unfold -f values.yaml
```

When the bucket does not answer, Unfold does not start on an empty volume. An empty Unfold would look like lost data, and would never go back to a backup by itself any more. This also means that a new installation with a wrong bucket or key says so at its first start.

### Going back to a backup

For a mistake, a damaged database or an upgrade that an older version cannot undo:

1. Take the name of the backup from **Settings › Administration › Backups**, or from the bucket when Unfold does not start. A name says when it was made, by which version and why, such as `20261225T031500Z_0.4.0-rc.252_upgrade`.
2. Set `config.backup.restore` to that name and upgrade the release. Unfold goes back once, however often it starts with the setting there, and keeps the database it replaced as `unfold.sqlite.before-restore` in the data directory for `backup.keepDays`.
3. Take the setting out. Until then the Administration page asks for it, because on an empty volume a named backup goes before the newest one. Without it, Unfold may go back to the same backup a second time later.

Records of the [audit trail](audit-siem.md) that came after the backup are gone too. With [signed copies in a bucket](audit-siem.md#sign-the-chain-head-and-copy-it-off-the-box), administrators hear up to which record, and the check of the trail keeps saying so until a newer copy goes past that record. The system you send the trail to may still have them.

A backup that is damaged or was made under another store key replaces nothing: Unfold does not start, and the log says why.

### Before an upgrade

When a new version starts for the first time, Unfold copies the database aside before that version opens it, and sends the copy to the bucket once it runs. So the state from right before the upgrade is always there. When that copy cannot be made, the log says `backup.copy_before_upgrade_failed` and the upgrade goes on.

## When the check fails

1. Stop the workbench, so nothing writes to the damaged file.
2. Copy `unfold.sqlite` and `unfold.sqlite-wal` aside for analysis, with `unfold.sqlite.key` if the workbench still keeps its [key](#the-store-key) in a file.
3. [Go back](#going-back-to-a-backup) to the last backup made before the first failing check. A copy you made yourself goes in place of `unfold.sqlite`, with the key it was written under.
4. Run the check against the restored copy before relying on it: `sqlite3 unfold.sqlite 'PRAGMA quick_check'` prints `ok` for an intact database.
