/** How each stage of a report looks: its glyph and badge tone. */
export const stageLooks = Object.freeze({
  filing: ['clock', 'neutral'], waiting: ['clock', 'attention'], 'not-filed': ['x-circle', 'danger'], kept: ['inbox', 'neutral'],
  'got-it': ['check', 'neutral'], looking: ['eye', 'live'], 'needs-info': ['help-circle', 'attention'], replied: ['bell', 'attention'],
  'fix-coming': ['pull-request', 'live'], 'fix-merged': ['pull-request', 'review'], fixed: ['check-circle', 'success'], shipped: ['check-circle', 'success'],
  duplicate: ['circle-slash', 'neutral'], 'not-planned': ['circle-slash', 'neutral'], closed: ['circle-slash', 'neutral'],
});

/** What the marked-up picture is called among the files of a Work Item. */
export const workPicture = 'marked-up-screenshot.png';

/**
 * What a marked-up picture says as the text of a Work Item: the person's words, what they expected, where they saw it
 * and what the marks point at. The agent gets the files beside it, so the text names them. A picture of another app
 * comes without a page of Unfold. `later` is what was written about it since, and `before` an earlier try that did not
 * settle it.
 * @param {{ happened: string, expected?: string, page?: string, route?: string, elements?: string[], files?: string[], later?: { author: string, text: string }[], before?: { id: string, fix?: { url: string } } }} report
 */
export function workBrief({ happened, expected = '', page = '', route = '', elements = [], files = [], later = [], before }) {
  const place = page && route ? `${page} (${route})` : page || route;
  const facts = [
    place ? `- Page: ${place}` : '',
    ...elements.map(element => `- Marked: ${element}`),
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
