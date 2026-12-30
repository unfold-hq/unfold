import { dateTime, plural } from './format.js';
import { standingClashes } from './refine-scope.js';

export const kindNames = { foundation: 'Foundation', connection: 'Connection', sync: 'Data sync', crud: 'Screens', logic: 'Rules', dashboard: 'Dashboard', 'external-write': 'Writes elsewhere', infrastructure: 'Infrastructure', research: 'Find out first', engine: 'Engine' };
export const worthNames = { must: 'Must', should: 'Should', could: 'Could' };
export const sizeNames = { small: 'Small', normal: 'Normal', large: 'Large' };
export const clarityNames = { clear: 'Ready to build', partly: 'A detail is missing', unclear: 'Not known yet' };
export const languageNames = { nl: 'Dutch', en: 'English', de: 'German', fr: 'French', es: 'Spanish' };
export const steps = [['material', 'Material'], ['questions', 'Essence and questions'], ['stories', 'Stories'], ['estimate', 'Estimate'], ['tickets', 'Tickets'], ['compare', 'Compare']];

export const inScope = refinement => refinement.stories.filter(story => story.state !== 'left_out');
export const openQuestions = refinement => refinement.questions.filter(question => question.state === 'open');
export const settledQuestion = question => question.state !== 'open';
/** The answer the work goes by: the one a person gave, and otherwise the proposal. */
export const goesBy = question => question.state === 'answered' ? question.answer : question.proposal;
/** Whether a person can approve this Story as it stands. */
export const ready = story => story.state === 'proposed' && story.written && !story.outdated && story.acceptance.length > 0;

/** The pairs that do not go together and whose change the model was not asked for yet. */
export const untried = refinement => standingClashes(refinement).filter(({ tried }) => !tried);
/** Whether the model changes this Story now, so that what it says is about to be something else. */
export const inHand = (story, refinement) => refinement.work?.storyId === story.id || (refinement.work?.step === 'pairs' && untried(refinement).some(({ change }) => change === story.id)) || (refinement.work?.step === 'refresh' && story.outdated && story.state !== 'left_out');
/** The Stories a person can approve now. */
export const readyStories = refinement => refinement.stories.filter(story => ready(story) && !inHand(story, refinement));
/** Whether the model works on a Story or a wish while everything else on the page still holds. */
export const worksBeside = work => ['revise', 'wish'].includes(work?.kind);
export const busyNames = { read: 'Reading', write: 'Writing' };
/** What the browser tab says: what the model does now, or `ended` for how that ended while the person looked at something else, and the name. */
export const tabName = ({ name, work }, ended = '') => [work ? busyNames[work.kind] ?? 'Working' : ended, name].filter(Boolean).join(' · ');

/** What a page about `refinement` shows apart from how far the model is, as text to compare. While this stays the same, only `workNote` needs drawing again. */
export const apartFromProgress = refinement => JSON.stringify(refinement && { ...refinement, work: refinement.work && { kind: refinement.work.kind, storyId: refinement.work.storyId }, updatedAt: '', use: null });

/** The hidden work of which both the prototype and what was said have words, each with one quote of both. */
export function differences({ essence, materials }) {
  const origins = new Map(materials.map(({ path, origin }) => [path, origin]));
  return (essence?.hidden ?? []).flatMap(entry => {
    const quoted = origin => entry.evidence.find(({ path, quote }) => quote && origins.get(path) === origin);
    const [shown, said] = [quoted('prototype'), quoted('context')];
    return shown && said ? [{ ...entry, shown, said }] : [];
  });
}
/** What people call everything a Story names by its id. */
export const namesIn = ({ essence, stories, questions }) => new Map([...[...essence?.screens ?? [], ...essence?.hidden ?? [], ...essence?.steps ?? [], ...essence?.setAside ?? []].map(entry => [entry.id, entry.name ?? entry.what]), ...stories.map(({ id, title }) => [id, title]), ...questions.map(question => [question.id, goesBy(question)])]);

/** How the pairs of Stories stand once the model changed one or more of them. */
export function pairNews(refinement) {
  const { length } = standingClashes(refinement);
  return length ? `${plural(length, 'pair')} of stories still ${length === 1 ? 'does' : 'do'} not go together.` : 'The stories go together now.';
}

const perLine = text => String(text ?? '').split('\n').map(entry => entry.replace(/^\s*[-*•]\s*/, '').trim()).filter(Boolean);
/** What the Story form says, as the server takes it. */
export const storyInput = data => ({ title: data.get('title'), epicId: data.get('epicId'), role: data.get('role'), want: data.get('want'), soThat: data.get('soThat'), value: { outcome: data.get('outcome'), basis: data.get('said') ? 'client' : 'assumed' }, acceptance: perLine(data.get('acceptance')), outOfScope: perLine(data.get('outOfScope')), systems: String(data.get('systems') ?? '').split(',').map(entry => entry.trim()).filter(Boolean), kind: data.get('kind'), worth: data.get('worth'), size: data.get('size'), clarity: data.get('clarity'), covers: data.getAll('covers'), assumes: data.getAll('assumes') });

/** The Story once it is written down what it has to do, as the server takes it. `data` is the filled in form. */
export function settledStory({ version, acceptance }, data) {
  const holds = new Set(data.getAll('holds')), agreed = String(data.get('what') ?? '').split('\n').map(line => line.trim()).filter(Boolean);
  return { version, clarity: 'clear', acceptance: [...acceptance.filter((_, at) => holds.has(String(at))), ...agreed] };
}

export const updatedText = refinement => `${refinement.reader ? `Read by ${refinement.reader} · ` : ''}Changed ${dateTime(refinement.updatedAt)}`;
