---
title: 'cosign says “resource temporarily unavailable” when you sign several images at once'
description: Up to version 2.5.0, cosign processes on one machine get in each other’s way. Upgrade, or give each one its own folder.
published: 2026-12-24
updated: 2026-12-30
counted:
  hit: 8
  of: 12
  caption: '8 of 12 cosign processes failed with version 2.4.3'
---

Do you sign or verify several images at the same time on one machine? Then cosign 2.5.0 and older can stop with this error:

```text
Error: getting Rekor public keys: creating cached local store: resource temporarily unavailable
```

Upgrade to 2.5.1 or newer and it is gone. If you can't upgrade yet, give every cosign process its own folder with `TUF_ROOT`.

## Two processes want the same folder

cosign keeps the public keys of Sigstore in `~/.sigstore/root`. An older cosign locks the store in that folder while it uses it. A second cosign that starts in the meantime doesn't wait for the lock and stops with the error above.

It doesn't help to fill the folder first by running cosign once. With 2.4.3, 7 of 12 processes still failed after that.

## Which versions have it

We ran `cosign verify` on four images at the same time, with one shared folder, and repeated that at least three times per version:

| cosign | Processes | Failed |
| ------ | --------- | ------ |
| 2.4.3  | 12        | 8      |
| 2.5.0  | 12        | 5      |
| 2.5.1  | 16        | 0      |
| 2.5.2  | 16        | 0      |
| 2.5.3  | 36        | 0      |
| 2.6.0  | 12        | 0      |
| 2.6.6  | 12        | 0      |
| 3.1.7  | 12        | 0      |

You can try it yourself with our public images:

```sh
export TUF_ROOT=$(mktemp -d)
for image in ploegd claude-runner ploeg-worker agent-runner; do
  cosign verify \
    --certificate-oidc-issuer https://token.actions.githubusercontent.com \
    --certificate-identity-regexp '^https://github.com/ploeg-hq/ploeg/' \
    "ghcr.io/ploeg-hq/$image:0.2.0-rc.290" > /dev/null &
done
wait
```

## If you can't upgrade

Give each process its own folder. Do the same around `cosign sign` and `cosign attest`:

```sh
store=$(mktemp -d)
pids=()
for image in ploegd claude-runner ploeg-worker agent-runner; do
  TUF_ROOT="$store/$image" cosign verify \
    --certificate-oidc-issuer https://token.actions.githubusercontent.com \
    --certificate-identity-regexp '^https://github.com/ploeg-hq/ploeg/' \
    "ghcr.io/ploeg-hq/$image:0.2.0-rc.290" > /dev/null &
  pids+=("$!")
done
for pid in "${pids[@]}"; do wait "$pid" || exit 1; done
```

With 2.4.3 all 12 processes passed this way. They also passed with `SIGSTORE_NO_CACHE=true`, where cosign doesn't store the keys at all.

The last line matters too. A plain `wait` ends without an error, even when a cosign in the background failed. With the first script your pipeline stays green although a check failed. The second script waits for each process and stops when one fails.

## What it cost us, and what we gained

We changed our release from one image after the other to four at once. Building, scanning and signing them went from 485 and 503 seconds in the two releases before it to 279 seconds.

The first three releases after that change failed. The images were built and the version was tagged, but nothing was published. Our own test hadn't shown it, because it used a stand-in for cosign that never locked anything. [We repaired both](https://github.com/ploeg-hq/ploeg/pull/576): every image has its own folder, and the stand-in now refuses a folder that is in use.
