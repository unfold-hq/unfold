---
type: reference
audience: [owner, operator]
owner: unfold
last_verified: 2026-12-30
verified_by: "data inventory read against apps/unfold/src/cards/{assemble,facts,timeline}.ts and Ploeg's delivery facts contract on 2026-12-30; legal references taken from the 2026-10-01 gamification evidence record, not checked by a lawyer; nothing was run"
---

# Works council and DPIA pack

> **Not legal advice.** This pack is a starting point that an employer adapts and reviews with its own counsel, data protection officer and works council. It summarises Dutch and EU rules as the research understood them on 2026-10-01. Unfold's authors are not lawyers, and nothing here guarantees that a deployment is lawful.

This pack helps an employer that runs Unfold consult its works council (*ondernemingsraad*, OR) and carry out a data protection impact assessment (DPIA). It covers what Unfold and Ploeg record about people while they review and merge agents' work, and the [delivery figures](../concepts/delivery-figures.md) made from it. The legal sources are in the [gamification evidence record](../research/2026-10-01-run-cards-gamification-evidence-and-law.md).

## Why an employer needs this

* **Works council consent.** Article 27(1)(l) of the Dutch Works Councils Act (WOR) gives the OR a consent right over arrangements for facilities "aimed at or suitable for" observing or checking the attendance, behaviour or performance of staff ([WOR](https://wetten.overheid.nl/BWBR0002747/)). *Suitable for* means the intent does not matter: a system that names people beside the record of their work can qualify. Article 27(1)(k) covers the processing of personal data.
* **Size thresholds.** An OR is mandatory from 50 employees. From 10 to 49, staff can ask for a staff representation (*personeelsvertegenwoordiging*, PVT) with narrower rights. **The GDPR applies whatever the size.**
* **A DPIA.** The Dutch Data Protection Authority (Autoriteit Persoonsgegevens, AP) lists monitoring of employees as an activity that needs a DPIA ([AP: controle van werknemers](https://autoriteitpersoonsgegevens.nl/nl/onderwerpen/werk-uitkering/controle-van-personeel), [AP: DPIA](https://www.autoriteitpersoonsgegevens.nl/nl/zelf-doen/data-protection-impact-assessment-dpia)).

## Data inventory

| Data | Example | Source | Person-linked |
| --- | --- | --- | --- |
| Login of whoever merged a pull request | `j.devries` | forge | yes |
| Login, verdict and time of each review | `a.bakker`, approved, 14:02 | forge | yes |
| Steward, with how it was chosen | `j.devries`, `merged_by` | derived from the two rows above | yes |
| Pull request conversation: login, kind and time of each comment, review, push and draft change, without any text | `a.bakker`, comment, 10:12 | forge | yes |
| Pull request opening time and author login | opened 09:00 by an agent's account | forge | yes |
| What a person did in Unfold: approve, reject, stop, retry, message | `j.devries`, approved, 14:05 | Unfold's log of actions | yes |
| Merge and deploy times | merged 1 October, in production 3 October | forge, deploy endpoint | via the change |
| Cost, tokens, size of the change, results of the checks | US$ 0.58, +214/−38, passed | Ploeg, forge | via the change |
| Status moves of the ticket, with the time of each and no name | Doing 09:00, In test 14:00 | tracker | via the change |
| Flow figures: lead and cycle time, blocked time, time to first feedback, merge to production | cycle time 27 h | derived from the rows above | via the change |

Data about a change becomes personal data once the change names a Steward. Treat it so in the DPIA. Ploeg keeps the text of review comments that an agent has to act on; the [guide on leaving Unfold](../../apps/unfold/docs/operations/leaving-unfold.md) says what an export holds.

## Purposes

1. Let people hand over, follow, review and accept agents' work.
2. Show a team what a change cost, how long it took and since when it is live.
3. Give clients team-level evidence of delivered work.
4. Operate and secure Unfold.

**Not purposes**, and excluded in writing: performance appraisal, pay, promotion, discipline, ranking people, and assigning work by a person's track record.

## Legal basis

* **Legitimate interest, not consent.** Employees can rarely give free consent to their employer ([EDPB Guidelines 05/2020](https://www.edpb.europa.eu/system/files/documents/files/file1/edpb_guidelines_202005_consent_en.pdf)). The likely basis is the employer's legitimate interest (GDPR article 6(1)(f)), after a written balancing test.
* **Avoid profiling by design.** Evaluating "performance at work" is profiling (GDPR article 4(4)). Unfold adds no figure up per person. A configuration or report that does so changes this analysis.
* **Inform staff before you start** (GDPR articles 13 and 14), with the purposes, the basis, who sees what, retention and their rights.
* **Rights.** A person can get their data (article 15), correct a wrong role (article 16) and object (article 21).

## Who sees what

| What | The person | Their team | Their manager | A client |
| --- | --- | --- | --- | --- |
| One Work Item with its figures, reviewers and Steward | yes | yes | yes, as a team member, change by change | no |
| Figures of a Team under Insights | yes | yes | yes | no |
| Figures added up per person | none exist | none exist | none exist | none exist |
| The log of actions in Unfold | administrators | administrators | administrators | no |

## Retention

Ploeg keeps the logins of mergers and reviewers with no retention limit. Until retention is built, an employer has to document and run its own deletion, or accept the gap in its DPIA. A sensible agreement: replace a name by a pseudonym 12 months after the release, or when the person leaves, whichever comes first.

## The "not for appraisal" clause

Put this, or your counsel's version, in the staff notice and the works council agreement.

> **English.** The data Unfold records describes changes to software, not the people who made them. [Employer] does not use it, or anything derived from it, in performance reviews, appraisal, pay, promotion, discipline, dismissal or the allocation of work to individuals. [Employer] will not configure, export or report it as per-person totals or rankings.

> **Nederlands.** De gegevens in Unfold beschrijven wijzigingen in software, niet de mensen die ze maakten. [Werkgever] gebruikt deze gegevens, en alles wat daaruit is afgeleid, niet bij functionerings- of beoordelingsgesprekken, beloning, promotie, disciplinaire maatregelen, ontslag of het toewijzen van werk aan personen. [Werkgever] maakt er geen totalen of ranglijsten per persoon van.

## Sample consent request

Adapt the bracketed parts, and attach the table of who sees what and your DPIA.

### Nederlands

**Verzoek om instemming: Unfold**

Aan: de ondernemingsraad van [organisatie]
Van: [naam bestuurder]
Datum: [datum]

Beste leden van de ondernemingsraad,

We willen Unfold gebruiken. AI-agents bereiden daarin pull requests voor, en onze ontwikkelaars beoordelen ze. Unfold legt vast wie een wijziging beoordeelde en samenvoegde, en wanneer. Dat kan geschikt zijn om gedrag of prestaties van medewerkers waar te nemen. Daarom vragen we jullie instemming op grond van artikel 27 lid 1 onder k en l van de Wet op de ondernemingsraden.

**Welke gegevens over medewerkers gebruikt Unfold?**

* je gebruikersnaam in Git als je een pull request beoordeelt, erop reageert of hem samenvoegt;
* de tijdstippen daarvan;
* wat je in Unfold zelf doet, zoals werk goedkeuren of stoppen.

**Wie ziet wat?**

* Je team ziet per ticket wie beoordeelde en samenvoegde, wat het kostte en hoelang het duurde.
* Leidinggevenden zien geen cijfers per persoon.
* Klanten zien nooit namen.

**Wat doen we niet?**

* We maken geen ranglijsten en tellen niets op per persoon.
* We gebruiken de gegevens nooit bij beoordeling, beloning, promotie, disciplinaire maatregelen of het verdelen van werk. Die afspraak leggen we vast (zie bijlage).

**Hoelang bewaren we de gegevens?**
[Na 12 maanden, of als je uit dienst gaat, vervangen we je naam door een pseudoniem.]

**Hoe proberen we het uit?**
We starten met een proef van ten minste 10 weken bij [team]. Daarna bespreken we de resultaten met jullie, voordat we Unfold breder invoeren.

**Wat vragen we van jullie?**
We vragen jullie instemming met deze regeling, graag binnen [aantal] weken. We lichten het voorstel graag toe in een overlegvergadering. Bijlagen: het overzicht van wie wat ziet, de afspraak "niet voor beoordeling" en de DPIA.

Met vriendelijke groet,
[naam, functie]

### English

**Request for consent: Unfold**

To: the works council of [organisation]
From: [name of the director]
Date: [date]

Dear members of the works council,

We want to use Unfold, where AI agents prepare pull requests that our developers review. Unfold records who reviewed and merged a change, and when. That may be suitable for observing the behaviour or performance of employees, so we ask for your consent under article 27(1)(k) and (l) of the Works Councils Act.

**Which data about employees does it use?**

* your Git username when you review, answer or merge a pull request;
* the times of those actions;
* what you do in Unfold itself, such as approving or stopping work.

**Who sees what?**

* Your team sees, per ticket, who reviewed and merged, what it cost and how long it took.
* Managers see no figures per person.
* Clients never see names.

**What we will not do**

* We make no rankings and add nothing up per person.
* We never use the data in appraisal, pay, promotion, discipline or the allocation of work. We put that in writing (see the attachment).

**How long do we keep the data?**
[After 12 months, or when you leave, we replace your name with a pseudonym.]

**How will we try it?**
We start with a trial of at least 10 weeks in [team]. After it we discuss the results with you before we use Unfold more widely.

**What we ask of you**
We ask for your consent to this arrangement, if possible within [number] weeks. We are happy to explain the proposal in a consultation meeting. Attachments: the overview of who sees what, the "not for appraisal" agreement and the DPIA.

Kind regards,
[name, role]

## DPIA outline

A DPIA under GDPR article 35(7) needs at least the first four parts below; the fifth records the decision. The AP's [DPIA page](https://www.autoriteitpersoonsgegevens.nl/nl/zelf-doen/data-protection-impact-assessment-dpia) gives more detail.

1. **The processing.** The data inventory above, the flows from forge and tracker to Ploeg and from Ploeg to Unfold, where Unfold runs, who administers it, and which model providers and other processors are involved.
2. **Purposes and legal basis.** The purposes and what is not a purpose, the balancing test, and the works council's consent with its date.
3. **Necessity and proportionality.** Which names could be left out, why each remaining one is needed, how staff are told, and how a person uses their rights.
4. **Risks and measures.** Rate each risk before and after its measures.
5. **Sign-off.** The data protection officer's advice, the decision and a review date.

| Risk | Measures |
| --- | --- |
| The data drifts into appraisal | The "not for appraisal" clause; no totals per person; works council oversight |
| Waiting or blocked time is read as one person's slowness | No name stored with status moves; flow is shown per change only |
| Clients put pressure on named staff | Clients see no names |
| Long histories with names become files on people | Pseudonymisation after 12 months and on leaving |
| Someone changes the configuration to show figures per person | Change control on configuration; such a change needs a new DPIA and consent |

## EU AI Act

* **AI that evaluates people at work is high-risk.** Annex III point 4(b) lists AI systems intended "to monitor and evaluate the performance and behaviour of persons" in work relationships ([Annex III](https://artificialintelligenceact.eu/annex/3/)), and a system that profiles natural persons is always high-risk ([article 6](https://artificialintelligenceact.eu/article/6/)).
* **Unfold's agents write and review code, and no model scores a person.** The figures are sums of recorded facts about a change. An employer that adds totals per person, or uses the figures to allocate work, would change that.
* **Timing.** The high-risk obligations were reported to move to 2 December 2027 by the Digital Omnibus ([Gibson Dunn](https://www.gibsondunn.com/eu-ai-act-omnibus-agreement-postponed-high-risk-deadlines-and-other-key-changes/)). Check the Official Journal.

## Before you rely on this pack

Review these points with counsel:

* whether your collective agreement already regulates monitoring, which would change the consent route (WOR article 27(3));
* whether a PVT or no representation applies at your size, and what you owe staff directly in that case;
* the wording of the balancing test and the staff notice;
* whether your retention meets storage limitation;
* the current state of the AI Act and of any Dutch guidance on employee monitoring.
