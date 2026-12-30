---
title: We gaven drie AI-agents een baan als gebruiker. Ze vonden 368 problemen
description: Vlak ervoor draaiden 3.291 tests zonder fout. Bij de helft van de vijftig ergste problemen zei ons product niets, of zei het dat alles goed was.
published: 2026-12-30
moment: what-needs-you
counted:
  hit: 25
  of: 50
  caption: '25 van de 50 ergste problemen kwamen zonder waarschuwing'
---

Op 24 december gaven we drie AI-agents een baan. Ze werden gebruiker van ons eigen product, Unfold. Daarin geef je een ticket aan een programmerende agent en krijg je een pull request terug. Eén was product owner van de webwinkel van een bakker, één was developer en één was de beheerder die alles draaiend houdt.

Die nacht typte de product owner een schuine streep te veel achter het adres, en de hele applicatie viel stil. In een echte installatie was dat voor iedereen geweest. Je hoefde er niet eens voor ingelogd te zijn.

Een paar minuten voordat de drie begonnen, had onze testsuite 3.291 tests gedraaid zonder fout. Negentien uur later hadden ze 368 problemen opgeschreven. Bij vijftig daarvan schreven ze "blokkeert het werk".

Een crash merk je. Bij de helft van die vijftig liet ons product niet zien dat er iets mis was.

## Ze hadden werk te doen

De product owner schreef tickets, beantwoordde vragen en veranderde halverwege van gedachten. De developer keek het resultaat na op een echte GitLab en pushte tussendoor zelf commits. De beheerder installeerde alles op Kubernetes en haalde daarna dingen weg: de database, GitLab, het model. Alle drie waren het Claude-agents, met elk een eigen kopie van het product.

Ze werkten in rondes, en elke ronde was een situatie. Iemand wijst 150 taken in één keer toe, een collega gaat weg, of de maand is om en de rekening moet kloppen.

Elk probleem schreven ze op dezelfde manier op: wat ik deed, wat ik verwachtte, wat er gebeurde en hoe je het naspeelt. Onze tests kijken na wat wij hebben bedacht. Wie een ticket af moet krijgen, merkt het ook als er niets gebeurt.

## Van de helft van de ergste problemen hoorde je niets

Later lazen we de vijftig ergste terug met één vraag: wat zei ons product op dat moment? Bij 25 zei het niets, of zei het dat alles goed was.

| Wat de gebruiker deed                    | Wat ons product zei                           | Wat er aan de hand was                   |
| ---------------------------------------- | --------------------------------------------- | ---------------------------------------- |
| Zocht de back-up                         | "Everything this workbench needs is in place" | Er was geen back-up                      |
| Wees een ticket toe tijdens een herstart | Niets                                         | Het kwam nooit aan                       |
| Stuurde werk een tweede keer terug       | Niets                                         | Alleen de eerste keer telde              |
| Gaf een team een ander model             | "Nothing is needed now"                       | De wachtende taken zouden nooit beginnen |
| Trok onze sleutel voor GitLab in         | "Works"                                       | GitLab weigerde elk verzoek              |

Valt de applicatie uit, dan hoor je dat snel genoeg. Die wachtende taken waren blijven liggen tot iemand zich afvroeg waar ze bleven.

Daarom zette de beheerder de database uit terwijl er nergens een scherm openstond, om te zien wie een bericht kreeg. Dat was niemand. Nu wel: de volgende keer ging de database om 01:24:35 uit en was er om 01:30:12 een mail.

## Waarom 3.291 tests dit niet zagen

Niemand had de tweede keer getest. Op GitLab kon een reviewer één keer om wijzigingen vragen. Het tweede verzoek deed niets.

Ook 150 tegelijk had niemand getest. Voor de proef hadden we ClickUp nagebouwd, en de beheerder wees daarin 150 taken toe. Zo snel konden we ze niet lezen, dus we antwoordden op elk bericht met een 503. ClickUp stuurt een geweigerd bericht opnieuw, en na vijftien seconden hadden we er 733 geweigerd. De echte ClickUp [zet een webhook uit na 100 mislukte berichten](https://developer.clickup.com/docs/webhookhealth), en dan komt er niets meer binnen.

Sommige tests draaiden tegen een imitatie die te veel goed vond. Een gepauzeerde sessie kon nooit meer verder, want we gaven de nieuwe Pod de `resourceVersion` van een ander object mee. Kubernetes weigert dat. Onze nagebouwde Kubernetes nam het gewoon aan.

En niemand had een back-up gebouwd, dus had ook niemand er een test voor geschreven.

## Wat dit niet zegt

In de meeste rondes speelde een script de programmerende agent die Unfold aan het werk zet. De 368 problemen zeggen dus niets over hoe goed agents programmeren.

De drie bepaalden zelf hoe ernstig een probleem was. Ze repareerden het meeste ook zelf, in 192 gemergede pull requests. Die gingen door dezelfde controles als elke andere wijziging. Niemand heeft alle 368 nog eens los van hen nagelopen, en wat de nacht kostte hebben we niet gemeten.

Toen we stopten, stonden er nog 33 problemen open, en geen daarvan hoorde bij de vijftig ergste. We stopten omdat ons tegoed voor AI bijna op was. De lijst was nog niet klaar.

Een fuzzer, die willekeurige invoer op je server afvuurt, had die schuine streep ook gevonden. Dat er geen back-up was, had hij niet gemerkt.

En geen van de 368 zegt "dit heb ik niet nodig". Dat moet je nog steeds aan mensen vragen.

## Probeer het op je eigen product

Je hebt een kopie nodig zonder echte klanten erin. Schrijf dan een baan op, en geen lijst met dingen om na te kijken. Dit is een voorbeeld en niet de tekst die wij gebruikten:

> Je bent product owner van een webwinkel. Deze week wil je cadeaubonnen gaan verkopen, en dat regel je met ons product. Gebruik de schermen en de handleiding. Gaat er iets anders dan je verwacht, schrijf dan op wat je deed, wat je verwachtte, wat er gebeurde en hoe je het naspeelt. Ga daarna verder met je werk.

Laat daarna dingen misgaan. Laat hem alles twee keer doen, en dan 150 keer tegelijk. Haal een dienst weg en kijk wie een bericht krijgt.

## En probeer de schuine streep op je eigen server

Dit is een complete server in Node, met de regel waar die van ons op stopte:

```js
import http from 'node:http';

http
  .createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    res.end(url.pathname);
  })
  .listen(3000);
```

Start hem en draai `curl http://localhost:3000//`. Na twee schuine strepen verwacht `new URL` een hostnaam, en die is er niet. Je krijgt de fout `Invalid URL`, niets vangt die op en het proces stopt. We probeerden het met Node 22 en Node 26. In de [documentatie van Node 18](https://github.com/nodejs/node/blob/v18.20.8/doc/api/http.md#messageurl) staat zo'n regel nog als voorbeeld, dus misschien staat hij ook in jouw code.

De [documentatie van nu](https://nodejs.org/api/http.html#messageurl) zet de host en het pad eerst in één string. Dan is `//` gewoon een pagina die je niet hebt:

```js
const url = new URL(`http://localhost${req.url}`);
```

Vang ook de fouten rond je handler op, want de volgende komt van een andere regel.

Die van ons was om 05.24 uur die nacht gerepareerd. De andere 49 staan in [onze lijst met de vijftig ergste](https://github.com/unfold-hq/unfold/blob/development/docs/research/2026-12-25-three-simulated-users.md), met wat ons product elke keer zei en de pull request die het repareerde.
