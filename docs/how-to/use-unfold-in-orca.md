---
type: how-to
audience: [developer]
owner: unfold
last_verified: 2026-12-31
verified_by: "Ran the plugin in the Orca 1.4.327 desktop app on Linux against the deterministic demo, directly and behind a stand-in sign-in: connecting, the board, answering, leaving a note, stopping, the start form, opening an agent's branch as a workspace, showing it again after a push, opening it again with commits of its own after its worktree was removed, starting Claude Code there, the external link, and Open in Orca sent to the routes the button uses. Read a project there, said what should change, and read the work it offered and all work of the project, against the deterministic demo. A step on this computer was drawn and pressed through in the panel's own tests in Orca, with a stand-in for Docker; the containers themselves ran on Linux without Orca. Took on whole tasks of one's own there, from a stopped Work Item and from the start form, against the real server with a stand-in for Ploeg: the branch in a worktree, the agent's first message, and the page once the pull request was open. Compared version 0.3.0 and 0.3.1 there on work that became ready for review: Orca refused the notification of the first and took that of the second. Started the real Claude Code there, against a stand-in for its model, with a first message of 7,071 characters, which arrived whole. Ran apps/unfold/test/orca-plugin.test.ts, orca-connection.test.ts, orca-workspaces.test.ts, orca-own-steps.test.ts, orca-own-work.test.ts and orca-projects.test.ts (single sign-on and password sign-in against the real server, real Git) and the panel's own tests with orca plugin test. Handed a conversation over in Unfold Desktop on Linux and brought it back, with stand-ins for Claude, Ploeg, the tracker and GitHub: with and without changed files, with a commit and a push that were refused, and as a ticket alone. Followed three agents there at once, steered one, answered another and said something to all of them, with the same stand-ins. Walked through changes there, sent one back with a remark at a line, merged one after its checks, and let four in at once of which two no longer fitted, on real branches with a stand-in for GitHub. Signed in there for the first time, read a project without its folder, chose a folder, switched between projects, took a project off the list and put it back, and searched the tickets of all projects; ten of these walks run as end-to-end tests of the app with a stand-in for the plugin's answers. Not run: macOS and Windows, a remote Orca host, and a notification on a screen."
---

# Use Unfold in Orca

Use this when you work in [Orca](https://orca.dev) and hand work to Unfold's agents too. Result: Orca's status bar counts what waits for you, a panel beside your own agents lets you start, follow and steer that work, and an agent's branch opens as a workspace of your own.

Orca's plugins are in alpha and work in its desktop app, version 1.4.274 or newer.

## 1. Install the plugin

Turn on plugins under **Settings › Plugins** in Orca. Then open **⋯ › Catalog sources…**, enter these two and choose **Add source**:

| Field | Value |
| --- | --- |
| Git URL | `https://github.com/unfold-hq/unfold.git` |
| Git ref | `development` |

**Unfold** is now in the list. Choose **Install** and read what it may do. Or do both in a terminal; each command first prints what you agree to, with the same command to run again:

```sh
orca plugin catalog add https://github.com/unfold-hq/unfold.git --ref development
orca plugin install unfold-hq.unfold
```

On Linux the command is `orca-ide`. Orca installs new versions by itself, and asks again only when one wants more access.

## 2. Connect

Open the Unfold panel in the right sidebar, enter the address of your Unfold and choose **Connect**. If your Claude Code already reports to an Unfold, its address is filled in.

* **With single sign-on**, the panel shows a code and opens a page in your browser. Approve it only when the page says **Orca on <your computer>** with the same code.
* **Without single sign-on**, sign in with your name and password. Orca keeps the session, never the password.

You stay signed in for thirty days, and longer while you use it. **Sign out** at the bottom of the panel ends the sign-in at Unfold too.

## 3. See what waits for you

The status bar shows how much waits for you. Choose it to open the panel, which lists your projects first, then what needs you, reviews, what you do yourself, proposals, what runs and what you started. The Work Item of the workspace you are looking at is on top.

Orca notifies you when something starts waiting. Turn that off under **Settings › Plugins › Unfold**.

## 4. Say it in a project

Choose a project at the top of the panel. It is the same [project](work-with-a-project.md) as in Unfold, with your own conversation in it.

* **Conversation**: say what should change, in plain words. Unfold answers with a piece of work for every wish, each with a **Start** of its own, or **Start all** for several. What holds for all later work it offers to **keep** for every agent. The card holds the whole text an agent would read, and nothing runs before you press.
* **Work**: all work of the project, first what waits for you with the question itself, then what is ready for review, what runs and what is done.

The conversation opens at your last messages; **Show … earlier** brings back the ones before them. A project with something for you says so in the list. Closing the panel stops nothing: the answer is there when you come back, here and in Unfold.

## 5. Start and steer work

**Start work** asks for a title, a brief and where it belongs. The repository of the workspace you are in is filled in.

Open a Work Item to answer its question, approve or reject a proposal, leave a note, take control, hand it back, try again or stop it. You see only what you may do now. Every change shows its whole text first, with what it may cost, and happens after your yes. Unfold records that text, and that it came from Orca.

## 6. Work on it yourself

**Open as workspace** fetches the agent's branch and opens it in a worktree of its own, named after the work. When the work needs you and no agent pushed a branch, it starts a new one for you from the base branch. The repository must be a project in Orca.

**Open with my agent** starts your own agent there. You first read the message it starts with, because that holds text from the tracker and from other agents, and Orca lets agents run without asking unless you changed that. Set which agent under **Settings › Plugins › Unfold**.

You can also start in Unfold: **Go on yourself** on a Work Item has a button for every computer on which Orca is open and signed in. The work opens there with the panel beside it, and Unfold says how it went ([Open work in your own app](open-work-in-your-own-app.md)).

When the agents push more, **Show workspace** brings your copy along, but never over your own commits or edits.

With Unfold's plugin for [Claude Code](link-claude-code-sessions.md) or [OpenCode and Codex](link-opencode-and-codex-sessions.md), the session of an agent you start in that workspace shows on that Work Item. An agent in a terminal hears from Orca which Work Item it is; one in a chat is linked by the branch of the workspace.

## 7. Run a step on this computer

In **Start work**, tick **Run the building step on this computer** and that step runs here, with Orca open to follow it. It is the same agent as on the cluster, in closed containers in Docker, and it reaches nothing of your computer. You see the box only when [your Ploeg offers it to your Team](do-a-task-on-your-own-computer.md).

The Work Item shows **What the agent does now**, and says when Docker still gets its images. You steer it with notes and answers, as you do an agent on the cluster.

* **Run it here** starts a step that waits for your computer, such as one you chose in Unfold.
* **Stop it on this computer** ends the agent and takes its containers away. What it pushed stays on its branch, and the step waits for you again.
* **Run it on the cluster** gives the step back, in later rounds too.

Later rounds of the same work, such as after a review, start here by themselves while Orca is open. [Run a step on your own computer](do-a-task-on-your-own-computer.md) says what the agent can reach and what to do when it does not start.

## 8. Do a whole task yourself

Choose **I’ll do this myself** on work the agents stopped on, or choose **I do** under **Who does it** in **Start work**. Unfold keeps it as your own work, no agent of a Team starts on it, and its branch opens in a worktree of its own. A repository need not be ready for agents for this, and a brief is optional. Your Ploeg must [keep work a person does](do-a-work-item-yourself.md).

The panel lists it under **You’re on it**. Work by hand or choose **Open with my agent**, push the branch and open a pull request. Unfold finds it by its branch. From the Work Item you can then:

* **Have an agent read it.** A reviewer of your Team writes its findings on the pull request, which spends from the Team's budget. In **Start work** you can ask for that beforehand. When it asks for changes the Work Item says **Your turn**, and you choose **Have it read again** after you pushed.
* **Name the pull request**, when it comes from another branch.
* **Let agents finish it.** They go on from your pull request, or start on a branch of their own when there is none.
* **It is done**, for work that needed no pull request. Otherwise it is done once the pull request is merged.

## 9. Ask Unfold in a chat

Claude Code in Orca uses the MCP servers you added to Claude Code itself, so [connect Unfold there](serve-unfold-mcp-over-https.md):

```sh
claude mcp add --scope user --transport http --client-id unfold-mcp unfold https://unfold.example.com/mcp
```

Do not add Unfold under Orca's own **Settings › MCP servers**. Orca signs in to those with a client of its own, which most identity providers refuse. Unfold's confirmations reach you as a form in the chat, also when Orca lets the agent run without asking.

In a version of Orca newer than 1.4.327 you can also [chat with Unfold itself](use-unfold-from-an-acp-editor.md#orca): start work with `/start`, follow it and decide about it, without a model in between.

## In Unfold Desktop: your project beside your session

[Unfold Desktop](https://unfoldhq.dev/desktop) has the plugin inside and shows a project without opening the panel. Once you signed in, your projects stand on the left. Select one, and three tabs on the right follow it:

* **Work** has everything you or agents took on in the project, what waits for you first. Your own work opens your session; an agent at work opens beside it, and the rest opens its Work Item.
* **Tickets** has each List of the project with its open tickets. A ticket is ready when it says what must change and when it is done; the others stand below, under **Not ready yet**, with what they lack.
* **Context** shows the project brief, notes and files. Documents saved [on request](work-with-a-project.md) stay out of automatic attachments.

You read all of this before the project's code is on your computer. To work on the code yourself, choose **Choose its folder**, or **Clone it**. The sessions you start there stand below the projects, and each project opens again as you left it.

To shorten the list, right-click a project and choose **Take off this list**, or remove it when it has a folder here. The project stays in Unfold and the folder on your disk: **Put it back** returns it, and so does **more in Unfold** below the list. A folder that is in no project of Unfold works too; it just has no work or tickets on the right.

**Tasks**, at the top left, has the open tickets of all your projects together. Search in them, or show only those that can start.

Open a ticket and choose who does it:

* **I’ll do it** keeps it as your own work, opens its branch as a workspace and starts a session with the ticket ready to send. This works for a ticket that is not ready too.
* **Agents** gives it to the Team you choose. When the ticket does not say when it is done, the app asks you that first.

Something else that comes up while you talk to your agent can become a ticket without leaving your session: the app makes it in the List of the project, with your own account in the tracker where you linked one, and no agent starts on it.

### Talk, and it falls apart into work

Several things in your head at once? Choose **Talk it out** at the top of **Tickets** and say them in any order, or type them. Each thing you want becomes a piece of work while you go on, and its words turn grey. Point at a piece to see which of your words it holds.

* What you say about a ticket that is there already goes on that ticket, and the piece names it. The rest becomes new tickets.
* Drag a piece onto another to join them, or take a piece apart again. Change a title by clicking it.
* **Start** makes the tickets and gives them to the Team you choose. **Only the tickets** makes them, and nothing starts. Nothing leaves the app before you choose one of these.
* When agents work on a ticket already, they get your words too. When a colleague works on it, your words go on the ticket and no agent starts.

A small model of your own agent cuts your words, without tools and outside your project. It reads what you said and the titles of the open tickets. Without such an agent every sentence is a piece, and you join them yourself. Talking needs **Voice** in the app's settings; typing works without it.

### The plane at the edge of your screen

See something wrong outside the app, such as on a page in your browser? While Unfold Desktop is not in front, a small paper plane waits at the edge of your screen. Drag it to the place you mean and let go. Press it without dragging when you mean the whole screen. A card opens there with a picture of that part of your screen. Say what is wrong, and choose **Start agents** to give it to agents or **Only a ticket** to keep it for later. **Never mind** and Escape send nothing.

The picture goes to the ticket and, with **Start agents**, to the agents as well. Take it off when it shows something others should not see: anybody who can read the ticket can see it. Unfold attaches pictures in ClickUp, Jira, Vikunja and Forgejo. GitHub takes none, so a ticket there has your words only, and the app says so. Your Unfold must be at least as new as this guide; an older one makes the ticket without the picture.

The plane tells you what happened with it: the ticket is made, agents work on it, and it is ready for you to look at. Drag it to another side of the screen to keep it there. To hide it, right-click it; the switch **Plane at the edge of your screen** in **Settings**, **Experimental** brings it back.

A conversation can become the ticket itself. Choose **Hand over** in the message box and the ticket stands beside your session:

* Your own agent writes it from what you said, with your own account, and adds to it while you talk on. Point at a line to see which message it came from. Change a line, take it out, or add one of your own; what you wrote stays as you wrote it.
* **Start agents** makes the ticket and gives it to the Team you choose. Files you changed go along: the app puts them on a branch of their own, commits and pushes it, opens a draft pull request, and the agents go on from there. Your folder returns to the branch it was on. Take the files out of the ticket to leave them where they are.
* **Only the ticket** makes the ticket, and nothing starts. You go on in the same session.

Nothing is made, pushed or spent before you choose one of these. When a step fails, the session comes back with the reason, and choosing again goes on from there. **Bring it back**, on the work in the **Work** tab or on its ticket, stops the agents and opens your session and its branch again.

Follow the agents while you work yourself:

* **Point at an agent** in the **Work** tab to see what it does right now: the file it changes, the test it runs, or its question.
* **Press it** and its talk comes to the middle. Your own session stands beside it and goes on, with what you had typed. Up to three stand beside the one in the middle; press one to trade places, or put it away.
* **Say something to it** in the field below its talk. An agent at work stops at a safe point and goes on with what you said. When it asked a question, your words are the answer.
* **Say it once to all of them** in the field at the bottom of the **Work** tab. Every agent at work gets it before its next step, and it stands under **Context** for the agents that start later.

Look at what the agents made before it goes in. Press work under **Ready for review** and the change stands in the middle: a picture from before and after when the agents made one, what the ticket asked with how each point shows, and the files.

* **Walk through it** goes past every changed place, with what the agent said about it and your words that led to it. The arrow keys go on and back; the lines come from your own clone of the repository.
* **Say what is not right** at a place, or at a line you press. Your remarks wait until you choose **Send it back**; the agents then get them all, each with its file and line.
* **Hold to merge** merges the pull request with your own GitHub or GitLab account, only while it still holds the commit you looked at. When its checks still run it goes in once they pass, as long as the app is open. Can you not hold a button? Press it twice.

**Let them in**, beside **Ready for review**, does that for several at once. Work you walked through is chosen already. They go in one after another, each after its own checks. One that no longer fits after another went in goes round and does not hold up the rest; **Let the agents solve it** sends it back with what is in the way.

Either way the work stands in the project in Unfold, for everybody who can see it. The app finds the project by the repository of your folder, and asks once when that is not enough.

## When it does not work

| You see | Do this |
| --- | --- |
| "Something in front of it sent the request to …" | Check your VPN. For an HTTPS access gateway, choose **Access gateway headers** for the listed server. Save each name and masked value separately, then choose **Done** and reconnect. Values require the system keychain. Remove or replace them in the same form. |
| "Unfold is unreachable" | Check the address, and whether this computer can open it in a browser. The panel keeps the last list and tries again by itself. |
| "It expired or was signed out" | Choose **Connect** again. |
| "Add owner/repository to this app as a project" | Add your clone of that repository to Orca. The plugin compares its remote with the pull request. |
| "It did not take its first message" | The agent was not ready in time, for example because it asks you to sign in. Do what its terminal asks, then start it again from the panel. |
| "Not handed in" | Your agent is done but the step could not be handed in; the notification says why. Fix that, and the plugin tries again by itself. |
| "It is not open here yet" | The work is yours, but its branch could not be opened; the reason is behind it. Fix that and choose **Open as workspace**. |
| "This Unfold is too old to say which branch to open" | Ask whoever runs your Unfold for version 0.4.0-rc.392 or newer. The rest of the panel works. |
| "This Unfold is too old to talk about a project here" | Ask whoever runs your Unfold for a newer version. The rest of the panel works. |
| "It holds commits of your own" or "edits you did not commit" | The agents pushed more than your copy has. Push or put away your own work, then choose **Show workspace**. |
| "It got a branch name of its own" | The branch is checked out in a folder Orca does not list. Close it there, or add that folder to Orca. |
| **Go on yourself** in Unfold has no button for Orca | Open Orca on that computer and look whether the panel is signed in. The button is there while Orca is open, and for a minute after. |
| "This confirmation is too old" | Look at the change again. A yes counts for ten minutes. |
| The panel or the status bar item is missing | Run `orca plugin list`, and `orca plugin logs unfold-hq.unfold` to see why it stopped. |

## Related

* [The plugin and what it can reach](../../apps/unfold/extensions/orca/README.md)
* [Unfold ADR 0101](../../apps/unfold/docs/adrs/0101-a-plugin-puts-unfold-beside-a-persons-own-agents-in-orca.md): why it is built this way
