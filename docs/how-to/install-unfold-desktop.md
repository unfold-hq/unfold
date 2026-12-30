---
type: how-to
audience: [developer, owner]
owner: unfold
last_verified: 2026-12-30
verified_by: "PENDING"
---

# Install Unfold Desktop

Unfold Desktop is the app you run your own coding agents in, next to each other, on your own computer. It is a program of its own with its own licence: free for your own work, not to be passed on. The [download page](https://unfoldhq.dev/desktop) has every installer. This page is for installing it from a terminal.

| You use | Run |
| --- | --- |
| A Mac with an Apple chip and [Homebrew](https://brew.sh) | `brew tap unfold-hq/unfold https://github.com/unfold-hq/unfold`, then `brew install --cask unfold-desktop` |
| Windows with [Scoop](https://scoop.sh) | `scoop bucket add unfold https://github.com/unfold-hq/unfold`, then `scoop install unfold-desktop` |

There is no version for a Mac with an Intel chip.

Apple does not know the app yet, so a Mac refuses the first start, also after Homebrew. Open the app once, then choose **Open Anyway** in **System Settings › Privacy & Security** within an hour. With Scoop, Windows shows no warning.

## Get a new version

The app asks unfoldhq.dev when it starts and once a day, and tells you when there is a new version. It never installs one by itself. `brew upgrade --cask unfold-desktop` or `scoop update unfold-desktop` does.

## How the two files are kept right

Homebrew reads [`Casks/unfold-desktop.rb`](https://github.com/unfold-hq/unfold/blob/development/Casks/unfold-desktop.rb) and Scoop reads [`bucket/unfold-desktop.json`](https://github.com/unfold-hq/unfold/blob/development/bucket/unfold-desktop.json) from the default branch of this repository. The release of the app writes both, with the address and the checksum of its installers. A pull request that changes one runs [on_desktop_installers.yml](https://github.com/unfold-hq/unfold/blob/development/.github/workflows/on_desktop_installers.yml), which installs the app on a real Mac, Windows and Linux from the public addresses, starts it, keeps a picture of its first screen and removes it again.
