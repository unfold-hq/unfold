import type { Dictionary } from './en.ts';

export const nl: Dictionary = {
  meta: {
    homeTitle: 'Unfold: geef het routinewerk weg, houd het denkwerk',
    homeDescription:
      'Unfold geeft bugs, tests en updates aan AI-agents op een model dat jij kiest. Zo houd je de limiet van je eigen abonnement voor architectuur en ontwerp. Open source, op je eigen servers.',
    privacyTitle: 'Privacyverklaring',
    privacyDescription:
      'Wat het aanmeldformulier van Unfold bewaart, waarom, hoe lang en hoe je je afmeldt.',
    thanksTitle: 'Je staat op de lijst',
    thanksDescription: 'Je aanmelding voor nieuws over Unfold is opgeslagen.',
    problemTitle: 'Je aanmelding is niet opgeslagen',
    problemDescription: 'Het aanmeldformulier kon je gegevens niet opslaan.',
    notFoundTitle: 'Pagina niet gevonden',
    notFoundDescription: 'Deze pagina bestaat niet.',
    shareTitle: 'Geef het routinewerk weg',
    shareText: 'Agents doen het, op een model dat jij kiest. Je houdt je limiet voor het denkwerk.',
    ogImageAlt: 'Unfold: geef het routinewerk weg',
    featuresTitle: 'Wat Unfold voor je doet',
    featuresDescription:
      'Twaalf momenten uit een werkdag met AI-agents, en wat Unfold aan elk daarvan doet.',
    tryTitle: 'Zie Unfold werken en probeer het zelf',
    tryDescription:
      'Bekijk hoe een idee een wijziging wordt die jij goedkeurt. Probeer Unfold daarna in je browser of op je eigen computer, met verzonnen werk en zonder kosten.',
    desktopPrivacyTitle: 'Privacy van Unfold Remote',
    desktopPrivacyDescription:
      'Wat de telefoon-app van Unfold Desktop met je gegevens doet. Hij heeft geen account, houdt geen gebruik bij en praat niet met een server van ons.',
    desktopTitle: 'Unfold Desktop, de cockpit van Unfold',
    desktopDescription:
      'Je eigen AI-agents en het werk dat je weggaf, in één venster op je eigen computer.',
    articlesTitle: 'Wat onze agents ons leerden',
    articlesDescription:
      'Het blog van Unfold: wat we telden toen we met AI-agents bouwden, wat er misging en wat er volgens ons aankomt.',
    changesTitle: 'Nieuw in Unfold',
    changesDescription: 'Alles wat er pas bij Unfold is gekomen, uit de releasenotes.',
  },
  nav: {
    features: 'Wat het doet',
    desktop: 'Desktop',
    try: 'Zie het werken',
    changes: 'Nieuw',
    blog: 'Blog',
    docs: 'Documentatie',
    source: 'GitHub',
    cta: 'Geef een taak weg',
    menu: 'Menu',
  },
  a11y: {
    skipLink: 'Direct naar de inhoud',
    mainNav: 'Hoofdnavigatie',
    homeLink: 'Unfold, startpagina',
    themeToggle: 'Donker thema',
    switchLocale: 'Read this page in English',
  },
  home: {
    title: ['Geef het routinewerk weg.', 'Houd het denkwerk.'],
    lede: 'Bugs, tests en updates vreten de limiet van je AI-\u2060abonnement op. Unfold laat agents dat werk doen, op een model dat jij kiest.',
    question: 'Wat had je deze week kunnen weggeven?',
    hint: 'Tik het weg.',
    routine: {
      bugs: 'Bugs oplossen',
      tests: 'Tests schrijven',
      updates: 'Updates doen',
      screens: 'Schermen bouwen',
      docs: 'Docs bijwerken',
    },
    thinking: {
      architecture: 'Architectuur bedenken',
      design: 'Een ontwerp maken',
      puzzle: 'Een lastig probleem kraken',
    },
    line: {
      full: 'Je limiet is op.',
      one: 'Eén weg. Er komt ruimte.',
      some: '{given} weg. Er komt ruimte.',
      all: 'Alles weg. Nu is er ruimte.',
      keep: 'Denkwerk. Dat houd je zelf.',
    },
    story: {
      title: 'Zo komt het terug.',
      task: 'Eén verzonnen taak uit onze demo: toon het bezorgmoment bij de bestelling.',
      steps: [
        'Je geeft de taak weg.',
        'Bouwt het en draait de tests.',
        'Vindt een fout. De tijdzone klopt niet.',
        'Herstelt het.',
        'Keurt het goed.',
        'Je leest wat er is veranderd en merget.',
      ],
      demo: 'Bekijk deze taak in de demo',
      page: 'Lees hoe je taken weggeeft',
    },
    cockpit: {
      title: 'En hier zit jij.',
      lede: 'Unfold Desktop is de cockpit. Aan de ene kant je eigen agents, met het werk dat je zelf houdt. Aan de andere kant het werk dat je weggaf.',
      page: 'Kijk in de cockpit',
    },
    recognise: 'Welke zin ken jij?',
    all: 'Alles wat Unfold voor je doet',
  },
  examples: {
    pick: 'Volg een taak',
    actors: { you: 'Jij', agent: 'Agent', second: 'Tweede agent', unfold: 'Unfold' },
    tasks: {
      window: {
        name: 'Toon het bezorgmoment bij de bestelling',
        result: 'De fout was al hersteld voordat jij hem zag.',
        steps: [
          'Geeft de taak weg. Het budget staat al vast.',
          'Bouwt het en draait de tests.',
          'Vindt een fout: de tijdzone klopt niet.',
          'Herstelt het.',
          'Keurt het goed.',
          'Leest wat er is veranderd en merget.',
        ],
      },
      rounding: {
        name: 'Rond halve centen overal hetzelfde af',
        result: 'Jij kijkt alleen waar het erop aankomt.',
        steps: [
          'Geeft de taak weg. Het budget staat al vast.',
          'Maakt één regel voor het afronden, met een test.',
          'Kijkt het na en laat de beslissing aan jou.',
          'Laat je eerst zien wat riskant is: er is een test weg.',
          'Kijkt daar en beslist.',
        ],
      },
      sources: {
        name: 'Schrijf het stuk over de marktgrootte',
        result: 'Eén vraag, één regel van jou, en het gaat door.',
        steps: [
          'Geeft de taak weg. Het budget staat al vast.',
          'Zet de bronnen op een rij.',
          'Stopt en vraagt: de cijfers gaan tot 2023. Mag dat?',
          'Antwoordt in één regel.',
          'Gaat verder waar het stopte.',
          'Leest het en merget.',
        ],
      },
      cart: {
        name: 'Weiger negatieve aantallen in de winkelwagen',
        result: 'Het stopt vanzelf, in plaats van de hele dag te proberen.',
        steps: [
          'Geeft de taak weg. Het budget staat al vast.',
          'Bouwt het en draait de tests.',
          'Vraagt om aanpassingen.',
          'Past het aan.',
          'Is nog niet tevreden.',
          'Stopt het werk en zegt waar het op vastzit.',
          'Beslist hoe het verder gaat.',
        ],
      },
    },
    example: 'Een verzonnen taak uit onze demo.',
    demo: 'Bekijk hem daar',
  },
  features: {
    title: 'Herken je deze dag?',
    lede: 'Twaalf momenten uit een werkdag met AI-agents. Kies er een en zie wat Unfold eraan doet.',
    limit: 'Je limiet',
    film: 'Liever eerst zien? De film duurt {seconds} seconden.',
    ask: 'Zin in een andere dag?',
    proof: 'Dit is Unfold, met verzonnen werk.',
    openDemo: 'Bekijk het in de demo',
    guide: 'Lees hoe het werkt',
    toKnow: 'Goed om te weten',
    also: 'Ook herkenbaar?',
    pages: {
      'save-your-limit': {
        name: 'Je limiet bewaren voor denkwerk',
        reader: 'Voor wie de hele dag met een AI-abonnement werkt',
        title: 'Het is twee uur. Je limiet is op.',
        description:
          'Geef bugs, tests en updates aan agents op een model dat jij kiest, en houd de limiet van je eigen AI-abonnement voor architectuur en ontwerp.',
        answer:
          'Die ging op aan een bug, een update en een export. Geef dat werk aan agents, op een model dat je daarvoor kiest. Dan blijft jouw limiet over voor het ontwerp.',
        points: [
          {
            title: 'Een ander model voor routinewerk',
            text: 'Je kiest per stap welk model het doet. Een open model kan ook, of een model dat je zelf draait.',
          },
          {
            title: 'Je beste model voor jezelf',
            text: 'Architectuur, ontwerp en lastige problemen blijven in je eigen abonnement.',
          },
          {
            title: 'Je ziet of het goed genoeg is',
            text: 'Unfold telt hoe vaak het werk in één keer goed was. Valt het tegen, dan zet je er een andere agent neer.',
          },
        ],
        limit:
          'De agents draaien niet op je abonnement: je hebt toegang tot een model nodig, of je draait er zelf een. Hoeveel het scheelt, hangt af van je werk.',
        ask: 'Wil je je limiet terug?',
        still: 'Een agent en een model kiezen voor bouwen en nakijken, met voorbeeldcijfers.',
      },
      'hand-off': {
        name: 'Taken weggeven',
        reader: 'Voor wie meer taken heeft dan uren',
        title: 'Die taak staat er al sinds de zomer.',
        description:
          'Geef een taak uit je tracker aan een team van AI-agents en krijg een pull request terug die klaar is om te lezen.',
        answer:
          'Geef hem aan een team van agents. Eén bouwt het en draait de tests. Een tweede kijkt het na en stuurt terug wat niet klopt. Jij krijgt een pull request die klaar is om te lezen.',
        points: [
          {
            title: 'Vanuit de tracker die je hebt',
            text: 'Wijs de taak toe in ClickUp of Vikunja, zoals aan een collega. Of start het werk in Unfold zelf.',
          },
          {
            title: 'Een vage taak krijgt eerst een vraag',
            text: 'Unfold kijkt of de taak duidelijk is voordat er een agent aan begint.',
          },
          {
            title: 'Jij merget. Altijd.',
            text: 'Unfold opent de pull request en merget nooit zelf.',
          },
        ],
        limit: 'Niet elke taak lukt. Dan stopt het werk en lees je waarom.',
        ask: 'Wil je die taak weggeven?',
        still: 'Een taak in Unfold: vier beurten van agents, dan jouw review, dan gemerged.',
      },
      'what-needs-you': {
        name: 'Zien wat op jou wacht',
        reader: 'Voor wie meer agents tegelijk laat werken',
        title: 'Vijf agents bezig. Welke wacht op jou?',
        description:
          'Eén lijst met alles wat op jou wacht, en waarom: een vraag, een pull request of een agent die vastloopt.',
        answer:
          'Eén lijst zegt wat op jou wacht, en waarom. Een vraag, een pull request, een agent die vastloopt. De rest gaat door zonder jou.',
        points: [
          {
            title: 'Antwoord in één regel',
            text: 'De agent zegt wat hij niet kan beslissen. Jij antwoordt en het werk gaat verder waar het stopte.',
          },
          {
            title: 'Een seintje als het moet',
            text: 'In je browser of in VS Code, alleen als er iets op jou wacht.',
          },
          {
            title: 'Dagje weg geweest?',
            text: 'Unfold zet op een rij wat klaar is en wat vastliep sinds je laatste bezoek.',
          },
        ],
        limit:
          'Berichten in Slack en op je telefoon bestaan ook, maar die hebben we nog niet breed geprobeerd.',
        ask: 'Wil je één lijst van wat op jou wacht?',
        still: 'De lijst in Unfold: elk stuk werk dat wacht, met de reden erbij.',
      },
      steer: {
        name: 'Bijsturen en overnemen',
        reader: 'Voor developers die het halverwege mis zien gaan',
        title: 'Hij draait die test nu voor de zesde keer.',
        description:
          'Unfold waarschuwt als een AI-agent in rondjes loopt. Stuur bij met één zin, of neem het werk over in je eigen editor.',
        answer:
          'Unfold waarschuwt je als een agent in rondjes loopt of aan iets anders begint. Jij zegt in één zin wat hij moet doen. Een verse agent gaat verder met jouw woorden en het werk dat er al ligt.',
        points: [
          {
            title: 'Of maak het zelf af',
            text: 'Neem de taak over in je eigen editor. De agent stopt op een veilig punt en jij gaat verder op zijn branch.',
          },
          {
            title: 'Geef het terug',
            text: 'Laat een notitie achter en de agents doen de rest.',
          },
          {
            title: 'Lees mee',
            text: 'Zie live wat een agent denkt, uitvoert en verandert.',
          },
        ],
        limit: 'Unfold waarschuwt alleen. Stoppen doe jij, of het budget dat je vooraf zette.',
        ask: 'Wil je een seintje vóór de zesde keer?',
        still: 'De waarschuwing in Unfold: de agent voert steeds hetzelfde commando uit.',
      },
      review: {
        name: 'Weten waar je moet kijken',
        reader: 'Voor wie het werk van agents moet goedkeuren',
        title: 'Alle tests slagen. Merge jij dit?',
        description:
          'Unfold begint een review met wat de taak nooit vroeg: een test die verdween, een prijs die veranderde, code over geld.',
        answer:
          'Unfold begint met wat de taak nooit vroeg: een test die verdween, een prijs die veranderde, code over geld. Daarna lees je de rest.',
        points: [
          {
            title: 'Een tweede agent keek al',
            text: 'Wat die vond en wat er is hersteld, lees je erbij.',
          },
          {
            title: 'Woorden en bedragen apart',
            text: 'Wat je klanten lezen of betalen staat in een eigen lijst, met het oude en het nieuwe.',
          },
          {
            title: 'Terugsturen in je eigen woorden',
            text: 'Zeg wat er mist en de agents gaan verder in dezelfde pull request.',
          },
        ],
        limit: 'Het zijn vaste regels, geen garantie. Het oordeel blijft van jou.',
        ask: 'Wil je weten waar je moet kijken?',
        still:
          'Een review in Unfold: eerst een verdwenen test, gewijzigde instructies en code over geld, dan de woorden en bedragen die veranderen.',
      },
      'in-your-editor': {
        name: 'Werken vanuit je eigen editor',
        reader: 'Voor wie al genoeg tabbladen open heeft',
        title: 'Niet nóg een tabblad.',
        description:
          'Volg taken, beantwoord vragen en kijk werk na vanuit VS Code, Claude Code, Claude of ChatGPT.',
        answer:
          'Volg je taken, beantwoord vragen en kijk het werk na in VS Code of Claude Code. Of vraag Claude of ChatGPT hoe het ervoor staat.',
        points: [
          {
            title: 'VS Code',
            text: 'Zie wat op jou wacht en open de branch van een agent om zelf te kijken.',
          },
          {
            title: 'Claude Code',
            text: 'Geef je half afgemaakte wijziging aan een team, of neem over waar een agent mee bezig was.',
          },
          {
            title: 'Claude en ChatGPT',
            text: 'Verbind Unfold via MCP. Alles wat geld kost, vraagt eerst om jouw ja.',
          },
        ],
        limit:
          'JetBrains, Zed en Neovim kunnen ook verbinden, maar dat heeft nog niemand in een echte installatie geprobeerd.',
        ask: 'Wil je in je editor blijven?',
        still: 'Unfold in VS Code: links wat er wacht, rechts een taak.',
      },
      budget: {
        name: 'Vooraf een budget zetten',
        reader: 'Voor wie de rekening betaalt',
        title: 'De agent liep de hele nacht door.',
        description:
          'Bij Unfold staat het budget vast voordat een AI-agent begint. Is het op, dan stopt het werk en hoor je waarom.',
        answer:
          'En de rekening ook. Bij Unfold staat het budget vast voordat een agent begint. Is het op, dan stopt het werk en hoor je waarom.',
        points: [
          {
            title: 'Per poging en per team',
            text: 'Een budget voor één poging, en één voor het hele team per dag, week of maand.',
          },
          {
            title: 'Geen stille tweede ronde',
            text: 'Opnieuw proberen kost geld. Unfold zegt dat erbij en wacht op jouw ja.',
          },
          {
            title: 'Op tijd een waarschuwing',
            text: 'VS Code zegt het als de helft, 80 procent en alles van het budget op is.',
          },
        ],
        limit:
          'Het budget gaat over wat de modellen kosten, niet over je servers. Een verzoek dat al loopt wordt nog afgemaakt, dus het kan iets hoger uitkomen.',
        ask: 'Wil je slapen terwijl ze werken?',
        still:
          'Unfold biedt aan een taak te starten en zegt wat die mag kosten: hoogstens $5.00 voor één poging.',
      },
      results: {
        name: 'Je agents vergelijken',
        reader: 'Voor wie de agents voor een team kiest',
        title: 'Iedereen heeft een favoriet. Niemand heeft cijfers.',
        description:
          'Unfold telt per AI-agent hoe vaak jouw werk in één keer goed was, hoe lang het duurde en wat het kostte.',
        answer:
          'Unfold telt per agent hoe vaak het werk in één keer goed was, hoe lang een taak duurde en wat die kostte. Je kiest op wat je eigen taken laten zien.',
        points: [
          {
            title: 'Kosten per taak en per klant',
            text: 'Elke poging telt mee, ook als je hem afkeurde. Neem het mee als bestand voor je boekhouding.',
          },
          {
            title: 'Pas een cijfer als het er is',
            text: 'Onder de vijf taken laat Unfold geen resultaat van een agent zien.',
          },
          {
            title: 'Zet de beste aan het werk',
            text: 'Kies vanuit de resultaten meteen de betere agent voor een stap.',
          },
        ],
        limit:
          'De cijfers gaan over jouw taken. Ze zeggen niets over hoe een model het elders doet.',
        ask: 'Wil je je eigen cijfers?',
        still:
          'Resultaten per agent in Unfold, met voorbeeldcijfers: in één keer goed, tijd en kosten.',
      },
      'switch-models': {
        name: 'Van model wisselen wanneer je wilt',
        reader: 'Voor wie niet aan één leverancier vast wil zitten',
        title: 'Volgende maand is een ander model beter.',
        description:
          'Zet een ander AI-model op één stap en vergelijk. Je taken en resultaten zitten in Unfold, niet in het abonnement van één leverancier.',
        answer:
          'Zet het op één stap en kijk hoe het gaat. Je taken, afspraken en resultaten zitten in Unfold, niet in het abonnement van één leverancier. De rest van je werk blijft zoals het is.',
        points: [
          {
            title: 'Vijf taken op proef',
            text: 'Laat een nieuwe agent de volgende vijf taken naast de oude doen, en vergelijk.',
          },
          {
            title: 'Per stap een model',
            text: 'De ene agent bouwt, de andere kijkt na. Elk met een model dat erbij past.',
          },
          {
            title: 'Kies voor één taak',
            text: 'Iets lastigs? Neem alleen voor die taak een sterkere agent.',
          },
        ],
        limit:
          'Elk model heeft eigen toegang nodig en eigen kosten. Unfold verkoopt geen modellen.',
        ask: 'Wil je kunnen wisselen?',
        still:
          'De stap die bouwt in Unfold: de agent en het model, hoe vaak het werk in één keer goed was, en een knop om een andere agent ernaast te proberen.',
      },
      refine: {
        name: 'Van idee naar taken',
        reader: 'Voor wie met klanten praat',
        title: '“Kun je hier even naar kijken?”',
        description:
          'Sleep een prototype, mails en notities naar Unfold. Het schrijft de stories, laat zien waar elke vandaan komt en vraagt wat nog open staat.',
        answer:
          'Sleep het prototype, de mails en je notities naar Unfold. Het schrijft de stories, laat zien waar elke vandaan komt en vraagt wat nog open staat. Jij keurt ze één voor één goed.',
        points: [
          {
            title: 'Waar niemand om vroeg',
            text: 'Unfold zet apart wat wel in het prototype zit, maar in geen enkel gesprek.',
          },
          {
            title: 'Een schatting uit je eigen werk',
            text: 'Goedgekeurde stories tellen op tot een bedrag, op basis van werk dat je eerder afrondde.',
          },
          {
            title: 'Meteen door naar bouwen',
            text: 'Zet met één klik een team van agents op een goedgekeurde story.',
          },
        ],
        limit: 'Dit onderdeel is nieuw en nog op weinig echte projecten gebruikt.',
        ask: 'Wil je van die mail taken maken?',
        still:
          'Een story in Unfold: wat moet werken, en de zinnen van de klant waar hij vandaan komt.',
      },
      'your-own-servers': {
        name: 'Op je eigen servers houden',
        reader: 'Voor wie over de veiligheid gaat',
        title: '“Waar gaat onze code heen?”',
        description:
          'Unfold en de AI-agents draaien op je eigen servers. Jij kiest welk model je code leest, ook een model dat je zelf draait.',
        answer:
          'Nergens heen waar jij niet voor koos. Unfold en de agents draaien op je eigen servers. Jij bepaalt welk model meeleest, en dat mag er een zijn die je zelf draait.',
        points: [
          {
            title: 'Elke agent in een afgesloten ruimte',
            text: 'Hij krijgt alleen de sleutels voor die ene taak. Is de taak klaar, dan werken ze niet meer.',
          },
          {
            title: 'Zien wie er meelas',
            text: 'Unfold laat zien welke modellen aan je code werkten en waar elk onderdeel draait.',
          },
          {
            title: 'Open source',
            text: 'Alle code die op je servers draait, is openbaar onder Apache-2.0. Daarvan houden we niets achter.',
          },
        ],
        limit:
          'Je hebt een Kubernetes-cluster nodig. Je repositories blijven waar ze nu staan, op GitHub, GitLab of Forgejo. Een versie die wij voor je draaien bestaat nog niet.',
        ask: 'Wil je je code in huis houden?',
        still:
          'De keuze van een model in Unfold. Bij elk staat waar het draait: bij de leverancier of op je eigen server.',
      },
      record: {
        name: 'Terugzien wie wat deed',
        reader: 'Voor wie het later moet uitleggen',
        title: 'Wie keurde dit goed?',
        description:
          'Unfold legt vast wie een taak weggaf, welke AI-agent de code schreef, wat de review vond en wie mergede.',
        answer:
          'Unfold legt vast wie de taak weggaf, welke agent de code schreef, wat de tweede agent vond en wie het mergede. Bij elke actie van een mens staat met welke app en of die het bevestigde.',
        points: [
          {
            title: 'AI-werk is herkenbaar',
            text: 'Pull requests, reacties en commits zeggen dat een agent ze schreef.',
          },
          {
            title: 'Achteraf wijzigen valt op',
            text: 'Wat mensen in Unfold doen vormt een ketting. Wie één regel aanpast, breekt hem.',
          },
          {
            title: 'Neem het mee',
            text: 'Download wie wat deed als CSV of JSON.',
          },
        ],
        limit:
          'Het bewijst niet dat de code goed is. En bewaar elders een kopie: alleen die verraadt iemand die de hele ketting overschrijft.',
        ask: 'Wil je het antwoord klaar hebben?',
        still:
          'Een afgeronde taak in Unfold: de pull request, de controles, wie het goedkeurde en wie mergede, met de tijden.',
      },
    },
  },
  audiences: {
    title: 'Voor wie',
    pages: {
      'agency-owners': {
        name: 'Unfold voor bureaus',
        short: 'Bureaueigenaren',
        reader: 'Voor eigenaren van een digitaal bureau',
        title: 'Sneller klaar. Kleinere factuur.',
        description:
          'Reken je per uur, dan maakt AI je eigen factuur kleiner. Laat agents het routinewerk doen en reken per goedgekeurde taak, met de kosten per klant erbij.',
        answer:
          'Reken per taak, dan houd jij wat je wint. Agents doen het routinewerk, jouw mensen keuren het goed. Unfold houdt per klant bij wat elke taak kostte.',
        points: [
          {
            title: 'Vooraf weten wat het mag kosten',
            text: 'Je zet een budget per poging en per team. Is het op, dan stopt het werk.',
          },
          {
            title: 'Kosten per klant',
            text: 'Elke poging telt mee, ook als je hem afkeurde. Zo weet je wat een taak je echt kostte.',
          },
          {
            title: 'Eén regel per goedgekeurde taak',
            text: 'Unfold kan hem klaarzetten in Simplicate of als bestand, tegen de prijs die jij invult. Dit is nieuw en nog niet breed getest.',
          },
        ],
        limit:
          'Hoeveel sneller het gaat, hangt af van je werk. Je installeert Unfold nu zelf, op je eigen Kubernetes-cluster. Een versie die wij voor je draaien bestaat nog niet.',
        ask: 'Met welke taak begin je?',
      },
      'software-developers': {
        name: 'Unfold voor developers',
        short: 'Developers',
        reader: 'Voor developers',
        title: 'Eén leuk ticket. Vier die niemand wil.',
        description:
          'Houd het ticket waar je zin in hebt en geef de rest aan AI-agents. Ze komen terug als pull requests die jij leest en merget.',
        answer:
          'Houd het ticket waar je zin in hebt. De rest gaat naar agents: één bouwt het en draait de tests, een tweede kijkt het na. Jij leest de pull request, net als die van een collega.',
        points: [
          {
            title: 'Je eigen limiet blijft vrij',
            text: 'De agents draaien op een model dat jij kiest, los van je eigen AI-abonnement.',
          },
          {
            title: 'Je blijft in je editor',
            text: 'Zie in VS Code of Claude Code wat op jou wacht, en open daar de branch van een agent.',
          },
          {
            title: 'Overnemen kan altijd',
            text: 'Gaat het mis, dan stuur je bij met één zin. Of je maakt het zelf af op zijn branch.',
          },
        ],
        limit: 'Niet elke taak lukt. Dan stopt het werk en lees je waarom. Mergen doe jij, altijd.',
        ask: 'Welk ticket geef je weg?',
      },
      'product-owners': {
        name: 'Unfold voor product owners',
        short: 'Product owners',
        reader: 'Voor product owners',
        title: 'Precies wat er stond. Niet wat je bedoelde.',
        description:
          'Unfold stelt de vraag die in je ticket ontbreekt voordat een AI-agent begint. Jij keurt elke story goed.',
        answer:
          'Een agent bouwt wat er staat. Daarom vraagt Unfold eerst wat er mist. Jij antwoordt in één regel, en dat antwoord gaat mee naar de agents.',
        points: [
          {
            title: 'Van mail naar story',
            text: 'Sleep mails, notities en een prototype naar Unfold. Het schrijft de stories en laat zien waar elke vandaan komt.',
          },
          {
            title: 'Jij keurt elke story goed',
            text: 'Zonder jouw ja gaat een story niet naar de agents.',
          },
          {
            title: 'Ook halverwege een vraag',
            text: 'Kan een agent iets niet beslissen, dan stopt hij en vraagt het aan jou.',
          },
        ],
        limit:
          'Unfold vindt niet elke vraag die ontbreekt. En het schrijven van stories is nieuw en nog op weinig echte projecten gebruikt.',
        ask: 'Welke vraag mist er in jouw ticket?',
      },
      'decision-makers': {
        name: 'Unfold voor beslissers',
        short: 'Beslissers',
        reader: 'Voor wie over AI beslist',
        title: 'De AI-rekening is binnen. Wat kreeg je ervoor?',
        description:
          'Unfold zet de kosten van AI-agents naast de taak: wat die kostte, of hij af kwam en wie hem goedkeurde.',
        answer:
          'Unfold zet de kosten naast de taak. Je ziet wat die kostte, of hij af kwam en wie hem goedkeurde. Dan beslis je op cijfers uit je eigen werk.',
        points: [
          {
            title: 'Een maximum vooraf',
            text: 'Per poging, en per team voor een dag, week of maand. Is het op, dan stopt het werk.',
          },
          {
            title: 'Een naam bij elk ja',
            text: 'Unfold legt vast wie een taak weggaf, welke agent de code schreef en wie het mergede.',
          },
          {
            title: 'Je zit nergens aan vast',
            text: 'Unfold is open source en draait op je eigen servers, met de modellen die jij kiest.',
          },
        ],
        limit:
          'Unfold telt alleen het werk dat via Unfold loopt. De losse AI-abonnementen van je mensen staan er niet in. Of het zich terugverdient, moet je eigen werk laten zien.',
        ask: 'Wil je weten wat het oplevert?',
      },
      sales: {
        name: 'Unfold voor sales',
        short: 'Sales',
        reader: 'Voor sales en accountmanagers',
        title: '“Jullie gebruiken toch AI? Dan kan het goedkoper.”',
        description:
          'Een antwoord voor klanten die korting vragen omdat je AI gebruikt: een prijs per taak, en een mens die elke taak goedkeurt.',
        answer:
          'Zeg gewoon ja. Agents doen het routinewerk, een mens keurt elke taak goed, en jij kunt laten zien wie dat was. Dan praat je over het werk en niet over uren.',
        points: [
          {
            title: 'Laat zien wie ja zei',
            text: 'Bij elke taak staat wie hem weggaf, welke agent hem bouwde en wie hem goedkeurde.',
          },
          {
            title: 'Een update zonder code',
            text: 'Unfold zet voor je klant op een rij wat af is en wat wacht, zonder prijzen of code. Jij leest het en stuurt het zelf.',
          },
          {
            title: '“Waar gaat onze code heen?”',
            text: 'Die vraag komt ook. Het antwoord: naar je eigen servers, en naar het model dat jullie kiezen.',
          },
        ],
        limit:
          'Unfold schrijft geen offertes en stuurt niets naar je klant. Wat je voor een taak vraagt, bepaal je zelf.',
        ask: 'Wil je het eerst zelf zien?',
      },
    },
  },
  desktop: {
    name: 'Unfold Desktop',
    reader: 'De cockpit van Unfold, op je eigen computer',
    title: 'Zes vensters open. Waar was ik?',
    answer:
      'Unfold Desktop maakt er één venster van. Aan de ene kant je eigen agents, met het werk dat je zelf houdt. Aan de andere kant het werk dat je weggaf, en wat het van jou nodig heeft.',
    points: [
      {
        title: 'Je eigen agents naast elkaar',
        text: 'Start Claude Code of Codex op je eigen abonnement. Elke taak krijgt een eigen kopie van de code, zodat ze elkaar niet in de weg zitten.',
      },
      {
        title: 'Geef het weg als je eraan denkt',
        text: 'Typ wat er anders moet. Unfold maakt er een taak van en zegt wat die hooguit mag kosten. Er draait niets voordat jij op Start drukt.',
      },
      {
        title: 'Ga verder waar een agent stopte',
        text: 'Open zijn branch in de app en maak het zelf af, of laat je eigen agent dat doen.',
      },
    ],
    limit:
      'De app verstuurt geen gebruiksgegevens. Eén keer per dag vraagt hij unfoldhq.dev of er een nieuwere versie is. Hij is gratis voor je eigen werk, maar de broncode is niet openbaar, zoals die van Unfold dat wel is. Heb je nog geen eigen Unfold, dan kun je er wel je eigen agents mee laten werken, maar geen werk weggeven.',
    still:
      'Unfold Desktop: links drie taken voor je eigen agents, in het midden een gesprek met een van hen, en rechts een taak die klaarstaat om weg te geven voor hooguit $5.00.',
    proof: 'Dit is Unfold Desktop, met verzonnen werk.',
    phone: {
      title: 'Je zit op de bank. Je agent heeft een vraag.',
      text: 'Unfold Remote is de app voor je telefoon. Je leest wat de agent vraagt en geeft antwoord, en hij werkt verder op je computer.',
      how: 'De app praat met je eigen computer, over je eigen netwerk. Er is geen account en er zit geen server tussen. Je krijgt alleen een melding zolang de app verbonden is.',
      state: 'Hij komt eraan. Zodra je hem kunt krijgen, staat het hier.',
      privacy: 'Wat de app met je gegevens doet',
      still:
        'Unfold Remote op een telefoon: de agent wil weten of ook de bezorgkosten teruggaan, en daaronder staat het antwoord al getypt: “No, the delivery fee stays with us.”',
      proof: 'Dit is Unfold Remote, met verzonnen werk.',
    },
    soon: {
      state: 'Je kunt hem nog niet downloaden.',
      action: 'Laat me weten wanneer het kan',
      ask: 'Wil je hem op je eigen computer?',
      lead: 'Je kunt hem nog niet downloaden. Laat je e-mailadres achter, dan hoor je van ons zodra het kan.',
    },
    now: {
      action: 'Download de app',
      ask: 'Heb je de app? Geef een taak weg.',
      title: 'Unfold Desktop downloaden',
      version: 'Versie {version}, {date}. Gratis voor je eigen werk.',
      button: 'Download voor {system}',
      size: '{size} MB',
      start: 'De eerste start',
      channels: 'Of haal hem hier',
      check: 'Controleer je download',
      checkText: 'De SHA-256 van elk bestand:',
      need: 'Je hebt ook Git nodig, en Claude Code of Codex met een eigen abonnement.',
      systems: {
        mac: {
          name: 'Mac',
          needs: 'Met een Apple-chip, M1 of nieuwer',
          steps: [
            'Open het bestand en sleep de app naar Programma’s.',
            'Open de app. Je Mac zegt dat hij hem niet kan controleren, want we hebben hem nog niet bij Apple aangemeld. Klik op Gereed.',
            'Ga binnen een uur naar Systeeminstellingen, Privacy en beveiliging. Klik onderaan op Open toch.',
          ],
        },
        windows: {
          name: 'Windows',
          needs: 'Windows 10 en 11',
          steps: [
            'Open het bestand. Houdt je browser het tegen, kies dan Behouden.',
            'Windows zegt dat het je pc heeft beschermd, want we hebben de app nog niet bij Microsoft aangemeld. Klik op Meer informatie en dan op Toch uitvoeren.',
            'Geen Toch uitvoeren? Dan laat je computer of je werkgever geen apps zonder handtekening toe.',
          ],
        },
        linux: {
          name: 'Linux',
          needs: 'x86-64, als AppImage',
          steps: [
            'Maak het bestand uitvoerbaar via de eigenschappen, of met chmod +x.',
            'Open het. Installeren hoeft niet.',
          ],
        },
      },
    },
  },
  scenes: {
    windows: {
      legend: 'Hoe wil je je werk zien?',
      six: 'Zes vensters',
      one: 'Eén venster',
      before: 'Drie ervan wachten op jou. Welke?',
      after: 'Deze drie. De rest gaat door zonder jou.',
      you: 'Houd je zelf',
      agents: 'Gaf je weg',
      list: {
        refund: {
          where: 'Terminal',
          what: 'Halve bestelling terugbetalen',
          now: 'Vraagt: ook de bezorgkosten?',
        },
        checkout: {
          where: 'Nog een terminal',
          what: 'De nieuwe kassa schetsen',
          now: 'Denkt na',
        },
        invoices: {
          where: 'En nog een',
          what: 'Waar horen de facturen?',
          now: 'Leest de code',
        },
        rounding: {
          where: 'GitHub',
          what: 'Halve centen afronden',
          now: 'Pull request klaar',
        },
        delivery: {
          where: 'ClickUp',
          what: 'Bezorgmoment tonen',
          now: 'Wordt gebouwd',
        },
        export: {
          where: 'E-mail',
          what: 'Exportknop voor bestellingen',
          now: 'Vraagt: welk formaat?',
        },
      },
    },
    limit: {
      legend: 'Welk werk mag een agent doen?',
      you: 'Jij',
      agents: 'Agents',
      jobs: ['Bug', 'Update', 'Export', 'Weer die bug'],
      hint: 'Tik een blok aan. Een agent doet het.',
      message: 'Je hebt je limiet bereikt. Probeer het om 17:00 weer.',
      design: 'Het ontwerp',
      none: 'Het ontwerp moet wachten.',
      some: 'Er is ruimte voor het ontwerp.',
      all: 'Om twee uur begin je aan het ontwerp.',
    },
    months: {
      next: 'Volgende maand',
      model: 'Wie bouwt',
      best: 'Het beste model van nu',
      tasks: 'Je taken',
      task: 'Exporteer de orders in het nieuwe formaat',
      agreements: 'Je afspraken',
      agreement: 'Bij elke wijziging hoort een test',
      results: 'Je resultaten',
      earlier: 'Van elk model dat je eerder had',
      now: 'Druk op ‘Volgende maand’ en zie wat er verandert.',
      changed: 'Een ander model bouwt. De rest bleef staan.',
    },
    sprints: {
      label: 'Eén taak die sinds juli elke maand doorschuift, tot de agents hem krijgen.',
      first: 'Juli',
      moved: [
        { month: 'Augustus', why: 'Na de vakantie.' },
        { month: 'September', why: 'Na de release.' },
        { month: 'Oktober', why: 'Er kwam iets tussen.' },
        { month: 'November', why: 'Volgende sprint. Echt.' },
      ],
      last: 'December',
      given: 'Weggegeven aan de agents.',
    },
    terminals: {
      legend: 'Vijf agents zijn bezig. Vind degene die op jou wacht.',
      names: ['Kapotte test', 'Update', 'Facturen', 'Export', 'Docs'],
      question: 'Oude kolom weg?',
      keys: '(j/n)',
      busy: 'gaat door',
      ask: 'Tik aan welke op jou wacht.',
      right: 'Gevonden.',
      wrong: 'Nee, die is bezig.',
      first: 'In één lijst staat hij bovenaan.',
      again: 'Zet ze terug',
    },
    loop: {
      busy: 'bezig',
      warning: 'Unfold: steeds hetzelfde commando.',
      question: 'Wat doe jij?',
      correct: {
        choice: 'Zeggen wat er mis is',
        you: 'jij: Gebruik de klok van de test.',
        fresh: 'verse agent, zelfde branch',
      },
      takeOver: {
        choice: 'Zelf overnemen',
        stops: 'agent stopt op een veilig punt',
        branch: 'agent/bezorgmoment',
        yours: 'jij bent aan zet',
      },
      leave: {
        choice: 'Laten lopen',
        stops: 'budget op, het werk stopt',
      },
    },
    tabs: {
      note: 'en nog een voor de agents',
      legend: 'Waar werk jij?',
      apps: { editor: 'VS Code', terminal: 'Claude Code', chat: 'Claude of ChatGPT' },
      ask: 'Wat wacht er op mij in Unfold?',
      question: 'Welke tijdzone geldt hier?',
      answer: 'Die van de winkel.',
    },
    night: {
      budget: 'Jouw budget voor deze taak',
      stops: 'Om {at} stopt het werk.',
      nothing: 'Geen budget, dus er begint niets.',
      whole: 'Genoeg voor de hele nacht.',
      bill: 'De rekening: {bill} in plaats van {whole}.',
      agreed: 'De rekening: {whole}. Dat wist je voordat het begon.',
    },
    opinions: {
      question: 'Wie heeft gelijk?',
      count: '{right} van de {tasks} in één keer goed',
      before: 'Drie collega’s, drie agents. Kies er een.',
      agents: {
        expensive: {
          says: 'De dure is gewoon beter.',
          verdict: 'Voor jouw werk wel.',
          why: '{right} van zijn {tasks} taken waren in één keer goed.',
        },
        cheap: {
          says: 'Die nieuwe kost bijna niks.',
          verdict: 'Dat weet je nog niet.',
          why: 'Hij deed {tasks} taken. Unfold geeft een resultaat vanaf {fewest} taken.',
        },
        mine: {
          says: 'Die van mij doet het meteen goed.',
          verdict: 'Niet altijd.',
          why: '{back} van zijn {tasks} taken kwamen terug. Overdoen kost ook tijd en geld.',
        },
      },
    },
    mail: {
      subject: 'Re: Re: Re: snel vraagje',
      tap: 'Tik aan wat je klant stuurt en zie wat het wordt.',
      before: 'Elke ochtend merkt iemand te laat dat er niemand naar een klant gaat.',
      after: 'Nu typen we ze over.',
      parts: {
        story: {
          quote: 'Dat wil ik om acht uur zien.',
          kind: 'Een story, klaar voor jouw ja',
          title: 'Bezoeken: lijst van vandaag',
          text: 'Een bezoek zonder monteur staat bovenaan.',
        },
        question: {
          quote: 'De uren gaan elke nacht naar onze boekhouding.',
          kind: 'Een vraag voor je klant',
          title: 'Naar welk boekhoudpakket gaan de uren?',
          text: 'De koppeling hangt ervan af.',
        },
        aside: {
          quote: 'prototype-def-2.zip',
          kind: 'Apart gezet',
          title: 'Het weer',
          text: 'Het staat op het scherm, maar niemand vroeg erom.',
        },
      },
    },
    servers: {
      form: 'Vragenlijst veiligheid, pagina 4 van 11',
      question: '23. Waar verwerkt AI onze broncode?',
      map: 'Unfold, de agents en hun sleutels en gegevens staan op onze eigen servers. Het model staat erbinnen of erbuiten, wat jij kiest.',
      ours: 'Onze eigen servers',
      outside: 'Daarbuiten',
      parts: ['Unfold', 'De agents', 'Sleutels en gegevens'],
      model: 'Het model',
      pick: 'Waar draait het model?',
      supplier: 'Bij een leverancier',
      own: 'Op onze eigen servers',
      answers: {
        supplier:
          'Op onze eigen servers. Alleen wat een agent voor een taak leest, gaat naar een model bij een leverancier die wij kozen.',
        own: 'Op onze eigen servers, ook het model. Geen AI-leverancier ziet onze code.',
      },
      copy: 'Kopieer dit antwoord',
      copied: 'Gekopieerd',
    },
    record: {
      wrote: 'Geschreven door een agent. Dit deden mensen.',
      you: 'Jij',
      nobody: 'Niemand',
      did: {
        gave: 'gaf de taak weg',
        answered: 'gaf de agent antwoord',
        approved: 'keurde het goed',
        next: 'gaf de volgende taak weg',
      },
      takeOff: 'Haal mijn naam weg',
      whole: 'Elke regel zit vast aan de vorige.',
      broken: 'Dat valt op.',
      which: 'De regel past niet meer bij zijn eigen zegel. Unfold zegt welke het is.',
    },
    invoices: {
      question: 'Hoeveel uur kost deze taak nog?',
      hours: '{hours} uur',
      hourly: 'Factuur per uur',
      fixed: 'Factuur per taak',
      task: 'Klant kan bestelling annuleren',
      hour: '1 uur',
      one: '1 taak',
      approved: 'Goedgekeurd door Sanne',
      total: 'Totaal',
      less: '{amount} minder, voor hetzelfde werk.',
    },
    tickets: {
      column: 'Toegewezen aan jou',
      question: 'Welke houd je zelf?',
      before: 'Tik er een aan. De rest gaat weg.',
      after: 'Eén voor jou. De rest komt terug.',
      yours: 'Van jou',
      since: {
        design: 'sinds gisteren',
        bug: 'sinds juli',
        update: 'sinds maart',
        tests: 'sinds de vorige release',
        export: 'sinds de zomer',
      },
      list: {
        design: 'Koppeling met het magazijn',
        bug: 'Foutmelding bij een lege winkelwagen',
        update: 'Datumbibliotheek updaten',
        tests: 'Tests voor de kortingsregels',
        export: 'Exportknop bij bestellingen',
      },
      ready: 'Pull request klaar',
      asks: 'Vraagt: welk formaat?',
    },
    question: {
      wrote: 'Wat er stond',
      story: 'Klanten kunnen een bestelling annuleren.',
      missing: 'Hier mist een regel.',
      asks: 'En als het pakket al onderweg is?',
      gets: 'Wat je klant krijgt',
      order: 'Bestelling 2041',
      state: 'Onderweg',
      before: { button: 'Annuleren', result: 'Geannuleerd. Je pakket komt morgen.' },
      choices: {
        back: {
          choice: 'Gaat terug',
          rule: 'Is het pakket onderweg, dan gaat het terug naar ons.',
          button: 'Annuleren',
          result: 'Geannuleerd. De bezorger neemt het mee terug.',
        },
        late: {
          choice: 'Te laat',
          rule: 'Is het pakket onderweg, dan kan annuleren niet meer.',
          button: 'Volg je pakket',
          result: 'Annuleren kan tot je pakket de deur uit gaat.',
        },
        return: {
          choice: 'Retour',
          rule: 'Is het pakket onderweg, dan wordt het een retour.',
          button: 'Retour aanmelden',
          result: 'Aangemeld. Het retourlabel zit in je mail.',
        },
      },
    },
    statement: {
      title: 'AI in november',
      total: 'Totaal',
      question: 'Hoe wil je het zien?',
      suppliers: {
        choice: 'Wie kreeg het?',
        lines: { first: 'Leverancier A', second: 'Leverancier B', third: 'Leverancier C' },
        got: 'Verbruik',
        verdict: 'En wat leverde het op?',
      },
      results: {
        choice: 'Wat kreeg ik?',
        lines: { shop: 'Webshop', portal: 'Klantportaal', nothing: 'Gestopt of afgekeurd' },
        got: {
          shop: '{tasks} taken gemerged',
          portal: '{tasks} taken gemerged',
          nothing: '{tasks} taken',
        },
        verdict: '{tasks} taken af. {nothing} leverde niets op.',
      },
    },
    reply: {
      client: 'Je klant',
      you: 'Jij',
      question: 'Wat antwoord jij?',
      before: 'Kies een antwoord en zie wat je klant terugzegt.',
      choices: {
        deny: {
          says: 'Nee hoor, wij doen alles zelf.',
          back: 'Echt? Jullie developer zei gisteren iets anders.',
          verdict: 'Nu gaat het over vertrouwen.',
        },
        discount: {
          says: 'Oké, tien procent eraf.',
          back: 'Mooi. En volgend jaar weer?',
          verdict: 'Nu gaat het elk jaar over korting.',
        },
        show: {
          says: 'Klopt. Daarom betaal je per taak, en keurt een mens elke taak goed.',
          back: 'Kan ik zien wie?',
          verdict: 'Nu gaat het over het werk.',
        },
      },
      proof: {
        label: 'Wat je laat zien',
        task: 'Bestelling annuleren',
        built: 'Gebouwd en nagekeken door agents',
        approved: 'Goedgekeurd door Sanne, 14:05',
      },
    },
  },
  merge: {
    task: 'Geef vaste klanten 10% korting',
    by: 'Door een AI-agent',
    green: 'Alle tests slagen',
    yes: 'Ja, mergen',
    no: 'Nee, eerst nakijken',
    example: 'Verzonnen voorbeeld.',
    removed: 'Weg',
    added: 'Nieuw',
    merged: 'Gemerged, met een verrassing.',
    checked: 'Goed dat je kijkt.',
    verdict: 'Verzending is nu pas gratis vanaf {after}.',
    why: 'Dat was {before}. Niemand vroeg erom en alle tests bleven groen. Unfold had het je laten zien.',
    seen: 'De onderste rij is wat Unfold eruit haalt.',
    shipping: 'Gratis verzending vanaf',
    discount: 'Korting voor vaste klanten',
    inTask: 'Staat in de taak',
    notInTask: 'Staat niet in de taak',
    again: 'Vraag het me nog eens',
  },
  film: {
    title: 'Zie het werken',
    lede: 'Een idee wordt een rij taken, agents doen het werk en jij beslist.',
    play: 'Speel de film af',
    length: '{seconds} seconden, zonder geluid',
    label: 'Film van Unfold aan het werk, zonder geluid',
    note: 'Opgenomen op {date} in Unfold {version}, met voorbeelddata. Er is geen model voor aangeroepen.',
    chaptersLabel: 'Onderdelen van de film',
    open: 'Open dit in de demo',
    chapters: {
      stories: {
        title: 'Maak van een idee stories',
        text: 'Geef Unfold een prototype en de notities van je gesprekken. Het schrijft de stories en laat zien waar elke story vandaan komt. Jij keurt ze één voor één goed.',
      },
      agents: {
        title: 'Kies wie wat doet',
        text: 'Combineer een tool als Claude Code of OpenHands met het model dat je wilt. De ene agent bouwt, een andere beoordeelt.',
      },
      run: {
        title: 'Laat ze werken',
        text: 'Een agent maakt de wijziging en draait de tests. Een tweede agent kijkt het na. Jij bepaalt het budget voordat ze beginnen.',
      },
      correct: {
        title: 'Stuur onderweg bij',
        text: 'Unfold waarschuwt je als een agent in herhaling valt. Zeg wat hij anders moet doen, en een verse agent gaat verder met jouw woorden.',
      },
      answer: {
        title: 'Beantwoord zijn vraag',
        text: 'Een agent die niet kan kiezen, stopt en vraagt het. Jij antwoordt in één regel en het werk gaat door.',
      },
      review: {
        title: 'Lees eerst wat telt',
        text: 'Je begint bij de controles, en bij wat je vroeg naast wat je kreeg. Daarna de riskante delen: een test die verdween, een prijs die veranderde, code over geld.',
      },
      results: {
        title: 'Zie wie het het beste doet',
        text: 'Vergelijk je agents per stap: hoe vaak ze het in één keer goed doen, hoe lang ze erover doen en wat ze kosten.',
      },
    },
  },
  try: {
    title: 'Nu jij',
    ask: 'Geen eigen cluster?',
    lead: 'Laat je e-mailadres achter. Zodra het ook zonder kan, hoor je het van ons.',
    browser: {
      title: 'In je browser',
      text: 'Geef een verzonnen taak weg, beantwoord één vraag en beslis over het resultaat. Het duurt ongeveer een minuut.',
      action: 'Begin in je browser',
      more: 'Of kijk rond in de hele demo',
    },
    docker: {
      title: 'Op je eigen computer',
      text: 'Eén commando start Unfold met voorbeeldprojecten. Er draait geen agent, dus het kost niets. Open daarna',
      copy: 'Kopieer het commando',
      copied: 'Gekopieerd',
    },
    cluster: {
      title: 'Op je eigen code',
      text: 'Installeer Unfold op je eigen Kubernetes-cluster, samen met Ploeg, het deel dat de agents laat draaien. Je hebt toegang tot een model nodig en een account op GitHub, GitLab of Forgejo.',
      action: 'Lees de handleiding',
    },
  },
  worksWith: {
    title: 'Werkt met wat je al hebt',
    note: 'Staat er “nieuw” bij, dan werkt het, maar is het nog niet breed getest.',
    experimental: 'nieuw',
    rows: {
      trackers: 'Taken uit',
      forges: 'Pull requests op',
      agents: 'Agents',
      gateway: 'Elk model, via',
      editors: 'Ook vanuit',
    },
    labels: {
      anyProgram: 'Je eigen agent',
      agentPlugin: 'Copilot, Cursor en Kiro',
      mcpApps: 'Claude en ChatGPT',
      acpEditors: 'JetBrains, Zed en Neovim',
    },
  },
  changes: {
    title: 'Nieuw',
    intro:
      '{count} toevoegingen sinds {date}, rechtstreeks uit de releasenotes van Unfold. Die zijn in het Engels.',
    rest: 'En nog {count}',
    older: 'Oudere releases staan op GitHub',
    ask: 'Wil je het volgen?',
  },
  articles: {
    title: 'Wat onze agents ons leerden',
    intro:
      'We bouwen Unfold met AI-agents en tellen wat er gebeurt. Dit is wat we maten, wat er misging en wat er volgens ons aankomt.',
    blocks: 'Elk blokje is één ding dat we telden.',
    opinion: 'Een mening. Dit hebben we nog niet geteld.',
    updated: 'bijgewerkt op',
    contents: 'In dit bericht',
    about: 'Wat Unfold eraan doet',
    next: 'Lees hierna',
    wrote: 'Hier schreven we over',
    feed: 'Of volg het blog via RSS',
    writtenBy:
      'Een AI-agent schreef dit bericht op basis van onze eigen aantekeningen en metingen. Het stond eerst op',
    original: 'het blog van Unfold',
    ask: 'Wil je het volgende bericht ook lezen?',
    lead: 'Laat je e-mailadres achter, dan hoor je van ons als er iets nieuws is.',
    submit: 'Houd me op de hoogte',
  },
  signup: {
    title: ['Eén taak.', 'Eén minuut.', 'Weg.'],
    lead: 'Begin met een oefentaak, in je browser. Je beantwoordt één vraag van de agent en beslist over het resultaat.',
    email: 'Je e-mailadres',
    from: 'We sturen mee dat je van de pagina “{page}” komt.',
    picked: 'Dit sturen we mee met je adres:',
    interest: 'Eén vraag: wat zou je als eerste aan een agent geven?',
    interests: [
      'Bugs oplossen',
      'Tests schrijven',
      'Updates doen',
      'Nieuwe functies',
      'Iets anders',
    ],
    honeypot: 'Laat dit veld leeg',
    submit: 'Geef een taak weg',
    sending: 'Versturen…',
    consent: 'We mailen je alleen als er iets nieuws is. Je kunt altijd stoppen.',
    consentLink: 'Privacyverklaring',
    interestSaved: 'Dank je, daar hebben we wat aan.',
    success: 'Je staat op de lijst.',
    practice: {
      label: 'Je eerste taak',
      task: 'Geef terugkerende klanten 10% korting',
      action: 'Geef hem weg',
      note: 'De taak is verzonnen en in het Engels. Er draait geen agent, dus het kost niets.',
    },
    successText: 'Wil je later weer van de lijst af, mail dan naar',
    errors: {
      missing_email: 'Vul eerst je e-mailadres in.',
      invalid_email: 'Dat adres is niet compleet. Het hoort te lijken op naam@voorbeeld.nl.',
      unavailable: 'Opslaan lukte niet aan onze kant. Probeer het later opnieuw, of mail naar',
      network: 'De server is niet bereikbaar. Controleer je verbinding en probeer het opnieuw.',
    },
  },
  thanks: {
    title: 'Je staat op de lijst',
    withdraw: 'Toch liever niet? Mail naar',
  },
  problem: {
    title: 'Je aanmelding is niet opgeslagen',
    text: 'Controleer of het e-mailadres compleet is. Probeer het daarna opnieuw.',
    retry: 'Terug naar het formulier',
    contact: 'Lukt het steeds niet, mail dan naar',
  },
  desktopPrivacy: {
    title: 'Privacy: Unfold Remote',
    version: 'Versie van 1 januari 2027',
    intro:
      'Je kunt Unfold Remote zonder account koppelen aan Unfold Desktop. Op Android kun je ook inloggen op een Unfold-server om projecten te bekijken.',
    sections: [
      {
        title: 'Inloggen op Android',
        text: [
          'De Unfold-server die je kiest, verwerkt je aanmelding en je verzoeken om projecten, computers en sessies te bekijken via HTTPS. Je telefoon bewaart het serveradres en een toegangstoken in beveiligde opslag. Als je uitlogt, verwijdert de app beide van je telefoon en vraagt de server om het token in te trekken. Vraag de serverbeheerder hoe lang die je gegevens bewaart.',
        ],
      },
      {
        title: 'Wat tussen je telefoon en je computer blijft',
        text: [
          'Bij een directe koppeling wisselt je telefoon gegevens uit met je computer: projectnamen, gesprekken met agents, terminaluitvoer, code, foto’s die je meestuurt en tekst die je inspreekt. Dat gaat over je eigen netwerk, versleuteld van telefoon tot computer.',
          'Je telefoon bewaart de koppeling met elke computer en je instellingen. Haal je een computer uit de app weg, of verwijder je de app, dan staat het niet meer op je telefoon. Op je computer verwijder je een gekoppelde telefoon bij Settings, Mobile.',
        ],
      },
      {
        title: 'Waar de app toestemming voor vraagt',
        items: [
          'Camera: om de koppelcode te scannen. De app bewaart die beelden niet.',
          'Microfoon: om een bericht in te spreken, alleen zolang je aan het dicteren bent. Je telefoon of je eigen computer maakt er tekst van.',
          'Foto’s: om een foto mee te sturen die je zelf kiest, of er een te bewaren.',
          'Meldingen: om te laten weten dat een agent klaar is of je nodig heeft.',
        ],
      },
      {
        title: 'Crashrapporten',
        text: [
          'Stopt de app onverwacht, dan schrijft hij een rapport op je telefoon. Niemand krijgt dat, tenzij je op Share drukt en zelf kiest naar wie het gaat.',
        ],
      },
      {
        title: 'Andere bedrijven',
        text: [
          'Software van Google in de app leest de koppelcode en kan op je telefoon spraak omzetten in tekst. Het deel dat gebruikscijfers naar Google stuurt, hebben we eruit gelaten. Bij dicteren kan Android een taalmodel van Google downloaden. De agents op je computer hebben hun eigen leveranciers, en daar gelden hun voorwaarden.',
          'Installeer je de app uit een winkel, dan gelden voor die download de privacyregels van die winkel.',
        ],
      },
      {
        title: 'Contact',
        text: [
          'WebGrip, Ryan Grippeling, Enschede, KvK 75281120, privacy@unfoldhq.dev. Met een klacht kun je ook naar de Autoriteit Persoonsgegevens.',
        ],
      },
    ],
  },
  privacy: {
    title: 'Privacyverklaring',
    version: 'Versie van 31 december 2026',
    intro:
      'We bewaren je e-mailadres en wat je over je werk vertelde, gebruiken dat alleen om je over Unfold te mailen, en verwijderen het zodra je dat zegt. We tellen hoe vaak een pagina wordt geopend, niet door wie. Deze site plaatst geen cookies en volgt je niet.',
    sections: [
      {
        title: 'Wie is verantwoordelijk',
        text: 'WebGrip, de onderneming van Ryan Grippeling in Enschede, is de verwerkingsverantwoordelijke. KvK-nummer 75281120. Contact: privacy@unfoldhq.dev.',
      },
      {
        title: 'Wat we bewaren als je je aanmeldt',
        items: [
          'Je e-mailadres',
          'Wat je over je werk vertelde: wat je aantikte op de startpagina, de pagina waar je vandaan kwam als die over jouw soort werk of over de app gaat, of je antwoord op de vraag na je aanmelding',
          'De taal van de pagina die je gebruikte',
          'De versie van deze verklaring waarmee je instemde',
          'Wanneer je je aanmeldde',
        ],
        text: 'We bewaren je IP-adres niet, en ook niets over je browser of apparaat.',
      },
      {
        title: 'Waarvoor',
        text: 'Om je over Unfold te mailen: wat er nieuw is, wanneer er iets voor je te proberen is, en of je wilt meedenken. We gebruiken je adres nergens anders voor, en we verkopen of delen het niet.',
      },
      {
        title: 'Wat we tellen',
        items: [
          'Hoe vaak een pagina is geopend',
          'Via welke bekende site iemand binnenkwam, zoals LinkedIn of Google. Elke andere heet bij ons “een andere site”',
          'Hoe vaak iemand op een pagina de tekening gebruikte, werk weggaf, de film startte, de demo opende of de app downloadde',
        ],
        text: 'Dit zijn losse totalen per dag, om te zien of de site doet wat hij moet doen. We bewaren niets waaraan we je kunnen herkennen en leggen geen verband tussen de pagina’s die je opent. Vraagt je browser om je niet te volgen, met Global Privacy Control of Do Not Track, dan tellen we je niet mee.',
      },
      {
        title: 'Grondslag',
        text: 'Je toestemming, die je geeft door het formulier te versturen (artikel 6, lid 1, onder a AVG). Je kunt die altijd intrekken. Intrekken maakt eerder gebruik niet onrechtmatig. Voor het tellen is het ons gerechtvaardigd belang om te weten of de site werkt (artikel 6, lid 1, onder f AVG).',
      },
      {
        title: 'Hoe lang we het bewaren',
        text: 'Tot je je afmeldt, en hooguit 24 maanden na je laatste aanmelding. De totalen per dag bewaren we ook hooguit 24 maanden. Elke dag draait een taak die verwijdert wat ouder is.',
      },
      {
        title: 'Wie het voor ons verwerkt',
        text: 'Deze site en het formulier draaien op Cloudflare, dat optreedt als onze verwerker. Je aanmelding en de totalen staan in een Cloudflare D1-database die beperkt is tot de EU-jurisdictie. De code die ze ontvangt, kan in elk datacenter van Cloudflare draaien, en zoals bij elke website ziet Cloudflare je IP-adres om de pagina te leveren. Wij bewaren dat adres niet, en het loggen van verzoeken staat voor die code uit.',
      },
      {
        title: 'Je rechten',
        text: 'Je kunt vragen om je gegevens in te zien, te verbeteren of te verwijderen, om het gebruik te beperken of er bezwaar tegen te maken, en om ze in een overdraagbare vorm te krijgen. Mail naar privacy@unfoldhq.dev; je krijgt binnen een maand antwoord. Je kunt ook een klacht indienen bij de Autoriteit Persoonsgegevens.',
      },
      {
        title: 'Afmelden',
        text: 'Mail naar privacy@unfoldhq.dev vanaf het adres waarmee je je aanmeldde, dan verwijderen we het. Je kunt je later altijd opnieuw aanmelden.',
      },
      {
        title: 'Op je eigen apparaat',
        text: 'Wissel je tussen het lichte en donkere thema, dan onthoudt je browser die keuze in zijn lokale opslag. De demo onthoudt daar ook je instellingen. Dat blijft op je apparaat en wordt nooit naar ons gestuurd.',
      },
    ],
  },
  footer: {
    site: 'Unfold',
    code: 'De code',
    small: 'Kleine lettertjes',
    license: 'Apache-2.0-licentie',
    fontLicense: 'Licentie van het lettertype Archivo',
    privacy: 'Privacy',
    origin: 'Gemaakt in Nederland.',
    current: 'Deze site toont Unfold {version}, uitgebracht op {date}.',
  },
  notFound: {
    title: 'Hier staat geen pagina',
    text: 'Deze site heeft {count} pagina’s, en dit adres is er geen van. De link is misschien oud, of er zit een typefout in.',
    figure: 'Een veld van blokjes, een voor elke pagina, met een lege plek waar deze zou staan.',
    links: 'Wat zocht je?',
  },
};
