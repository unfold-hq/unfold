---
type: how-to
audience: [operator, contributor]
owner: unfold
last_verified: 2026-12-24
verified_by: "Written on 2026-12-24 against scripts/stable_release.py, on_stable_promotion.yml, on_release_published.yml, the release issue form and their tests, before anyone promoted a candidate. GitHub's rule on tags and workflow files was read in its changelog of 2023-11-02, not tried."
---

# Promote a candidate to a stable release

**Goal:** turn one published candidate, such as `unfold-v0.4.0-rc.213`, into the stable release `unfold-v0.4.0`. You need write access to [unfold-hq/unfold](https://github.com/unfold-hq/unfold) and an installation you can pin to one version. The rules and the reasons for them are in [ADR-0066](../adr/adr-0066-a-stable-unfold-release-is-a-candidate-that-ran-for-days-promoted-by-a-workflow.md).

Only a candidate cut after the promotion workflow reached `development` can be promoted, because the publication runs from the candidate's own commit. `unfold-v0.4.0-rc.213` and older ones cannot.

## 1. Choose a candidate and open its release issue

1. Pick a candidate that is [published](https://github.com/unfold-hq/unfold/releases), not a draft. For a patch, pick a candidate of `0.Y.Z` with `Z` above 0.
2. Open [a release issue](https://github.com/unfold-hq/unfold/issues/new?template=stable-release.yml) with the candidate's tag as its **Candidate**. The issue is public: name no customer, host or person who uses Unfold.

## 2. Let it soak

Pin an installation to the candidate and use it for real work. A new minor soaks three days, a patch one, counted from the moment the candidate was published. If you have to repair something, fix it on `development`, take a newer candidate and start again: change **Candidate** in the issue and untick the gates.

Tick a gate in the issue when it holds:

| Gate | What to check |
| --- | --- |
| No open problem blocks this release | Read the open issues and security advisories. A known problem you accept goes into the notes. |
| It did real work for the whole soak | Work Items went from request to reviewed pull request on the pinned installation, without a manual repair. |
| The upgrade works, and going back works | Upgrade an installation from the previous stable release, check it, and return to that release. For the first stable release, use the candidate the installation ran before. |
| A new installation works | Follow the documentation on an empty environment, with this candidate. |
| The notes are complete | Somebody who runs Unfold can decide from them whether and how to upgrade. They open with every break since the previous stable release, which `uv run --frozen python scripts/compatibility.py unfold-v0.<previous>` lists, and name what is newly [deprecated](compatibility.md). |

An urgent fix may skip the soak. Write why under **Reason to skip the soak**. The other gates still apply.

## 3. Promote

```sh
gh workflow run on_stable_promotion.yml --repo unfold-hq/unfold --ref development \
  -f candidate=unfold-v0.4.0-rc.<N> -f issue=<number>
```

The `check` job lists everything that is missing and stops there. The `cve-budget` jobs scan the candidate's images against today's advisories, with [the gate](ci.md#publication) the publication uses. The `promote` job runs in the GitHub environment `stable`: when that environment has a required reviewer, another maintainer approves the run before it continues. It then checks again, creates the tag `unfold-v0.4.0` on the candidate's commit, drafts the release with the notes from the issue and starts [the publication](ci.md#publication).

The publication copies the candidate's images, packages the chart and the extension at the stable version, signs everything at the stable tag and takes the release out of draft as the latest one. Watch it with `gh run list --repo unfold-hq/unfold --workflow on_release_published.yml`.

## 4. Check the result

1. The [latest release](https://github.com/unfold-hq/unfold/releases/latest) is the new version, and its `release-artifacts-unfold.json` names the candidate.
2. The stable image is the candidate's image: `docker buildx imagetools inspect ghcr.io/unfold-hq/unfold:0.4.0` and the same command with the candidate's version print one digest.
3. Unfold shows the candidate's version, such as `0.4.0-rc.<N>`. That is right: the image was not rebuilt.

## 5. Move the plugin

The [plugin marketplace](../../.claude-plugin/marketplace.json) in this repository should install the plugins of the newest stable release. From a branch of `development`:

```sh
git fetch origin --tags
python3 scripts/stable_release.py pin-plugin 0.4.0
```

Commit the file and open a pull request. A client that already has the plugin sees the change only when the version in the plugin's `plugin.json` changed too.

Close the release issue when the pull request has merged.

## When something refuses

| What you see | What to do |
| --- | --- |
| `cannot become unfold-v0.4.0 yet`, with a list | Fix each line of the list, then start the workflow again. |
| `cve-budget` fails | An advisory came out after the candidate was built. Fix it or add a reviewed OpenVEX statement on `development`, and take the candidate that carries it. When that candidate differs only in the fix, say so under **Reason to skip the soak**. |
| The `promote` job failed after it created the tag | Start the workflow again with the same candidate. It keeps the tag and the draft that exist. |
| GitHub refuses the tag with `Resource not accessible by integration` | Create the tag yourself, then start the workflow again: `git tag unfold-v0.4.0 unfold-v0.4.0-rc.<N>^{commit}` and `git push origin unfold-v0.4.0`. GitHub's rule is that a workflow may tag a commit that already has a tag, even when that commit changed a workflow file; no promotion has shown it yet. |
| `the commit of unfold-v0.4.0` differs | That version already exists, from another candidate. A stable tag never moves. Promote a candidate of the next patch or minor. |
| The publication failed | Repair the cause and run it again at the stable tag: `gh workflow run on_release_published.yml --repo unfold-hq/unfold --ref unfold-v0.4.0 -f tag=unfold-v0.4.0`. It skips what is already published. |
| The Visual Studio Marketplace refuses the version | Set the extension's reason in `PAUSED` in [`scripts/extension_version.py`](../../scripts/extension_version.py) in a new candidate and promote that one. The rest of the release does not depend on the Marketplace. |

## After the release

- The next `fix` on `development` starts the candidates of `0.4.1`, the next `feat` those of `0.5.0`. Older `0.4.0` candidates cannot be promoted any more.
- The newest stable minor gets bug and security fixes. The one before it gets security fixes until the newer one is four weeks old ([SECURITY.md](../../SECURITY.md)).
- A security fix for the previous minor needs a maintenance branch `0.Y.x`, which has no workflow yet. Build that before the second stable minor.
- Every four weeks, look whether a candidate is ready to become the next stable release.
