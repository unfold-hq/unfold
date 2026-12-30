# The page of Unfold Desktop

On 2026-12-30 the owner asked for Unfold Desktop on the site: it is "the cockpit of Unfold, the client", and its installers and releases belong there. The choices below are Claude's.

Unfold Desktop is an app for people who run agents of their own on their computer. Unfold's panel is built in, so the work they gave away stands beside the work they kept. The source of the app is in a private repository. The source of the panel is public, under `apps/unfold/extensions/orca`.

## The moment

"Six windows open. Where was I?" Somebody who works with agents has terminals, a pull request, a ticket and an email open, and three of them wait for an answer. The drawing shows those six windows on top of each other. The reader puts them in one, and then sees which three wait. The home page says the same without the drawing, right after how a task comes back: "And this is where you sit."

## What the page says before and after the first public version

| Part         | No public version                                      | A public version                                                                   |
| ------------ | ------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| The button   | "Tell me when I can", to the form                      | "Download the app", to the downloads                                               |
| The form     | Asks for an address, to hear when it can be downloaded | Asks for a first task, like every other page                                       |
| The download | Nothing. The page says that you cannot download it yet | Every system with its size, its first start and its checksum, and the other places |

Nobody has to change the page for that. [Architecture](../architecture.md#the-page-of-unfold-desktop) says where the release comes from.

## What the page does not promise

- The app is free for your own work, and its source is not public. The page says both in one sentence, because the rest of the site says that Unfold is open source.
- Without an Unfold of your own there is nowhere to give work away to. The app still runs your own agents.
- Without a signature from Apple or Microsoft the first start gives a warning. The page says which one and what to choose, and drops those steps for a file that is signed.
- There is no word about a store or a package manager until the release names one.
- The phone app is announced and not offered: it has no public version yet, and the desktop version of 30 December cannot connect to a phone.

## The phone app

"You are on the couch. Your agent has a question." The app only works on the network of your own computer, so the moment is one at home and not on a train. The page says the three things that decide whether it is for you: it talks to your own computer over your own network, there is no account and no server in between, and an alert comes only while the app is connected. The picture is the bottom of the phone, where the question of the agent and the typed answer stand together.

## The pictures

They are photographs of the app and not drawings: Unfold Desktop 1.4.327 on Linux, with Unfold's own demo in the panel and Claude Code in the middle. The text of the agent was written by us and served by a stand-in for the model, so nothing was spent and no work of a real person is on it. The page says that the work is made up. A phone gets the panel alone, because the whole window is unreadable there.

The app cannot be started in the site's build, so these four files are committed in `public/media/desktop` and do not renew themselves. Take them again when the app or the panel looks different. `phone.avif` there is cut from the phone app's store picture, `mobile/fastlane/metadata/android/en-US/images/phoneScreenshots/2.png` in the app's own repository. The app shows its conversations in English, so both languages use the same picture.
