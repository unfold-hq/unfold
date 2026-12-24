---
type: added
---
An administrator can replace the key that seals Unfold's stored secrets without a shell in the pod, and start again after losing it.

Set the old key as `UNFOLD_STORE_KEY_PREVIOUS` for one start to rotate. When the key is lost, `node scripts/store-key.ts forget` removes only what nobody can open any more: [the store key](https://github.com/unfold-hq/unfold/blob/development/apps/unfold/docs/operations/storage.md#the-store-key).
