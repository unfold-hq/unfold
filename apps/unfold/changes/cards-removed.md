---
type: removed
---
The collectible cards are gone: skins, themes and the designer, grades and cracks, the binder, packs and season pages, and the card comment on a pull request.

What you use to follow work stays: a Work Item still shows its cost, run time, pull requests, reviews, deploys and how long it took, under All figures. "Trace this bug" left as well; file a bug as a task and link the change that caused it. The browser part of Unfold is 45% smaller.

Unfold refuses to start while your configuration still has `cardThemes`, `ploeg.forgeLogins`, `cards.backfillPeriods`, `cards.teams`, `cards.publishPullRequestComment`, a repository's `style` or `rarity.sizeExclude`, or a Team's `referees`, `hotfixLabels` or `pullRequestComment` under `cards.rules`. The message names each one; take them out. The other settings under `cards.rules` keep working. Nothing is deleted from your database, and an export still holds what it had.
