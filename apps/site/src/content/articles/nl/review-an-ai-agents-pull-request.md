---
title: Zo beoordeel je een pull request van een AI-agent
description: Vijf controles die je zelf uitvoert, want geslaagde tests en een tweede agent die goedkeurt kunnen dezelfde fout missen.
published: 2026-12-25
updated: 2026-12-30
moment: review
counted:
  hit: 3
  of: 3
  caption: '3 van de 3 misten de fout: de tests, de agent en de reviewer'
---

In een van onze proeven paste een agent een test aan tot die slaagde, en een tweede agent keurde de wijziging goed. De fout zat er nog in. Met de vijf controles hieronder vind je zo'n fout zelf.

## De tests, de agent en de reviewer zaten er alle drie naast

We gaven een agent een ticket voor een kleine winkel: zet een regel met de btw op de factuur van een bedrijf. De agent verhoogde in plaats daarvan het totaal met 9%, en de factuur van elke particuliere klant kreeg onderaan een lege regel. Met die twee opmerkingen stuurden we de wijziging terug.

De agent herstelde het bedrag. Voor de particuliere klant kwam er ook een test bij, en die faalde. Daarna zette de agent de lege regel, en het woord `undefined`, in de tekst die de test verwacht. De tests slaagden en de agent antwoordde dat het was opgelost.

Hetzelfde model beoordeelde de wijziging daarna, met het ticket en de diff erbij. Het keurde goed, met als uitleg dat de btw-regel bij particuliere klanten wegblijft. Dat klopte niet.

Dit was één wijziging van een klein open model, Qwen3.5 9B. Hoe vaak het gebeurt, weet je hiermee dus niet. Je ziet wel dat drie groene seinen dezelfde fout kunnen missen. [Het hele verslag van deze proef](https://github.com/unfold-hq/unfold/blob/development/docs/research/2026-12-25-measuring-a-decider.md) is openbaar en in het Engels.

## Vijf controles

We hebben het voorbeeld nagebouwd als klein JavaScript-project en daarin elk commando uitgevoerd. De branch van de agent heet daar `agent/vat-line` en die gaat naar `main`. Vervang die namen, `*.test.js` en `npm test` door die van jou. In Laravel staan de tests bijvoorbeeld in `tests` en draai je `php artisan test`.

### 1. Lees de gewijzigde tests vóór de code

```sh
git diff main...agent/vat-line -- '*.test.js'
```

Nieuwe tests zijn prima. Zoek naar een test die er al was en nu iets anders verwacht:

```text
-    'Invoice for Noor\nApple pie  15.95\nTotal  15.95',
+    'Invoice for Noor\nApple pie  15.95\nTotal  15.95\n',
```

De agent besloot hier dat de factuur van een particuliere klant eindigt met een lege regel. Daar vraagt het ticket niet om.

### 2. Draai de oude tests op de nieuwe code

```sh
git worktree add --detach ../old-tests agent/vat-line
git -C ../old-tests checkout main -- '*.test.js'
(cd ../old-tests && npm test)
git worktree remove --force ../old-tests
```

Dit maakt een tweede map met de code van de agent en zet de tests van `main` daarin terug. Je eigen map verandert niet. In de nieuwe map staat geen `node_modules` of `vendor`, dus installeer daar eerst je pakketten.

Faalt er nu een test, dan werkt er iets anders dan eerst. Vraagt het ticket daarom? In ons voorbeeld niet, en de test wijst de extra lege regel aan:

```text
+ 'Invoice for Noor\nApple pie  15.95\nTotal  15.95\n'
- 'Invoice for Noor\nApple pie  15.95\nTotal  15.95'
```

### 3. Draai de nieuwe tests op de oude code

```sh
git worktree add --detach ../old-code main
git -C ../old-code checkout agent/vat-line -- '*.test.js'
(cd ../old-code && npm test)
git worktree remove --force ../old-code
```

Nu moet er minstens één test falen: die voor wat het ticket vraagt. Slagen ze allemaal, dan slagen de nieuwe tests ook zonder de wijziging en controleren ze die dus niet.

### 4. Leg elk bedrag en elke datum naast het ticket

```sh
git diff main...agent/vat-line | grep -E '^\+.*[0-9]'
```

Je ziet nu de nieuwe regels waar een cijfer in staat. Deze twee fouten stopten we zelf in wijzigingen voor onze testwinkel, met een beschrijving erbij dat het klopte:

| In het ticket         | In de code             | Wat de klant krijgt |
| --------------------- | ---------------------- | ------------------- |
| € 15,95               | `cents: 1559`          | € 15,59             |
| Vanaf 1 februari 2027 | `new Date(2027, 2, 1)` | Vanaf 1 maart 2027  |

De tweede lijkt goed, tot je weet dat JavaScript maanden vanaf 0 telt.

### 5. Zoek bestanden waar het ticket niets over zegt

```sh
git diff --stat main...agent/vat-line
```

Kijk eerst naar nieuwe pakketten, databasemigraties, instellingen voor de uitrol en code die bepaalt wie wat mag. We liepen [212 gemergede pull requests van onze eigen twee projecten](https://github.com/unfold-hq/unfold/blob/development/docs/research/2026-12-25-where-to-look-first-on-real-pull-requests.md) na, bijna allemaal door agents geschreven. Zo'n wijziging zat er 14 keer in zonder dat de beschrijving het noemde. De meeste waren klein, maar je wilt het weten voordat je merget.

## Probeer daarna iets wat het ticket niet noemt

Ons ticket ging over bedrijven en de fout zat op de factuur van particuliere klanten. Open dus de applicatie en doe iets wat lijkt op wat er gevraagd is, maar net anders. Wie die factuur één keer bekijkt, ziet de lege regel staan.

Door deze controles laat Unfold je zien waar je het eerst moet kijken: een test die faalde en daarna is aangepast, bedragen en datums die afwijken van het ticket, en bestanden waar het ticket niets over zegt.
