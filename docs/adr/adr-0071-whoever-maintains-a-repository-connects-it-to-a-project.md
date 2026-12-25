---
status: accepted
date: 2026-12-25
decision-makers: Ryan Grippeling
---

# Whoever maintains a repository connects it to a project

## Context and Problem Statement

[ADR-0059](adr-0059-an-organisation-connects-its-forge-and-tracker-from-unfold-and-ploeg-learns-its-repositories-and-boards-at-runtime.md), decision 7, and [ADR-0069](adr-0069-a-project-is-the-one-thing-a-person-makes-to-set-unfold-up.md) let only an administrator add a repository or a List. That was caution, not a requirement: no record says what it protects. In practice the person who runs the installation adds a repository for a colleague who has had every right on that repository for years, and the colleague waits.

The owner asked on 2026-12-25 why connecting needs somebody else at all, and chose: whoever is Maintainer of a repository may connect it to a project themselves; an administrator connects the GitLab group and ClickUp once and sets the spending limit; Unfold checks the role in GitLab.

How does Unfold know who maintains a repository, and what may that person then do without an administrator?

## Decision Drivers

* The person who answers for a repository decides whether agents work in it. In GitLab that is a Maintainer: they already protect its branches, manage its tokens and decide what is merged.
* Unfold gives nobody more than they have. The forge says what a person may do, at the moment they do it.
* Money stays bounded by whoever pays: accounts, Teams and spend caps stay with an administrator.
* One question at a time, for the person who reads the screen. Somebody who only gives tasks never sees a question about accounts.
* Ploeg's scope freeze holds: the design needs no new Ploeg route.

## Considered Options

* A. The person links their own GitLab account, and Unfold asks GitLab with it
* B. Ploeg reads the members of a repository with the group's connection
* C. An administrator writes down in Unfold who maintains what
* D. Everybody who may start work may connect any repository the group reaches

## Decision Outcome

Chosen option: "**A. The person links their own GitLab account, and Unfold asks GitLab with it**", because GitLab itself then proves both who the person is there and what they may do, and everything it needs exists.

1. **Who.** A Maintainer is somebody GitLab gives Maintainer or Owner on the repository (access level 40 or higher, active), directly, through a group or through a shared group. Unfold still refuses a viewer, whatever GitLab says.
2. **What they may do without an administrator.** Add that repository to a project; let an agent write its `AGENTS.md`, for which their own confirmation of the spend cap counts; add a List to a project and take it off; change the Team or the repositories of a project that has Lists. For a project with several repositories they maintain every one of them. The Team is one of theirs (403 `team_forbidden`).
3. **What stays with an administrator.** Connecting, repairing and removing the GitLab and ClickUp accounts; Teams and spend caps; everything about a repository on a forge that cannot say who maintains it.
4. **Unfold asks at every step.** It asks GitLab about that repository when the person acts, and keeps the answer for at most fifteen seconds, so a role somebody loses in GitLab is lost in Unfold too. When GitLab does not answer, the step is refused and nothing changes.
5. **The link proves a role and does nothing else.** Unfold keeps it sealed for that person. Ploeg does the work with the group's connection as before, and an agent never gets the link. A fresh installation asks for `read_api` only.
6. **Ploeg decides whether this is open.** Ploeg's `targetRegistration.requireClaims` names the groups that may register a repository. With only the administrators' group in it, Unfold offers nobody else to connect, and asks nobody to link. The [settings file](../how-to/install-from-one-settings-file.md) of a fresh installation with GitLab names the operators' group too.
7. **GitHub stays with an administrator for now.** Unfold has no GitHub account link to ask with. The rule is the same for every forge; GitHub follows once there is one.
8. **Nobody writes down user ids first.** Until now a new colleague had no Team before the installer added their Unfold user id to the configuration, which stopped a Maintainer at the first screen. `ploeg.sharedTeams` names the Teams everyone who can sign in may use, as far as their role goes, and the settings file fills it. `ploeg.userTeams` wins for the people it names, so an installation can still give somebody fewer.

### What changes in existing records

* ADR-0059, decision 7: "adds repositories and Lists" also holds for a Maintainer, within this record. Connecting accounts does not.
* ADR-0069: its last paragraph of the decision, "Only an administrator connects an account, adds a repository or List, or lets an agent write the guide", is replaced by rules 1 to 3.
* [ADR-0060](adr-0060-ploeg-owns-every-tracker-and-forge-connection-and-unfold-holds-none.md), rule 6, took personal forge links out. The GitLab link stays, for this one purpose: to prove a role. It is no work connection: no work arrives through it, is routed through it or is delivered with it. When Ploeg can say which role a proven person has on a repository (option B), Unfold asks Ploeg and the link goes.

### Consequences

* Good, because a developer connects their own repository in one sitting, and nobody waits for an administrator after the first day.
* Good, because the role lives in one place. Who joins or leaves a GitLab group is followed without anybody opening Unfold.
* Bad, because a Maintainer who is no administrator links an account first, and again when a personal token expires.
* Bad, because Unfold keeps a sealed read token per person who connects repositories, which ADR-0060 wanted gone. It can read what that person can read in GitLab.
* Bad, because Ploeg now trusts Unfold for the role: Ploeg sees a member of the operators' group register a repository, and does not know what GitLab said. An installation that does not want that leaves `requireClaims` with administrators.
* Neutral, because a Maintainer who picks a List reads the names of the Lists the ClickUp member of Unfold was invited to. They do not read tasks there.

### Confirmation

* `apps/unfold/test/maintainer-connects.test.ts` walks the steps as a Maintainer, a Developer, somebody without a link, a viewer and somebody whose role was taken away, on an installation that opened this and on one that did not.
* `apps/unfold/test/links.test.ts` covers what Unfold asks GitLab: every page of projects, inherited members, a blocked member, a refused token and a GitLab that does not answer.
* `apps/unfold/test/installation.test.ts` checks who the settings file lets register repositories, with and without GitLab.
* The browser flow `new-project` walks the page as a Maintainer at 1440 and 390 pixels.

## Pros and Cons of the Options

### B. Ploeg reads the members of a repository with the group's connection

* Good, because Unfold would hold no token of a person, as ADR-0060 wants.
* Bad, because Ploeg needs a new route, and its scope is frozen.
* Bad, because GitLab does not tell a group's service account which member is the person who signed in to Unfold. Matching a name or an e-mail address guesses who somebody is.

### C. An administrator writes down in Unfold who maintains what

* Good, because it works for every forge.
* Bad, because the administrator is asked again for every person and repository, and the list is wrong the day after somebody leaves.

### D. Everybody who may start work may connect any repository the group reaches

* Good, because nobody links an account.
* Bad, because somebody could send agents, and money, into a repository they may not even read.

## Re-evaluation triggers

* Ploeg can answer which role a proven person has on a repository.
* Unfold gets a GitHub account link, or the owner wants GitHub open before that.
* A customer wants a List opened only by people who can read it in ClickUp.

## More Information

* Decided by the owner on 2026-12-25, on the question whether a Maintainer may connect a repository to a project.
* [Connect GitLab](../onboarding/gitlab.md) shows the steps for an administrator and for a Maintainer.
