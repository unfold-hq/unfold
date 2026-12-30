import type { Dictionary } from './en.ts';

export const nl: Dictionary = {
  meta: {
    homeTitle: 'Unfold: van taak naar pull request',
    homeDescription:
      'Geef Unfold een taak en AI-agents bouwen, testen en beoordelen hem. Jij krijgt een pull request om te lezen en grijpt in als een agent vastloopt. Open source, op je eigen servers.',
    privacyTitle: 'Privacyverklaring',
    privacyDescription:
      'Wat het aanmeldformulier van Unfold bewaart, waarom, hoe lang en hoe je je afmeldt.',
    thanksTitle: 'Je staat op de lijst',
    thanksDescription: 'Je aanmelding voor nieuws over Unfold is opgeslagen.',
    problemTitle: 'Je aanmelding is niet opgeslagen',
    problemDescription: 'Het aanmeldformulier kon je gegevens niet opslaan.',
    notFoundTitle: 'Pagina niet gevonden',
    notFoundDescription: 'Deze pagina bestaat niet.',
    shareTitle: 'Van taak naar pull request',
    shareText:
      'AI-agents doen het werk binnen een budget dat jij vooraf bepaalt. Jij beoordeelt de wijziging.',
    ogImageAlt: 'Unfold: van taak naar pull request',
    articlesTitle: 'Blog',
    articlesDescription:
      'Wat we leerden toen we Unfold met AI-agents bouwden: problemen die we oplosten, cijfers die we maten en wat er volgens ons aankomt.',
    changesTitle: 'Nieuw in Unfold',
    changesDescription: 'Alles wat er pas bij Unfold is gekomen, uit de releasenotes.',
  },
  nav: {
    film: 'Wat het doet',
    changes: 'Nieuw',
    blog: 'Blog',
    docs: 'Documentatie',
    source: 'GitHub',
    cta: 'Probeer het nu',
    menu: 'Menu',
  },
  a11y: {
    skipLink: 'Direct naar de inhoud',
    mainNav: 'Hoofdnavigatie',
    homeLink: 'Unfold, startpagina',
    themeToggle: 'Donker thema',
    switchLocale: 'Read this page in English',
  },
  hero: {
    title: 'Van taak naar pull request',
    lede: 'Geef Unfold een taak uit je tracker. AI-agents bouwen, testen en beoordelen hem, en jij krijgt een pull request om te lezen. Loopt een agent vast of gaat hij de verkeerde kant op, dan grijp je in.',
    try: 'Probeer het nu',
    tryNote: 'Eén minuut in je browser. Zonder account, zonder iets te installeren.',
    signup: 'Houd me op de hoogte',
    status: 'Open source. Draait op je eigen servers. Nog experimenteel.',
  },
  film: {
    title: 'Zo werkt het',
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
        text: 'Je begint bij het probleem en de oplossing. Daarna de riskante delen: een test die verdween, een prijs die veranderde, code over geld.',
      },
      results: {
        title: 'Zie wie het het beste doet',
        text: 'Vergelijk je agents per stap: hoe vaak ze het in één keer goed doen, hoe lang ze erover doen en wat ze kosten.',
      },
    },
  },
  try: {
    title: 'Probeer het zelf',
    browser: {
      title: 'In je browser',
      text: 'Geef een verzonnen taak weg, beantwoord één vraag en beslis over het resultaat. Het duurt ongeveer een minuut.',
      action: 'Begin',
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
      anyProgram: 'je eigen agent',
      agentPlugin: 'Copilot, Cursor en Kiro',
      mcpApps: 'Claude en ChatGPT',
      acpEditors: 'JetBrains, Zed en Neovim',
    },
  },
  changes: {
    title: 'Nieuw',
    intro: 'Rechtstreeks uit de releasenotes van Unfold, die in het Engels zijn.',
    all: 'Bekijk alles wat nieuw is',
    release: 'Release',
    older: 'Oudere releases staan op GitHub',
  },
  blog: {
    latest: 'Uit het blog',
    all: 'Alle berichten',
  },
  articles: {
    kicker: 'Blog',
    title: 'Blog',
    intro:
      'Wat we leerden toen we Unfold met AI-agents bouwden. Problemen waar we even op zaten, cijfers die we zelf maten, en wat er volgens ons aankomt.',
    updated: 'bijgewerkt op',
  },
  signup: {
    title: 'Wil je het op je eigen werk gebruiken?',
    lead: 'Laat je e-mailadres achter, dan mailen we je over hoe je Unfold op je eigen werk probeert.',
    email: 'E-mailadres',
    interest: 'Wat zou je als eerste aan een agent geven?',
    optional: 'mag leeg',
    honeypot: 'Laat dit veld leeg',
    submit: 'Houd me op de hoogte',
    sending: 'Versturen…',
    consent: 'We gebruiken je adres alleen om je over Unfold te mailen. Je kunt altijd stoppen.',
    consentLink: 'Privacyverklaring',
    githubText: 'Liever met je GitHub-account?',
    github: 'Begin een gesprek',
    success: 'Bedankt, je staat op de lijst.',
    successText: 'Wil je later weer van de lijst af, mail dan naar',
    errors: {
      invalid_email: 'Controleer het e-mailadres; het lijkt niet compleet.',
      unavailable: 'Opslaan lukte niet aan onze kant. Probeer het later opnieuw, of mail naar',
      network: 'De server is niet bereikbaar. Controleer je verbinding en probeer het opnieuw.',
    },
  },
  thanks: {
    title: 'Je staat op de lijst',
    text: 'Bedankt voor je aanmelding. We mailen als er iets voor je te proberen is.',
    withdraw: 'Toch liever niet? Mail naar',
    home: 'Terug naar de startpagina',
  },
  problem: {
    title: 'Je aanmelding is niet opgeslagen',
    text: 'Controleer of het e-mailadres compleet is. Probeer het daarna opnieuw.',
    retry: 'Terug naar het formulier',
    contact: 'Lukt het steeds niet, mail dan naar',
  },
  privacy: {
    title: 'Privacyverklaring',
    version: 'Versie van 30 december 2026',
    intro:
      'Deze verklaring gaat over het aanmeldformulier op deze site. De site plaatst geen cookies en gebruikt geen analytics of trackers.',
    sections: [
      {
        title: 'Wie is verantwoordelijk',
        text: 'WebGrip, de onderneming van Ryan Grippeling in Enschede, is de verwerkingsverantwoordelijke. KvK-nummer 75281120. Contact: privacy@unfoldhq.dev.',
      },
      {
        title: 'Wat we bewaren',
        text: 'Je e-mailadres, je antwoord op de vraag wat je als eerste aan een agent zou geven als je dat invulde, de taal van de pagina die je gebruikte, de versie van deze verklaring waarmee je instemde en wanneer je je aanmeldde. We bewaren je IP-adres niet, en ook niets over je browser of apparaat.',
      },
      {
        title: 'Waarvoor',
        text: 'Om je over Unfold te mailen: wat er nieuw is, wanneer er iets voor je te proberen is, en of je wilt meedenken. We gebruiken je adres nergens anders voor, en we verkopen of delen het niet.',
      },
      {
        title: 'Grondslag',
        text: 'Je toestemming, die je geeft door het formulier te versturen (artikel 6, lid 1, onder a AVG). Je kunt die altijd intrekken. Intrekken maakt eerder gebruik niet onrechtmatig.',
      },
      {
        title: 'Hoe lang we het bewaren',
        text: 'Tot je je afmeldt, en hooguit 24 maanden na je laatste aanmelding. Elke dag draait een taak die oudere aanmeldingen verwijdert.',
      },
      {
        title: 'Wie het voor ons verwerkt',
        text: 'Deze site en het formulier draaien op Cloudflare, dat optreedt als onze verwerker. Je aanmelding wordt opgeslagen in een Cloudflare D1-database die beperkt is tot de EU-jurisdictie. De code die het formulier ontvangt, kan in elk datacenter van Cloudflare draaien, en zoals bij elke website ziet Cloudflare je IP-adres om de pagina te leveren. Het formulier bewaart dat adres niet, en het loggen van verzoeken staat voor het formulier uit.',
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
        text: 'Wissel je tussen het lichte en donkere thema, dan onthoudt je browser die keuze in zijn lokale opslag. Die keuze blijft op je apparaat en wordt nooit naar ons gestuurd.',
      },
    ],
  },
  footer: {
    summary: 'Unfold brengt werk van taak naar pull request.',
    source: 'GitHub',
    docs: 'Documentatie',
    license: 'Apache-2.0-licentie',
    fontLicense: 'Licentie van het lettertype Archivo',
    privacy: 'Privacy',
    origin: 'Gemaakt in Nederland.',
    current: 'Toont Unfold {version} van {date}.',
  },
  notFound: {
    title: 'Deze pagina bestaat niet',
    text: 'De link is misschien verouderd, of er zit een typefout in het adres.',
    home: 'Naar de startpagina',
  },
};
