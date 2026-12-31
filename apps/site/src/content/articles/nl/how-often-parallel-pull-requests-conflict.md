---
title: Hoe vaak botsen gelijktijdige pull requests? We telden het bij 618 van ons
description: Eén op de zeven had een mergeconflict. Tot en met drie gewijzigde bestanden geen enkele, en bijna een derde ging alleen over documentatie.
published: 2026-12-30
moment: what-needs-you
counted:
  hit: 85
  of: 618
  caption: '85 van de 618 pull requests hadden een mergeconflict'
---

Laat je meerdere AI-agents tegelijk werken, dan wijzigen ze dezelfde bestanden. We telden hoe vaak dat in december misging in onze twee openbare projecten. Van 618 gemergede pull requests, bijna allemaal door agents geschreven, hadden er 85 een mergeconflict. Dat is 14%.

Een gedeeld bestand komt veel vaker voor dan een conflict: 384 van de 618 wijzigden een bestand dat een andere pull request, die tegelijk openstond, ook wijzigde. Meestal voegt Git die twee zelf samen.

## Grote pull requests botsen veel vaker

| Gewijzigde bestanden | Pull requests | Met conflict | Aandeel |
| -------------------- | ------------- | ------------ | ------- |
| Tot en met 3         | 64            | 0            | 0%      |
| 4 tot en met 10      | 214           | 10           | 5%      |
| 11 tot en met 25     | 235           | 35           | 15%     |
| 26 of meer           | 105           | 40           | 38%     |

Aan een grote wijziging werk je meestal ook langer, dus het aantal bestanden is niet de enige oorzaak. Voor je planning maakt dat niet uit: splits een ticket dat 30 bestanden raakt.

## Bijna een derde ging alleen over documentatie

Bij 27 van de 85 pull requests zat het conflict alleen in Markdown-bestanden. Dat zijn vooral pagina's waar iedereen een regel aan toevoegt, zoals een lijst met functies of een index van besluiten. Eén pagina die onze hele interface beschrijft, spande de kroon met 20 conflicten.

Wat helpt is één bestand per onderwerp, met een index die een script maakt. Bij een gewone lijst kun je Git ook de regels van beide kanten laten houden, in `.gitattributes`:

```text
docs/features.md merge=union
```

We voegden onze 85 conflicten opnieuw samen met deze regel voor alle Markdown-bestanden, en er bleven er 58 over. Gebruik het alleen voor lijsten. Git waarschuwt je dan niet meer, dus als twee mensen dezelfde zin herschrijven, staan beide versies onder elkaar. We probeerden dit met Git zelf, niet met de mergeknop van GitHub of GitLab.

## Kijk vóór de review of twee branches botsen

```sh
git fetch origin
git merge-tree --write-tree --name-only origin/feature-a origin/feature-b
```

Git voegt de twee branches in het geheugen samen en laat je bestanden met rust. Botsen ze, dan noemt het de bestanden en eindigt het met exitcode 1. Je hebt Git 2.38 of nieuwer nodig. Weet je dit vóór de review, dan kies jij welke er eerst in gaat, en wordt het conflict in de andere opgelost terwijl het werk nog vers is.

## Tel het in je eigen project

Dit geeft de mergecommits sinds 1 december waarbij iemand een conflict moest oplossen:

```sh
git rev-list --merges --parents --since=2026-12-01 HEAD |
  while read -r merge ours theirs; do
    git merge-tree --write-tree "$ours" "$theirs" > /dev/null || echo "$merge"
  done
```

Het doet elke merge opnieuw en toont de merges die Git niet alleen kan. Wij telden op dezelfde manier, per pull request, alles wat van 1 december 2026 tot de ochtend van 30 december is gemerged in [Unfold](https://github.com/unfold-hq/unfold) en [Ploeg](https://github.com/ploeg-hq/ploeg). Updates van dependencies en andere pull requests van bots tellen niet mee.

Het echte aantal ligt hoger. Los je een conflict op tijdens een rebase, dan blijft er geen mergecommit over om te tellen. En twee wijzigingen die in Git niet botsen, kunnen elkaar nog steeds stukmaken. Draai je tests dus op het samengevoegde resultaat.
