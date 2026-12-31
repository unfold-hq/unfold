/** The labels a Story is written with outside Unfold, in the language of the material. */
const words = {
  nl: { as: 'Als', want: 'wil ik', so: 'zodat', gain: 'Uitkomst', done: 'Acceptatiecriteria', out: 'Niet in scope', open: 'Open vragen', from: 'Bron', kept: name => `${name}, na te lezen bij deze story in Unfold`, later: 'Niet in de eerste versie', ask: 'Vragen aan de klant', proposal: 'Ons voorstel', own: 'Niet uit het materiaal; door het model toegevoegd', link: 'Deze story in Unfold' },
  en: { as: 'As', want: 'I want', so: 'so that', gain: 'Outcome', done: 'Done when', out: 'Not included', open: 'Open questions', from: 'Source', kept: name => `${name}, to be read with this story in Unfold`, later: 'Not in the first version', ask: 'Questions for the client', proposal: 'Our proposal', own: 'Not from the material; added by the model', link: 'This story in Unfold' },
};
export const wordsOf = refinement => words[refinement.language] ?? words.en;

/** The three parts of a Story as a sentence: who, what and what for. */
export const spoken = (story, say) => [[say.as, story.role], [say.want, story.want], [say.so, story.soThat]].filter(([, text]) => text).map(([label, text]) => [label, text.replace(/[\s.;,]+$/, '')]);

/** Whether nothing in the material and nobody in the team is behind a Story. */
export const ownIdea = story => story.written && !story.evidence.length && !story.covers.length && !story.fills?.length && !story.changedBy && !['foundation', 'infrastructure'].includes(story.kind);

const list = (title, entries, mark = '-') => entries.length ? `**${title}**\n${entries.map(entry => `${mark} ${entry}`).join('\n')}\n` : '';

/** The name of the knowledge source a place comes from, or nothing for a file of the prototype and its context. */
const knownFrom = (refinement, { path }) => refinement.materials?.find(material => material.path === path)?.source?.name;
/** Whether a Story rests on what somebody took along from a knowledge source. */
export const restsOnKnowledge = (refinement, story) => story.evidence.some(place => knownFrom(refinement, place));
/** Where a Story comes from, for a text that leaves Unfold. Of a knowledge source only its name goes along, never a title or a quote. */
const placesOutside = (refinement, story, say) => [...new Set(story.evidence.map(place => { const name = knownFrom(refinement, place); return name ? say.kept(name) : place.quote ? `${place.path}: "${place.quote}"` : place.path; }))];

/** One written Story as Markdown without its title: the sentence, what it brings, its checks, what is not in it, its open questions and its sources. */
export function storyMarkdown(refinement, story) {
  const say = wordsOf(refinement);
  return [spoken(story, say).map(([label, text]) => `**${label}** ${text}`).join('  \n'), '', story.value.outcome ? `**${say.gain}:** ${story.value.outcome}\n` : '', list(say.done, story.acceptance, '- [ ]'), list(say.out, story.outOfScope), list(say.open, refinement.questions.filter(question => story.assumes.includes(question.id) && ['open', 'for_client'].includes(question.state)).map(question => `${question.ask} (${say.proposal}: ${question.proposal})`)), list(say.from, ownIdea(story) ? [say.own] : placesOutside(refinement, story, say))].filter(part => part !== '').join('\n');
}

/** The title of a ticket for a Story, with its Epic in front when that is asked. */
export const ticketTitle = (story, epic) => (epic && !story.title.toLowerCase().startsWith(epic.toLowerCase()) ? `${epic}: ${story.title}` : story.title).slice(0, 250);
/** What a ticket for a Story says, ending with the way back to the Story. */
export const ticketText = (refinement, story, link) => `${storyMarkdown(refinement, story)}\n[${wordsOf(refinement).link}](${link})`;
