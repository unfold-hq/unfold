---
type: how-to
audience: [developer, owner]
owner: unfold
last_verified: 2026-12-30
verified_by: "installed, started and removed by on_desktop_installers.yml on Windows, Ubuntu and Fedora; the Mac through Homebrew"
---

# Install Unfold Desktop

Unfold Desktop is the app you run your own coding agents in, next to each other, on your own computer. It is a program of its own with its own licence: free for your own work, not to be passed on. The [GitHub releases](https://github.com/unfold-hq/unfold-client/releases) list the alpha installers and SHA256SUMS. Back up your profile before switching. This page is for installing it from a terminal.

| You use | Run |
| --- | --- |
| A Mac with an Apple chip and [Homebrew](https://brew.sh) | `brew tap unfold-hq/unfold https://github.com/unfold-hq/unfold`, then `brew install --cask unfold-hq/unfold/unfold-desktop@alpha` |
| Windows with [Scoop](https://scoop.sh) | `scoop bucket add unfold https://github.com/unfold-hq/unfold`, then `scoop install unfold/unfold-desktop-alpha` |
| Debian or Ubuntu | download the `.deb` from the [download page](https://github.com/unfold-hq/unfold-client/releases), then `sudo apt install ./Unfold-Desktop-*-linux.deb` |
| Fedora | download the `.rpm` there, then `sudo dnf install ./Unfold-Desktop-*-linux.rpm` |

There is no version for a Mac with an Intel chip.

To try the [Desktop alpha](https://github.com/unfold-hq/unfold-client/releases) on Apple silicon, quit Unfold and back up `~/Library/Application Support/unfold-desktop`. Both versions use that folder and install as `Unfold.app`. If Homebrew manages the stable app, run `brew uninstall --cask unfold-desktop` without `--zap`. If you installed it by hand, move the app out of Applications first.

With the tap above configured, run `brew update` and then `brew install --cask unfold-hq/unfold/unfold-desktop@alpha`. Check the version in Settings under About Unfold. The first alpha may offer 0.5.0 from the stable feed. Dismiss that offer and use `brew upgrade --cask unfold-hq/unfold/unfold-desktop@alpha` for alpha updates.

Apple does not know the app yet, so a Mac refuses the first start, also after Homebrew. Open the app once and choose **Done**, not **Move to Trash**. Then choose **Open Anyway** in **System Settings › Privacy & Security** within an hour. With Scoop, Windows shows no warning.

Homebrew installs from another list than its own only after you say that you trust it. With the full name in the command you trust this one app and nothing else.

## Connect your Unfold

The Unfold panel is part of the app: press the paper plane in the right sidebar, enter the address of your Unfold and choose **Connect**. [Use Unfold in Orca](use-unfold-in-orca.md#2-connect) says what the panel does; it works the same here.

## Get a new version

Use `brew upgrade --cask unfold-desktop@alpha` or `scoop update unfold-desktop-alpha`. For Debian, Ubuntu and Fedora, install the new package from the same GitHub release.
