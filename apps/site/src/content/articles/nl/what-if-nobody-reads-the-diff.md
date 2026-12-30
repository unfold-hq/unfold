---
title: Wat als niemand de diff nog leest?
description: Agents schrijven meer code dan mensen kunnen lezen. Vier dingen die volgens ons gaan veranderen, en waaraan we merken dat we ernaast zitten.
published: 2026-12-30
moment: review
---

In december voegden we in onze twee projecten ruim 600 pull requests samen, en bijna allemaal waren ze door agents geschreven. Zoveel code leest niemand regel voor regel. Wat wordt een review dan?

Dit is wat we verwachten. Het is een mening, en we zeggen erbij waar we iets hebben gemeten.

## Je bekijkt de wijziging voordat je haar leest

Vraagt een ticket om een knop, dan wil je die knop zien werken. Unfold kan nu al een film van een wijziging tonen, met een sprong naar elk punt dat het ticket vraagt en het scherm ervoor en erna. De CI van de repository maakt die film, dus je ziet wat een browser zag en niet wat de agent erover zegt.

Een film laat niet zien dat er gegevens verdwijnen of dat een pagina voor iedereen openstaat. Daar heb je de code nog voor nodig, maar minder regels. Wij zouden lezen wat geld, toegang en de database raakt, en elke test die is gewijzigd.

## Meerdere agents bouwen hetzelfde ticket

Kost een extra poging een paar uur op een computer die toch al aanstaat, dan kun je drie agents hetzelfde laten bouwen en er een kiezen. Ploeg kan dat met maximaal zes.

We verwachten dat kiezen makkelijker is dan controleren. Verschillen twee oplossingen van elkaar, dan wijzen ze op een vraag waar het ticket geen antwoord op gaf. Getest hebben we dat nog niet.

## Agents zien elkaars onaffe werk

Nu werkt elke agent op zijn eigen branch, en pas aan het eind merk je dat er twee botsen. In een kleine test paste een agent zich aan zodra hij [de patch van de andere zag](/nl/articles/two-agents-change-the-same-file), terwijl een waarschuwing niets deed.

Geldt dat ook in grote projecten, dan kunnen twee agents het over een bestand eens worden voordat een van beide klaar is. Er zit ook een nadeel aan: een fout van de ene agent komt sneller bij de andere terecht.

## Het ticket krijgt de review

Een van onze agents moest een regel met de btw op een factuur zetten. Hij verhoogde in plaats daarvan het totaal met 9%. Op een film van die wijziging zie je een nette factuur, en alleen wie weet wat er gevraagd was, ziet dat het bedrag niet klopt.

Daarom denken we dat het werk naar voren schuift. Je bent minder tijd kwijt aan hoe de code eruitziet, en meer aan opschrijven wanneer iets klaar is en wat hetzelfde moet blijven.

## Een mens zegt nog steeds ja

Iemand besluit dat een wijziging erin gaat, en staat er daarna voor in. We zien dat niet snel naar een model verhuizen. Toen de agent die factuur repareerde, [keurden de tests, de agent en een tweede agent allemaal een fout goed](/nl/articles/review-an-ai-agents-pull-request).

## Waaraan we merken dat we ernaast zitten

- Mensen keuren elke film goed en kijken nergens anders naar. Dan is de film een stempel.
- Wijzigingen die minder zijn gelezen, vragen in de weken erna meer reparaties. Dan moeten we weer meer lezen.
- Drie agents maken dezelfde fout in hetzelfde ticket. Dan valt er niets te kiezen, en met drie keer hetzelfde model kan dat goed gebeuren.

Zodra we meer weten, schrijven we het hier op.
