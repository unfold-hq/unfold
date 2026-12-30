import { escape } from './dom.js';

const words = {
  nl: {
    locale: 'nl-NL', summary: 'Samenvatting', price: 'Wat het kost', expect: 'Wat wij verwachten', to: 'tot', without: 'exclusief btw', and: 'en',
    fixed: includes => `Eén bedrag voor wat in dit document staat${includes ? `, inclusief ${includes}` : ''}. Wat hierin staat, bouwen we. Wat er niet in staat, is een volgende fase.`,
    range: 'Dit is een bandbreedte, omdat een paar vragen het bedrag nog kunnen veranderen. Met jullie antwoorden wordt het één bedrag.',
    buys: 'Wat je krijgt', screens: count => count === 1 ? '1 scherm' : `${count} schermen`, unseen: 'En daaronder: wat je niet als scherm ziet, maar wel krijgt', unseenMost: 'En daaronder, waar het meeste werk zit: wat je niet als scherm ziet, maar wel krijgt',
    later: 'Wat we bewust later doen', extra: 'extra', asked: 'Kwam er in het gesprek bij.', what: 'Onderdeel', why: 'Waarom niet nu', now: 'Wat je nu wel krijgt', out: 'Niet inbegrepen', assumes: 'Waar we van uitgaan', open: 'Wat we van jullie nodig hebben', answers: 'Een antwoord op deze vragen:', access: system => `Toegang tot ${system}, en iemand die vragen daarover kan beantwoorden.`, late: 'Duurt een antwoord of toegang langer, dan kan de datum opschuiven.', by: 'Van',
    beside: 'Wat er daarnaast bij komt', once: 'Eenmalig', monthly: 'Per maand', sprint: count => count === 1 ? '1 sprint' : `${count} sprints`, of: 'van',
    ready: 'Klaar op', done: 'Klaar', within: weeks => `binnen ${weeks}`, start: 'met een start op', week: 'week', weeks: 'weken', waits: 'Het bedrag volgt zodra de vragen hieronder beantwoord zijn.', nothing: 'Er is nog niets gekozen.',
    earned: 'Terugverdiend in', month: 'maand', months: 'maanden', basis: 'met wat jullie zelf noemden als opbrengst per jaar', ask: 'Wat vinden jullie daarvan?',
    contract: {
      whole: includes => `Hieronder staat alles wat voor het vaste bedrag wordt gemaakt${includes ? `, inclusief ${includes}` : ''}. Wat er niet staat, hoort er niet bij.`,
      named: people => `Namen in deze tekst staan voor een rol: ${people}.`,
      delivers: 'Wat wordt opgeleverd', beside: 'Komt los van het vaste bedrag', out: 'Niet inbegrepen', later: 'Bewust niet in deze opdracht', instead: 'In plaats daarvan', assumes: 'Uitgangspunten', answers: 'Het bedrag gaat uit van deze antwoorden:', needs: 'Wat de klant daarvoor levert', open: 'Nog te beantwoorden door de klant', late: 'Komt een antwoord of toegang later, dan kan het werk langer duren.',
    },
  },
  en: {
    locale: 'en-IE', summary: 'Summary', price: 'What it costs', expect: 'What we expect', to: 'to', without: 'excluding VAT', and: 'and',
    fixed: includes => `One amount for what is in this document${includes ? `, including ${includes}` : ''}. What is in it, we build. What is not in it is a next phase.`,
    range: 'This is a range, because a few questions can still change the amount. With your answers it becomes one amount.',
    buys: 'What you get', screens: count => count === 1 ? '1 screen' : `${count} screens`, unseen: 'And underneath: what no screen shows, but you do get', unseenMost: 'And underneath, where most of the work is: what no screen shows, but you do get',
    later: 'What we leave for later on purpose', extra: 'extra', asked: 'It came up in our talks.', what: 'Part', why: 'Why not now', now: 'What you do get now', out: 'Not included', assumes: 'What we go by', open: 'What we need from you', answers: 'An answer to these questions:', access: system => `Access to ${system}, and somebody who can answer questions about it.`, late: 'When an answer or access takes longer, the date can move.', by: 'By',
    beside: 'What comes beside it', once: 'Once', monthly: 'Every month', sprint: count => count === 1 ? '1 sprint' : `${count} sprints`, of: 'of',
    ready: 'Done by', done: 'Done', within: weeks => `within ${weeks}`, start: 'starting on', week: 'week', weeks: 'weeks', waits: 'The amount follows once the questions below are answered.', nothing: 'Nothing is chosen yet.',
    earned: 'Earned back in', month: 'month', months: 'months', basis: 'from what you said it brings in per year', ask: 'What do you think?',
    contract: {
      whole: includes => `Below is everything that is made for the fixed amount${includes ? `, including ${includes}` : ''}. What is not listed is not part of it.`,
      named: people => `Names in this text stand for a part in the work: ${people}.`,
      delivers: 'What is delivered', beside: 'Comes on top of the fixed amount', out: 'Not included', later: 'Left out of this work on purpose', instead: 'Instead', assumes: 'Assumptions', answers: 'The amount is based on these answers:', needs: 'What the client provides for it', open: 'Still to be answered by the client', late: 'When an answer or access comes later, the work can take longer.',
    },
  },
};

/** Screens that give the same stand on one line, so that a sentence is read once. */
const together = (screens, say) => [...Map.groupBy(screens, screen => screen.gives.join(' '))].map(([gives, same]) => {
  const names = same.map(screen => screen.name), last = names.pop();
  return { gives, name: names.length ? `${names.join(', ')} ${say.and} ${last}` : last };
});

/** The same proposal in the client's language, so the page and the text to copy cannot say something different. */
function proposal(offer, payback, language) {
  const say = words[language] ?? words.en, { locale } = say, { amountCents, parts, weeks, sprints, startOn, endsOn } = offer;
  const money = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }), exact = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR', trailingZeroDisplay: 'stripIfInteger' }), dates = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const day = date => dates.format(new Date(date)), count = (number, one, many) => `${number} ${number === 1 ? one : many}`, lower = text => text.charAt(0).toLowerCase() + text.slice(1);
  const one = amountCents && amountCents.low === amountCents.high, includes = offer.includes.map(lower), last = includes.pop(), included = last ? `${includes.length ? `${includes.join(', ')} ${say.and} ` : ''}${last}` : '';
  const screens = parts.reduce((total, part) => total + part.screens.length, 0), span = weeks ? count(weeks, say.week, say.weeks) : '';
  const inSprints = sprints ? `${say.sprint(sprints.count)} ${say.of} ${count(sprints.weeks, say.week, say.weeks)}` : '';
  return {
    say, included, language: words[language] ? language : 'en', madeBy: [offer.from ? `${say.by} ${offer.from}` : '', dates.format(new Date())].filter(Boolean).join(', '),
    amount: !amountCents ? '' : one ? money.format(amountCents.low / 100) : `${money.format(amountCents.low / 100)} ${say.to} ${money.format(amountCents.high / 100)}`,
    amountLabel: one ? say.price : say.expect, noAmount: offer.open.length ? say.waits : say.nothing,
    terms: one ? say.fixed(included) : say.range,
    time: endsOn ? day(endsOn) : span && say.within(span), timeLabel: endsOn ? say.ready : say.done, timeNote: [endsOn && startOn ? `${say.within(span)}, ${say.start} ${day(startOn)}` : '', inSprints].filter(Boolean).join(', '),
    beside: [[say.once, offer.once], [say.monthly, offer.monthly]].filter(([, posts]) => posts.length).map(([title, posts]) => [title, posts.map(post => [post.name, exact.format(post.cents / 100)])]),
    earned: payback ? `${say.earned} ${payback.soonest === payback.latest ? '' : `${payback.soonest} ${say.to} `}${count(payback.latest, say.month, say.months)}, ${say.basis}.` : '',
    buys: screens ? `${say.buys}: ${say.screens(screens)}` : say.buys, unseen: offer.mostUnseen ? say.unseenMost : say.unseen,
    reason: ({ why, askedFor }) => why || (askedFor ? say.asked : ''),
    extra: ({ cents }) => `${money.format(cents / 100)} ${say.extra}`,
    when: ({ from, to }) => from ? `${say.week} ${from === to ? from : `${from} ${say.to} ${to}`}` : '',
  };
}

/** What the client reads, as a document that prints on its own: a summary, the amount and the date, what they get, what comes later and what we need from them. */
export function clientSide(offer, payback, language) {
  const { say, language: lang, amount, amountLabel, noAmount, terms, time, timeLabel, timeNote, earned, madeBy, beside, buys, unseen, when, extra, reason } = proposal(offer, payback, language);
  const list = entries => `<ul>${entries.map(entry => `<li>${entry}</li>`).join('')}</ul>`;
  const partOf = part => `<li><header><h3>${escape(part.title)}</h3>${part.from ? `<span class="meta">${escape(when(part))}</span>` : ''}</header><p>${escape(part.outcome)}</p>${part.screens.length ? `<ul class="client-proposal-screens">${together(part.screens, say).map(screen => `<li><strong>${escape(screen.name)}</strong><span>${escape(screen.gives)}</span></li>`).join('')}</ul>` : ''}</li>`;
  const named = entry => `${escape(entry.what)}${entry.cents ? `<span class="client-proposal-extra">${escape(extra(entry))}</span>` : ''}`;
  const reasons = offer.postponed.some(entry => reason(entry)), now = offer.postponed.some(entry => entry.instead);
  const chapters = [
    [say.summary, offer.purpose || offer.core.length ? `${offer.purpose ? `<p>${escape(offer.purpose)}</p>` : ''}${offer.core.length ? list(offer.core.map(escape)) : ''}` : ''],
    [buys, offer.parts.length ? `<ul class="client-proposal-parts">${offer.parts.map(partOf).join('')}</ul>${offer.unseen.length ? `<div class="client-proposal-unseen"><h3>${escape(unseen)}</h3>${list(offer.unseen.map(escape))}</div>` : ''}` : ''],
    [say.beside, beside.length ? `<table><tbody>${beside.flatMap(([title, posts]) => posts.map(([name, cost]) => `<tr><th scope="row">${escape(name)}</th><td>${escape(cost)}</td><td>${title}</td></tr>`)).join('')}</tbody></table><p class="meta">${say.without}</p>` : ''],
    [say.later, offer.postponed.length ? reasons || now ? `<table${now ? ' class="client-proposal-later"' : ''}><thead><tr><th scope="col">${say.what}</th><th scope="col">${say.why}</th>${now ? `<th scope="col">${say.now}</th>` : ''}</tr></thead><tbody>${offer.postponed.map(entry => `<tr><th scope="row">${named(entry)}</th><td>${escape(reason(entry))}</td>${now ? `<td>${entry.instead ? `<span class="client-proposal-now">${say.now}</span>${escape(entry.instead)}` : ''}</td>` : ''}</tr>`).join('')}</tbody></table>` : list(offer.postponed.map(named)) : ''],
    [say.out, offer.excludes.length ? list(offer.excludes.map(escape)) : ''],
    [say.assumes, offer.assumes.length ? `<ul class="client-proposal-agreed">${offer.assumes.map(entry => `<li>${escape(entry.answer)}<span>${escape(entry.ask)}</span></li>`).join('')}</ul>` : ''],
    [say.open, offer.open.length || offer.systems.length ? `${offer.systems.length ? list(offer.systems.map(system => escape(say.access(system)))) : ''}${offer.open.length ? `<p>${say.answers}</p>${list(offer.open.map(escape))}` : ''}<p>${say.late}</p>` : ''],
  ].filter(([, body]) => body);
  const figures = `<div class="client-proposal-amount"><div class="client-proposal-figures"><div><p class="overline">${escape(amountLabel)}</p><p class="client-proposal-figure">${escape(amount || noAmount)}</p>${amount ? `<p>${say.without}</p>` : ''}</div>${time ? `<div><p class="overline">${timeLabel}</p><p class="client-proposal-figure">${escape(time)}</p>${timeNote ? `<p>${escape(timeNote)}</p>` : ''}</div>` : ''}</div>${amount ? `<p>${escape(terms)}</p>` : ''}${earned ? `<p>${escape(earned)}</p>` : ''}</div>`;
  const chapter = ([title, body], index) => `<section><h2><span class="client-proposal-number" aria-hidden="true">${index + 1}</span>${escape(title)}</h2>${body}</section>`;
  const [first, ...rest] = chapters.map(chapter), opens = chapters[0]?.[0] === say.summary;
  return `<article class="client-proposal" lang="${escape(lang)}"><header><h1>${escape(offer.client || offer.name)}</h1><p>${escape(madeBy)}</p></header>${opens ? `${first}${figures}` : `${figures}${first ?? ''}`}${rest.join('')}</article>`;
}

/** The client's side as a text to send. */
export function offerText(offer, payback, language) {
  const { say, amount, amountLabel, noAmount, terms, time, timeLabel, timeNote, earned, madeBy, beside, buys, unseen, extra, reason } = proposal(offer, payback, language);
  const list = (title, entries) => entries.length ? `${title}:\n${entries.map(entry => `- ${entry}`).join('\n')}` : '';
  return `${[
    offer.client || offer.name, madeBy, offer.purpose, amount ? `${amountLabel}: ${amount} ${say.without}. ${terms}` : noAmount, time ? `${timeLabel}: ${time}${timeNote ? `, ${timeNote}` : ''}.` : '', earned,
    list(buys, offer.parts.flatMap(part => [`${part.title}: ${part.outcome}`, ...together(part.screens, say).map(screen => `  ${screen.name}: ${screen.gives}`)])), list(unseen, offer.unseen),
    list(say.beside, beside.flatMap(([title, posts]) => posts.map(([name, cost]) => `${name}: ${cost}, ${title.toLowerCase()}`))), list(say.later, offer.postponed.map(({ what, instead, cents, ...entry }) => `${cents ? `${what} (${extra({ cents })})` : what}${reason(entry) ? `: ${reason(entry)}` : ''}${instead ? ` (${say.now}: ${instead})` : ''}`)), list(say.out, offer.excludes), list(say.assumes, offer.assumes.map(entry => `${entry.answer} (${entry.ask})`)), list(say.open, [...offer.systems.map(say.access), ...offer.open]), offer.systems.length || offer.open.length ? say.late : '', amount ? say.ask : '',
  ].filter(Boolean).join('\n\n')}\n`;
}

const flat = text => text.replace(/\s+/g, ' ').trim().replace(/[\\`*<]/g, '\\$&');

/** What the work holds, as Markdown for a contract. Under each result stands what is made for it, not what the client gains with it, because an agency answers for whatever a contract promises. It names no amount for the work and no dates, because the contract has fields of its own for those, and two of them could differ. */
export function scopeText(offer, language) {
  const { say, included, beside } = proposal(offer, null, language), { contract } = say;
  const list = (title, entries, before) => entries.length ? `**${title}**\n\n${before ? `${before}\n\n` : ''}${entries.map(entry => `- ${entry}`).join('\n')}` : '';
  const under = (entry, details) => [entry, ...details.map(detail => `  - ${flat(detail)}`)].join('\n');
  const part = ({ title, outcome, work }) => under(`**${flat(title).replace(/[.:]?$/, '.')}** ${flat(outcome)}`, work);
  return `${[
    contract.whole(included), offer.named ? contract.named(offer.named.map(({ who, part }) => `${flat(who)} (${flat(part)})`).join(', ')) : '', list(contract.delivers, offer.parts.map(part)),
    list(contract.beside, beside.flatMap(([when, posts]) => posts.map(([name, cost]) => `${flat(name)}: ${cost} ${when.toLowerCase()}`))), list(contract.out, offer.excludes.map(flat)),
    list(contract.later, offer.postponed.map(({ what, instead }) => `${flat(what)}${instead ? `. ${contract.instead}: ${flat(instead)}` : ''}`)), list(contract.assumes, offer.assumes.map(({ ask, answer }) => under(flat(ask), [answer])), contract.answers),
    list(contract.needs, offer.systems.map(system => flat(say.access(system)))), list(contract.open, offer.open.map(flat)), offer.systems.length || offer.open.length ? contract.late : '',
  ].filter(Boolean).join('\n\n')}\n`;
}
