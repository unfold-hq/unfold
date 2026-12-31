import { withoutEmptyMarkLines, withoutMarkNumber } from './mark-lines.js';

/** What a report can be about, with the question it asks. */
export const kinds = Object.freeze({
  broken: { label: 'Something broke', question: 'What went wrong?', example: 'I pressed Approve and nothing happened. The Work Item still says it waits for me.' },
  confusing: { label: 'Confusing', question: 'What was confusing?', example: 'I could not tell whether this Run was still going or had stopped.' },
  idea: { label: 'Missing', question: 'What do you expect here?', example: 'A button that continues this work in my own Claude Code.' },
});
/** How much it is in somebody's way. */
export const impacts = Object.freeze({ blocks: 'Blocks me', slows: 'Slows me down', minor: 'Small thing' });

/** The tools a person draws on a picture with. */
export const markTools = Object.freeze([
  { id: 'pen', icon: 'marker', label: 'Marker', key: 'm', hint: 'Draw round what you mean, or click a thing to box it' },
  { id: 'box', icon: 'square', label: 'Highlight', key: 'h', hint: 'Click a thing on the screenshot to box it, or drag a box' },
  { id: 'arrow', icon: 'arrow-up-right', label: 'Arrow', key: 'a', hint: 'Drag from where the arrow starts to what it points at' },
  { id: 'text', icon: 'type', label: 'Label', key: 't', hint: 'Click where the label goes, type, then press Enter' },
  { id: 'blur', icon: 'blur', label: 'Hide', key: 'b', hint: 'Click a thing to blur it, or drag over what to hide' },
]);

/** How each stage of a report looks: its glyph and badge tone. */
export const stageLooks = Object.freeze({
  filing: ['clock', 'neutral'], waiting: ['clock', 'attention'], 'not-filed': ['x-circle', 'danger'], kept: ['inbox', 'neutral'],
  'got-it': ['check', 'neutral'], looking: ['eye', 'live'], 'needs-info': ['help-circle', 'attention'], replied: ['bell', 'attention'],
  'fix-coming': ['pull-request', 'live'], 'fix-merged': ['pull-request', 'review'], fixed: ['check-circle', 'success'], shipped: ['check-circle', 'success'],
  duplicate: ['circle-slash', 'neutral'], 'not-planned': ['circle-slash', 'neutral'], closed: ['circle-slash', 'neutral'],
});

/**
 * What the buttons under a report do. The main one starts work only where no tracker takes the report (`kept`) and an
 * administrator would know no more than the person: they are one, or the picture is of another application. Somebody
 * else sends a page of Unfold to an administrator first, because they rarely have the code of Unfold itself.
 */
export function reportChoices({ kept, administers, mayStartWork, picture }) {
  const keeps = mayStartWork ? 'Keep it for later' : 'File report';
  return { workFirst: kept && mayStartWork && (administers || picture), fileLabel: !kept ? 'File report' : administers ? keeps : 'Send to an administrator' };
}

/** What the marked-up picture is called among the files of a Work Item. */
export const workPicture = 'marked-up-screenshot.png';

/**
 * What a marked-up picture says as the text of a Work Item: the person's words, what they expected, where they saw it
 * and what the marks point at. The agent gets the files beside it, so the text names them. A picture of another app
 * comes without a page of Unfold. `later` is what was written about it since, and `before` an earlier try that did not
 * settle it. `ticket` is where people talk about it.
 * @param {{ happened: string, expected?: string, page?: string, route?: string, ticket?: string, elements?: string[], files?: string[], later?: { author: string, text: string }[], before?: { id: string, fix?: { url: string } } }} report
 */
export function workBrief({ happened, expected = '', page = '', route = '', ticket = '', elements = [], files = [], later = [], before }) {
  const place = page && route ? `${page} (${route})` : page || route;
  const facts = [
    place ? `- Page: ${place}` : '',
    ...elements.map(element => `- Marked: ${element}`),
    ticket ? `- Ticket: ${ticket}` : '',
    files.includes(workPicture) ? `- ${workPicture} shows it, with the marks drawn on it` : '',
    ...files.filter(name => name !== workPicture).map(name => `- ${name} holds what the browser logged`),
  ].filter(Boolean);
  const since = later.length ? `Said since:\n${later.map(({ author, text }) => `- ${author}: ${text.trim().replace(/\s*\n\s*/g, ' ')}`).join('\n')}` : '';
  const tried = before ? `Work Item ${before.id}${before.fix?.url ? ` (${before.fix.url})` : ''} was made for this before and did not settle it.` : '';
  return [happened.trim(), expected.trim() ? `What I expected:\n${expected.trim()}` : '', since, tried, facts.length ? `Where:\n${facts.join('\n')}` : ''].filter(Boolean).join('\n\n');
}

/**
 * What a person pastes in their own Claude Code so that it reads the report, its marked-up screenshot included.
 * @param {{ id: string, title?: string }} report
 */
export function claudeCodePrompt({ id, title }) {
  return `Read the Unfold report${title ? ` “${title}”` : ''} with the unfold_get_report tool (id ${id}). The screenshot shows what is marked and the text says what is expected there. Make that change in this repository.`;
}

/**
 * A suggested title: the page's name and the first sentence of what happened, which the person can change. Something
 * missing or a confusing screen says so first, and the number of a mark is left out. Without a page, for a picture of another app, it is only the sentence.
 * @param {string} page
 * @param {string} happened
 * @param {keyof typeof kinds} [kind]
 */
export function suggestTitle(page, happened, kind = 'broken') {
  const first = withoutMarkNumber(withoutEmptyMarkLines(happened)).split(/(?<=[.!?])\s|\n/)[0].slice(0, 100);
  if (!first) return '';
  if (!page) return first.replace(/[.:]+$/, '');
  return kind === 'idea' ? `Missing on ${page}: ${first}` : kind === 'confusing' ? `Confusing on ${page}: ${first}` : `${page}: ${first}`;
}
