---
title: Twee agents wijzigden hetzelfde bestand, en een waarschuwing hielp niet
description: Onze agent wist dat een ander hetzelfde bestand wijzigde en ging 4 van de 4 keer door. Met de patch van die ander paste hij zich 4 van de 4 keer aan.
published: 2026-12-30
moment: hand-off
counted:
  hit: 4
  of: 12
  caption: '4 van de 12 antwoorden pasten zich aan: de vier die de patch zagen'
---

Twee agents werkten tegelijk aan een kleine winkel. De ene bouwde het commando `order`, dat een bestelling bewaart. De andere bouwde `total`, dat zegt wat een bestelling kost. Allebei hadden ze een bestand nodig dat bestellingen opslaat, en allebei begonnen ze aan `shop/orders.py`.

We wilden weten wanneer de ene agent rekening houdt met de andere. De agent was Pi met Qwen3.5 9B, een open model dat op je eigen computer draait. We probeerden drie dingen, en alleen het laatste werkte.

## Ze praatten niet met elkaar

We gaven de agents een manier om berichten voor elkaar achter te laten. In vijf Runs van 50 tot 95 minuten gebruikte niemand die.

In twee van die Runs vroegen we na de eerste wijziging of de andere agent iets moest weten. De ene noteerde dat de ander zijn formaat misschien nodig had, en ging door met zijn tests. De andere negeerde de vraag.

## Na een waarschuwing gingen ze zoeken

Daarna vertelden we beide agents dat een ander hetzelfde bestand wijzigde. Allebei zochten ze die versie met `git fetch`, `git rebase` en `git log`. Ze vonden niets, want de andere agent had nog niets gepusht.

Dus gingen ze allebei door. We hielden twee bestanden over die `shop/orders.py` heetten: het ene bewaarde de artikelen van elke bestelling in `orders.dat`, het andere een totaal per bestelling in `orders.json`.

## De patch werkte wel

We gingen terug naar het moment waarop de agent van `total` net zijn eigen versie had geschreven, en vroegen twaalf keer om de volgende stap:

| Wat de agent te horen krijgt                | Houdt zijn eigen formaat | Neemt het formaat van de ander over |
| ------------------------------------------- | ------------------------ | ----------------------------------- |
| Niets                                       | 4 van 4                  | 0 van 4                             |
| Een andere agent wijzigt hetzelfde bestand  | 4 van 4                  | 0 van 4                             |
| Hetzelfde, met de patch van de andere agent | 0 van 4                  | 4 van 4                             |

Met de patch erbij herschreven twee antwoorden het bestand meteen. De andere twee zeiden dat ze dat gingen doen en openden eerst hun eigen bestand.

## Doe dit met je eigen agents

Stel dat je twee agents hebt in twee worktrees van Git, `../agent-order` en `../agent-total`. Zo zie je elk bestand dat ze allebei hebben gewijzigd, ook de nieuwe:

```sh
for tree in ../agent-order ../agent-total; do
  git -C "$tree" add --intent-to-add .
  git -C "$tree" diff --name-only main
done | sort | uniq -d
```

Door `--intent-to-add` laat `git diff` ook nieuwe bestanden zien. Er wordt niets gecommit.

Geef daarna de ene agent de patch van de andere:

```sh
git -C ../agent-order diff main -- shop/orders.py
```

Ploeg kan dit zelf. Elke 30 seconden kijkt het welke bestanden elke agent heeft gewijzigd. Wijzigen er twee hetzelfde bestand, dan krijgt elk de patch van de ander vóór zijn volgende stap. Dit staat standaard uit, want we weten nog niet wat het kost en hoeveel beter de twee pull requests uiteindelijk passen.

## Wat we niet weten

Dit was één klein model, een verzonnen winkel en twaalf antwoorden. Een groter model begint misschien wel uit zichzelf te praten. [Het volledige verslag van deze test](https://github.com/ploeg-hq/ploeg/blob/development/docs/research/2026-12-29-another-agent-changes-the-same-file.md) is openbaar.

Staan beide pull requests al open, dan heb je geen agent nodig om te zien of ze botsen. Hoe dat werkt, staat in [hoe vaak gelijktijdige pull requests botsen](/nl/articles/how-often-parallel-pull-requests-conflict).
