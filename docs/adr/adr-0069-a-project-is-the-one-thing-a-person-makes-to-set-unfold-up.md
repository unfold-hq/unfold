---
status: proposed
date: 2026-12-24
decision-makers: Ryan Grippeling
---

# A project is the one thing a person makes to set Unfold up

## Context and Problem Statement

Getting agents to work on one repository took a person past four places that did not know each other: a page that connects a forge and adds repositories, a page that connects a tracker and binds Lists, **Projects** behind a Labs flag, and **Start work** behind another. A walk from an empty installation counted nine clicks over four screens before a List reached a Team. A project made after that connected nothing: it named a repository somebody had added elsewhere, and work from its List did not show on it. The owner's verdict was that nobody could tell how to connect Unfold, or what making a project was for.

[ADR-0048](adr-0048-projects-share-accounts-and-repositories-within-a-tenant-and-a-work-item-has-one-origin.md) already calls the Client Project "the single declaration" of its sources, repository grants, default Team and budget, and leaves open where a person makes that declaration. [ADR-0059](adr-0059-an-organisation-connects-its-forge-and-tracker-from-unfold-and-ploeg-learns-its-repositories-and-boards-at-runtime.md) decides that the connecting happens from Unfold, one binding at a time.

What does a person make in Unfold so that agents can work, and what does Unfold ask on the way there?

## Decision Drivers

* A person who wants work done thinks of a piece of software and its tasks, not of connections, targets and bindings.
* One question at a time, and only what the person knows. What has one possible answer is filled in.
* Setting up spends nothing. Money starts with a separate press that names the amount.
* The project adds no authority. Every step passes the same check as before, as the person who asked, and Ploeg keeps every credential ([ADR-0060](adr-0060-ploeg-owns-every-tracker-and-forge-connection-and-unfold-holds-none.md)).
* Ploeg's scope freeze holds: the design needs no new Ploeg route.

## Considered Options

* A project is made first, and connects its code, its List and its Team on the way
* Keep connecting and projects apart, and explain the order better
* A set-up wizard for the first time, with the separate pages for everything after it
* One settings file for everything, edited by the person who installs Unfold

## Decision Outcome

Chosen option: "A project is made first, and connects its code, its List and its Team on the way", because it is the only option where the first project and the tenth are made the same way, and where a person never has to know the order of the parts.

1. **New project asks three questions**, with one open at a time: where is the code, where do the tasks come from, and what is it called. The first two offer everything the connected accounts reach. When nothing is connected yet they send the person to connect it and bring them back with their answers kept. The third asks for a Team only when there is a choice, and then fills in the one that takes the most Lists already: projects share a Team unless somebody chooses otherwise.
2. **One request makes it** (`POST /api/client-projects/setup`). Unfold registers the repository in Ploeg, makes the Client Project, grants it the repository and binds the List to its Team. A refused repository, List or name leaves no project behind. When a step after the project fails, the project stays and shows that step.
3. **A List waits on its project** while the repository is not ready for agents, because Ploeg binds a List only to a ready repository. One press links it once the repository is ready. Unfold does not link it by itself: from that moment tasks cost money.
4. **The page of a project is where it is run.** It names one next step at a time until agents take its tasks, then steps aside. Beside it stand the repositories, Lists and Team, each with its state. Repositories and Lists are added and taken off there and nowhere else.
5. **Connections is a list of accounts.** It says what is connected, what each account reaches and what to repair. It chooses no repository and no List.
6. **Work from a project's List shows on the project**, next to the work started there. Unfold asks Ploeg which List a Work Item came from and keeps the answer.
7. **Projects and Start work are no longer Labs features.** The flags `work.projects` and `work.start` go, and `repositories.stored` is on unless an installation turns it off. No stable release had the two flags, so nothing needs a warning first ([ADR-0067](adr-0067-unfold-warns-in-a-stable-release-before-something-people-build-on-disappears.md)).

Only an administrator connects an account, adds a repository or List, or lets an agent write the guide of a repository. An operator makes a project from the repositories that are there.

### What Ploeg would have to change

Two things a person will ask for stay out, because Ploeg would have to serve them and its scope is frozen:

* **Making a Team on a screen.** Ploeg can store a Team at runtime (Ploeg ADR-0198), but it starts workers for one only with the `keda` executor and `isolation: proxy`, and its chart refuses that together with the credential gateway. An installation made from the settings file uses neither. Until Ploeg starts workers for a stored Team on every executor, the person who installs Unfold sets the Teams.
* **A project's brief on tasks from a List.** Ploeg takes the task in by itself and has no field for text the project adds. The page says so and points to the repository's `AGENTS.md`.

### Consequences

* Good, because from an empty installation to a List that starts agents is ten clicks along one line, with one next step on every screen.
* Good, because a project now holds what ADR-0048 says it holds, and taking a List or a Team off it reaches Ploeg.
* Good, because there is one place to add a repository or List, so the pages for a forge and a tracker lose their pickers.
* Bad, because someone who only wants to look at a repository still has to name a project.
* Bad, because Unfold asks Ploeg about each Work Item from a List once, until Ploeg's list of Work Items names the List.
* Neutral, because Lists bound before this belong to no project. Adding such a List to a project takes it over without binding it again.

### Confirmation

* `apps/unfold/test/project-setup.test.ts` covers the one request, a refused repository or List, a waiting List, a new Team that reaches the bound Lists, and what an operator may not do.
* `apps/unfold/test/list-work.test.ts` covers which work a List brings to its project.
* The browser flow `new-project` (`apps/unfold/scripts/browser/new-project.mjs`) walks from nothing connected to a List that agents take tasks from, at 1440 and 390 pixels, and fails when two questions are open at once.
* Not proven yet: a walk against a live forge and tracker. Tasks 8.4 and 8.5 of the `self-serve-onboarding` change time it.

## Pros and Cons of the Options

### Keep connecting and projects apart, and explain the order better

* Good, because nothing has to be built.
* Bad, because the guides already explain the order, and a person still ends with a project that does nothing.

### A set-up wizard for the first time

* Good, because the first ten minutes get easier.
* Bad, because the second project goes the old way, by which time the person has learned the wrong one.
* Bad, because the same steps exist twice and drift apart.

### One settings file for everything

* Good, because it can be reviewed and repeated. It stays, for what belongs to the installation.
* Bad, because adding a repository then needs someone with access to the cluster.

## Re-evaluation triggers

* Ploeg's scope freeze ends, or a stored Team gets workers on every executor.
* Ploeg's list of Work Items names the List a Work Item came from.
* The timed trial shows people stop on one of the three questions.
* A Client gets sight of its own projects, so that more than one Tenant makes them.

## More Information

* Fills in where the declaration of ADR-0048, layer 3, is made. Its layers and its rule that a Work Item has one origin stand.
* Moves the checklist of ADR-0059 from the front of **Connections** to **All checks**; the page of the project now says what comes next.
* 2026-12-25 — [ADR-0071](adr-0071-whoever-maintains-a-repository-connects-it-to-a-project.md) (proposed) lets a Maintainer of a GitLab repository do what the last paragraph of the decision keeps with an administrator, except connecting an account.
* [How the screens work](../../apps/unfold/docs/browser-ui.md#projects) and [the API](../../apps/unfold/docs/contracts/api.md#client-projects).
