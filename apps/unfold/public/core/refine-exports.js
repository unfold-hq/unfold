import { spoken, storyMarkdown, wordsOf } from './refine-text.js';
import { titled } from './refine-scope.js';
import { clarityNames, goesBy, inScope, kindNames, sizeNames, worthNames } from './refine.js';

const exported = refinement => { const approved = refinement.stories.filter(story => story.state === 'approved'); return approved.length ? approved : inScope(refinement); };

/** The Stories as a document, one per heading with its checks, open questions and sources. */
export function storiesMarkdown(numbered) {
  const refinement = titled(numbered);
  const say = wordsOf(refinement);
  const stories = exported(refinement);
  const story = entry => `### ${entry.title}\n${storyMarkdown(refinement, entry)}`;
  const later = refinement.essence?.setAside.filter(entry => !entry.keep) ?? [];
  return [`# ${refinement.name}`, refinement.essence?.purpose ?? '', ...refinement.epics.filter(epic => stories.some(entry => entry.epicId === epic.id)).flatMap(epic => [`## ${epic.title}`, epic.outcome, ...stories.filter(entry => entry.epicId === epic.id).map(story)]), later.length ? `## ${say.later}\n${later.map(entry => `- ${entry.what}: ${entry.why}`).join('\n')}` : ''].filter(Boolean).join('\n\n') + '\n';
}

const cell = value => { const text = String(value ?? ''); const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text; return `"${safe.replaceAll('"', '""')}"`; };
/** The Stories as rows for a spreadsheet. */
export function storiesCsv(numbered) {
  const refinement = titled(numbered);
  const epics = new Map(refinement.epics.map(epic => [epic.id, epic.title]));
  const rows = exported(refinement).map(story => [story.id, epics.get(story.epicId), story.title, story.role, story.want, story.soThat, story.value.outcome, story.acceptance.join('\n'), story.outOfScope.join('\n'), kindNames[story.kind], worthNames[story.worth], sizeNames[story.size], clarityNames[story.clarity], story.systems.join(', '), story.state === 'approved' ? 'Approved' : 'Proposed']);
  return `\uFEFF${[['Number', 'Epic', 'Story', 'As', 'I want', 'So that', 'Outcome', 'Done when', 'Not included', 'Kind', 'Worth', 'Size', 'Clarity', 'Systems', 'State'], ...rows].map(row => row.map(cell).join(',')).join('\r\n')}\r\n`;
}

/** The questions somebody marked for the client, as a text to send. */
export function clientQuestions(refinement) {
  const say = wordsOf(refinement);
  return `${say.ask}: ${refinement.name}\n\n${refinement.questions.filter(question => question.state === 'for_client').map((question, index) => `${index + 1}. ${question.ask}\n${question.why}\n${say.proposal}: ${question.proposal}`).join('\n\n')}\n`;
}

/** What an agent is told when a Story becomes work. */
export function storyBrief(refinement, numbered) {
  const story = titled(refinement).stories.find(({ id }) => id === numbered.id) ?? numbered;
  const say = wordsOf(refinement);
  return [spoken(story, say).map(entry => entry.join(' ')).join('\n'), `Done when:\n${story.acceptance.map(entry => `- ${entry}`).join('\n')}`, story.outOfScope.length ? `${say.out}:\n${story.outOfScope.map(entry => `- ${entry}`).join('\n')}` : '', story.assumes.length ? refinement.questions.filter(question => story.assumes.includes(question.id)).map(question => `${question.ask} ${goesBy(question)}`).join('\n') : ''].filter(Boolean).join('\n\n');
}
