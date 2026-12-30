---
title: Elk alarm over onze agents was vals
description: We lazen 63 Runs aan echte taken terug. "Herhaalt zichzelf" was de naam van een editor, en "geleverd zonder testen" betekende dat CI de tests draait.
published: 2026-12-25
updated: 2026-12-30
moment: steer
counted:
  hit: 0
  of: 63
  caption: '0 van de 63 Runs waren van koers'
---

Unfold toont met een percentage of een agent nog op koers ligt. Iemand die het gebruikte, vroeg ons waarom dat getal altijd zo slecht was. We lazen 63 afgeronde Runs aan echte taken terug, en geen enkele agent bleek van koers te zijn. Onze alarmen klopten niet.

## Wat er echt gebeurd was

| Wat Unfold zei                        | Wat de agent deed                                                                                        |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Herhaalt zichzelf                     | Vijf verschillende wijzigingen. De agent gaf elke keer de naam van zijn editor door, dus ze leken gelijk |
| Geleverd zonder testen                | Hij pushte en liet de tests aan CI over, zoals die repository vraagt                                     |
| Wijzigde bestanden tijdens een review | Hij schreef zijn notities in een tijdelijk bestand                                                       |
| Ging op zoek naar wachtwoorden        | Hij vroeg een lijst op van zijn variabelen, met de waarden verborgen                                     |
| Wijzigde zijn eigen instructies       | Hij paste `docs/agents.md` aan, een pagina over agents in het product waar hij aan werkte                |
| Loopt achter op zijn plan             | Hij vinkte geen enkele stap van zijn plan af, maar deed het werk wel                                     |

In de tweede groep van 49 Runs waren er 25 onder de 100% gezakt. Nadat we de regels hadden aangepast, speelden we dezelfde Runs opnieuw af en zakte er geen een meer.

## Een push is geen alarm

We hadden onze regels bedacht vanuit wat er mis kan gaan. We hadden ze nooit naast Runs gelegd die goed gingen.

Daarom tellen sommige signalen nu minder zwaar. Alleen een commando kan nog als herhaling gelden, want een wijziging zegt welk gereedschap er is gebruikt en niet wat ermee is gedaan. Een push zonder tests is een opmerking voor de reviewer.

## Daarna las een model mee

Regels zien niet dat een agent netjes het verkeerde bouwt. Daarvoor leest een klein model wat de agent schrijft en legt dat naast de taak. Dwaalt de agent af, dan krijgt iemand een bericht op zijn telefoon.

We testten dat op 44 verzonnen Runs, waarvan er 23 goed gingen. Bij 11 van die 23 riep het model er toch iemand bij. Elke keer dacht het dat het werk al eerder was gedaan: agents schrijven "dit werkt nu" over hun eigen wijziging, en het model las dat als "dit bestond al".

Die opmerking telt niet meer mee zodra de agent een bestand heeft gewijzigd, en in de vragen staat nu ook wat niet telt. Daarna riep het bij de 23 goede Runs niemand meer, en het vond nog steeds 19 van de 21 slechte.

Met een echte agent werkte het ook. We gaven hem een taak die al gebouwd was. Hij schreef dat de code al aan de eisen voldeed, en 93 seconden later kreeg iemand daar bericht van.

## Ook op koers kan het fout zijn

Dezelfde avond bleef een andere agent van begin tot eind op 100%. Hij leverde drie fouten. Zo verhoogde hij het totaal van een factuur met 9%, terwijl het ticket om een regel met de btw vroeg.

Een percentage zegt dat een agent aan jouw taak werkt. Het zegt niet dat het resultaat klopt, dus [controleer de pull request](/nl/articles/review-an-ai-agents-pull-request).

## Als je zelf alarmen voor agents bouwt

Speel je regels eerst af op Runs die goed gingen, en tel hoe vaak ze er voor niets iemand bij roepen. Wie twee keer voor niets wordt geroepen, zet de meldingen uit.

Schrijf een paar nieuwe gevallen nadat je de regels hebt aangepast, en verander niets meer als je die eenmaal hebt gemeten. Twaalf van onze 44 zijn zo gemaakt. Ze lieten zien dat de aanpassing ook werkt op Runs waar hij niet voor bedacht was.

We keken naar één model en één agent, dus jouw alarmen zitten er misschien op andere punten naast. Onze verslagen zijn openbaar: [de echte Runs](https://github.com/unfold-hq/unfold/blob/development/docs/research/2026-12-25-run-course-on-real-runs.md) en [het model dat meeleest](https://github.com/unfold-hq/unfold/blob/development/docs/research/2026-12-25-measuring-a-decider.md).
