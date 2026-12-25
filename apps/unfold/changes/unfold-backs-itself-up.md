---
type: added
---
Give Unfold a bucket and it backs itself up every six hours, comes back by itself after a lost disk, and tells you when backups stop.

Until now Unfold had no backup of its own. Set `config.backup` to an S3-compatible bucket, and Unfold sends a checked and encrypted copy of its database every 6 hours and right before each upgrade. On an empty volume it starts from the newest one. To undo a mistake, name an earlier backup in the settings. **Settings › Administration** shows them all and has **Back up now**. **Settings › Environment** says so when there are none. [Backups](https://github.com/unfold-hq/unfold/blob/development/apps/unfold/docs/operations/storage.md#backups) has the settings.
