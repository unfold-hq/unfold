import { foldTranscript } from './run-transcript.js';

const skillFile = /([\w.-]+)\/SKILL\.md\b/gi;

function fieldsOf(input) {
  if (!input.startsWith('{')) return null;
  try { return JSON.parse(input); } catch { return null; }
}

/** The names of the skills one tool call opened: a harness has a tool for it, and any agent can read the file itself. */
function skillsIn({ title = '', input = '', paths = [] }) {
  const fields = fieldsOf(input.trim());
  if (fields?.kind === 'InvokeSkillAction' || /^(?:invoke_)?skill$/i.test(title.trim())) return [fields ? fields.skill ?? fields.name : input.trim()];
  return [title, input, ...paths].flatMap(text => [...String(text).matchAll(skillFile)].map(([, name]) => name));
}

/** A skill's name without the plugin it came with, such as `documentation` for `webgrip:documentation`. */
export const skillKey = name => String(name).split(':').at(-1).trim().toLowerCase();

/**
 * Which skills an agent opened, from what its transcript shows, in the order it opened them.
 * @param {{ type: string, title?: string, input?: string, paths?: string[], status?: string|null }[]} items The items of `foldTranscript`.
 * @returns {string[]}
 */
export function openedSkills(items) {
  const names = items.filter(item => item.type === 'tool' && item.status !== 'failed').flatMap(skillsIn).filter(name => typeof name === 'string' && name.trim());
  return [...new Map(names.map(name => [skillKey(name), name.split(':').at(-1).trim()])).values()];
}

/**
 * The skills of a Run in two parts: those it opened, and those it was given and left closed. Null while nobody knows
 * what it opened, because its transcript was not read, has no beginning any more or does not exist.
 * @param {{ name: string }[]} given
 * @param {{ entries: object[], trimmed: boolean, data: { available?: boolean, hasMore?: boolean }|null }|null|undefined} transcript
 * @returns {{ opened: string[], closed: string[] }|null}
 */
export function skillUse(given, transcript) {
  return transcriptActivity(given, transcript).skillUse ?? null;
}

export function transcriptActivity(given, transcript) {
  if (!transcript?.data?.available) return {};
  const { items, tools, lost } = foldTranscript(transcript.entries, { known: transcript.trimmed ? null : 0 });
  const opened = openedSkills(items);
  const seen = { observedCalls: tools || null, observedSkills: opened.filter(name => /^[\w.-]{1,128}$/.test(name)) };
  if (!given || transcript.error || transcript.data.hasMore || transcript.trimmed || transcript.data.truncated || lost || items.some(item => item.type === 'truncated')) return seen;
  const known = new Set(seen.observedSkills.map(skillKey));
  return { ...seen, skillUse: { opened: seen.observedSkills, closed: given.map(({ name }) => name).filter(name => !known.has(skillKey(name))) } };
}
