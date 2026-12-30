const wordsOf = text => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);

/** How much two texts say the same, from 0 to 1: the share of their words they have in common. */
export function alike(one, other) {
  const [first, second] = [new Set(wordsOf(one)), new Set(wordsOf(other))];
  const both = [...first].filter(word => second.has(word)).length;
  return both / (first.size + second.size - both || 1);
}

/** How much of the shorter of two texts the other says too, from 0 to 1, by the words that carry meaning. */
export function within(one, other) {
  const [first, second] = [one, other].map(text => new Set(wordsOf(text).filter(word => word.length >= 4)));
  return [...first].filter(word => second.has(word)).length / (Math.min(first.size, second.size) || 1);
}

const mentions = (aside, text) => {
  const telling = wordsOf(aside).filter(word => word.length >= 5);
  const said = new Set(wordsOf(text));
  return alike(aside, text) >= 0.6 || (telling.length > 0 && telling.every(word => said.has(word)));
};

/** What was set aside that a text is about, or undefined. What a person put back does not count. */
const asideNamed = (essence, text) => essence?.setAside.find(entry => !entry.keep && mentions(entry.what, text));

/** The set aside point a Story is about, by its own title or by that of its Epic. */
export const asideOf = (essence, story, epic) => asideNamed(essence, story.title) ?? asideNamed(essence, epic?.title ?? '');

/** The set aside point a title says almost word for word: enough to leave out a Story that delivers something, where a few shared words are not. */
export const asideExactly = (essence, title) => essence?.setAside.find(entry => !entry.keep && alike(entry.what, title) >= 0.6);

/** The set aside point that the words of a wish and the titles of its Stories name together. A point of one word has to open one of them: further on it may say where something happens, not what is asked. */
export function asideTogether(essence, texts) {
  const said = new Set(texts.flatMap(wordsOf)), opens = new Set(texts.map(text => wordsOf(text)[0]));
  return essence?.setAside.find(entry => {
    const telling = wordsOf(entry.what).filter(word => word.length >= 4);
    return !entry.keep && telling.length > 0 && telling.every(word => (telling.length > 1 ? said : opens).has(word));
  });
}

const screenWord = /^(?:(?:the|a|het|de|een|das|der|die|la|le|el|un|une)\s+)?(?:screen|page|scherm|pagina|bildschirm|seite|écran|pantalla|página)\s+/i;
const namesScreen = (aside, name) => screenWord.test(aside) && ` ${wordsOf(aside.replace(screenWord, '')).join(' ')} `.startsWith(` ${wordsOf(name).join(' ')} `);
/** Whether what was set aside is this very screen, also when it says more about it. A part of a screen is not. */
export const isScreen = (aside, name) => alike(aside.replace(/\([^)]*\)/g, ' '), name) >= 0.5 || namesScreen(aside, name);

const saysAll = (text, name) => wordsOf(name).every(word => wordsOf(text).includes(word));
const sharesWord = (one, other) => { const starts = text => wordsOf(text).filter(word => word.length >= 5).map(word => word.slice(0, 5)); return starts(one).some(start => starts(other).includes(start)); };
/** Whether something set aside takes this whole screen along. The screen the model named decides, as long as what is set aside is about it; without one the words do, as in what was read before models named it. */
export const takesScreen = (aside, name) => aside.screen === undefined ? isScreen(aside.what, name) : wordsOf(aside.what).join(' ') === wordsOf(name).join(' ') || namesScreen(aside.what, name) || (alike(aside.screen, name) >= 0.6 && (saysAll(aside.what, name) || sharesWord(aside.what, name)));

/** What was set aside while reading and a person put back. A screen or hidden work that a person left out and put back is itself again.
 * @returns {{ id: string, what: string }[]} */
export const putBack = essence => (essence?.setAside ?? []).filter(entry => entry.keep && !entry.point);

/** Everything in the essence a Story has to deliver: the screens, the hidden work and the missed steps that are not set aside, and what a person put back. */
export function pointsToDeliver(essence) {
  if (!essence) return [];
  const aside = essence.setAside.filter(entry => !entry.keep), leftOut = new Set(aside.map(({ point }) => point)), read = aside.filter(({ point }) => !point);
  const screens = essence.screens.filter(({ id, name }) => !leftOut.has(id) && !read.some(entry => takesScreen(entry, name))).map(({ id, name }) => ({ id, what: name }));
  const hidden = essence.hidden.filter(({ id, what }) => !leftOut.has(id) && !read.some(entry => isScreen(entry.what, what))).map(({ id, what }) => ({ id, what }));
  const steps = (essence.steps ?? []).filter(({ id }) => !leftOut.has(id)).map(({ id, what }) => ({ id, what }));
  return [...screens, ...hidden, ...steps, ...putBack(essence).map(({ id, what }) => ({ id, what }))];
}

/** Whether something was added to a Story because the prototype shows it, and not because another Story counts on it. */
export const shownByPrototype = ({ usedBy }) => usedBy.startsWith('p-');

export const coreId = place => `c-${place + 1}`;
/** The things without which the product is worth nothing, by an id a Story can name. One that a person took out has no words left and keeps its place, so that the others keep their id.
 * @returns {{ id: string, what: string }[]} */
export const corePoints = essence => (essence?.core ?? []).map((what, place) => ({ id: coreId(place), what })).filter(({ what }) => what);

/** Whether a person or an answer left a Story out, and not the model because it is about something that was set aside. */
export const leftOutOnPurpose = story => story.state === 'left_out' && Boolean(story.heldBy || story.leftOutBy);

/** What has to be delivered and is in no Story of the scope. The core counts when the Stories were made to name it (`traced`). What a person or an answer leaves out of the first version is no gap, unless it is the core. */
export function gaps({ essence, stories, traced = false }) {
  if (!stories.length) return [];
  const covered = new Set(stories.filter(story => story.state !== 'left_out').flatMap(story => story.covers));
  const held = new Set(stories.filter(leftOutOnPurpose).flatMap(story => story.covers));
  const answered = new Set(stories.filter(story => story.state === 'left_out' && story.heldBy).flatMap(story => story.covers));
  return [...traced ? corePoints(essence).filter(entry => !covered.has(entry.id) && !answered.has(entry.id)) : [], ...pointsToDeliver(essence).filter(entry => !covered.has(entry.id) && !held.has(entry.id))];
}

function unnamed({ questions, stories }) {
  if (!stories.length || stories.some(story => !story.written && story.state !== 'left_out')) return [];
  const placed = new Set(stories.flatMap(story => [...story.assumes, story.heldBy]));
  return questions.filter(({ id }) => !placed.has(id));
}
/** The questions that no Story goes by, once all Stories are written. One whose answer left a Story out did its work, and one that somebody looked at (`checkedBy`) asks for no Story. */
export const unplaced = refinement => unnamed(refinement).filter(({ checkedBy }) => !checkedBy);
/** The questions for whose answer nobody has to build anything, as the checker found, each with why. */
export const withoutWork = refinement => unnamed(refinement).filter(({ checkedBy, finding }) => checkedBy && finding);

/** Whether something was added to a Story because an answer asks for it, and not because another Story counts on it. */
export const askedByAnswer = ({ usedBy }) => usedBy.startsWith('q-');

const loose = text => text.toLowerCase().replace(/\s+/g, ' ');
/** Where a quote stands in a text, also when its spaces and capitals differ. */
export function quotePlace(text, quote) {
  if (!quote) return null;
  const exact = text.indexOf(quote);
  if (exact >= 0) return [exact, exact + quote.length];
  const pattern = loose(quote.trim()).split(' ').map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+');
  const found = new RegExp(pattern, 'i').exec(text);
  return found ? [found.index, found.index + found[0].length] : null;
}

const linesOf = ({ title, want, acceptance, outOfScope }) => [title, want, ...acceptance, ...outOfScope];
/** The pairs of Stories that still do not go together: both count, and each still has the line that does not go with the other. A Story can change for another reason and keep that line.
 * @type {(refinement: { clashes?: any[] | null, stories: any[] }) => { id: string, change: string, proposal: string, tried?: boolean }[]} */
export const standingClashes = ({ clashes, stories }) => (clashes ?? []).filter(clash => clash.stories.every(({ id, words }) => stories.some(story => story.id === id && story.state !== 'left_out' && linesOf(story).includes(words))));

const partOf = title => title.split(': ')[0];
/** What people call a Story when they speak about it: the part in front of its colon, or its whole title when another Story begins the same way. */
export const shortName = (title, stories) => stories.some(other => other.title !== title && partOf(other.title) === partOf(title)) ? title : partOf(title);
/** A sentence that names Stories by their whole titles, with the short name of each between quotation marks instead. A title without a colon could be an ordinary word, so that stays as it is. */
export function calledShort(text, stories) {
  const titles = [...new Set(stories.map(({ title }) => title).filter(title => title.includes(': ')))].sort((one, other) => other.length - one.length);
  if (!titles.length) return text;
  const written = titles.map(title => title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return text.replace(new RegExp(`(?:\\bSt )?(?:“(${written})”|"(${written})"|(?<![\\p{L}\\d])(${written})(?![\\p{L}\\d]))`, 'gu'), (_, curly, straight, bare) => `“${shortName(curly ?? straight ?? bare, stories)}”`);
}

/** The Refinement with titles and words where a text names something by its number, which a reader does not know. A number between brackets that is only a source is left out. */
export function titled(refinement) {
  const titles = new Map([...refinement.epics, ...refinement.stories, ...(refinement.wishes ?? []).flatMap(wish => wish.stories)].map(entry => [entry.id, entry.title]));
  const { essence } = refinement;
  const sources = new Map([
    ...(refinement.questions ?? []).map(({ id, ask }) => [id, ask]), ...(refinement.facts ?? []).map(({ id, says }) => [id, says]),
    ...(essence ? [...corePoints(essence).map(({ id, what }) => [id, what]), ...(essence.screens ?? []).map(({ id, name }) => [id, name]), ...[...essence.hidden ?? [], ...essence.steps ?? [], ...essence.setAside ?? []].map(({ id, what }) => [id, what])] : []),
  ]);
  const withoutSources = text => text.replace(/\s*\(((?:[a-z]-\d+)(?:(?:\s*[,;&]\s*|\s+)[a-z]-\d+)*)\)/g, (whole, ids) => ids.match(/[a-z]-\d+/g).every(id => sources.has(id)) ? '' : whole);
  const named = text => withoutSources(text).replace(/\b(?:st|[a-z])-\d+\b/g, id => titles.has(id) || sources.has(id) ? `“${titles.get(id) ?? sources.get(id)}”` : id);
  const spoken = story => ({ ...story, title: named(story.title), role: named(story.role), want: named(story.want), soThat: named(story.soThat), value: { ...story.value, outcome: named(story.value.outcome) }, acceptance: story.acceptance.map(named), outOfScope: story.outOfScope.map(named) });
  const { wishes } = refinement;
  return { ...refinement, stories: refinement.stories.map(spoken), ...(wishes ? { wishes: wishes.map(wish => ({ ...wish, title: named(wish.title), question: named(wish.question), options: wish.options.map(named), stories: wish.stories.map(spoken), changes: wish.changes.map(change => ({ ...change, check: named(change.check) })) })) } : {}) };
}

/** What each Story waits on directly, in the order of `ordered`: a Story that another one it waits on waits for already is left out, and so is one that is not in `ordered` or stands later. */
export function directWaits(ordered) {
  const place = new Map(ordered.map((story, index) => [story.id, index]));
  const before = new Map();
  const waits = new Map();
  for (const story of ordered) {
    const earlier = [...new Set(story.dependsOn)].filter(id => place.has(id) && place.get(id) < place.get(story.id)).sort((a, b) => place.get(a) - place.get(b));
    before.set(story.id, new Set(earlier.flatMap(id => [id, ...before.get(id)])));
    waits.set(story.id, earlier.filter(id => !earlier.some(other => before.get(other).has(id))));
  }
  return waits;
}

/** Puts Stories in the order they can be built in: each after the Stories it depends on, otherwise in the order they stand. A circle is broken at the Story that stands first. */
export function buildOrdered(stories) {
  const waiting = [...stories];
  const inside = new Set(stories.map(story => story.id));
  const ready = new Set();
  const ordered = [];
  while (waiting.length) {
    const next = Math.max(0, waiting.findIndex(story => story.dependsOn.every(id => ready.has(id) || !inside.has(id))));
    const [story] = waiting.splice(next, 1);
    ready.add(story.id);
    ordered.push(story);
  }
  return ordered;
}

/** The Stories without circles in what they wait on. In a circle the Story that stands later keeps waiting on the one that stands earlier. */
export function withoutCircles(stories) {
  const place = new Map(stories.map((story, index) => [story.id, index]));
  const waits = new Map(stories.map(story => [story.id, story.dependsOn]));
  const reaches = (from, to, seen = new Set()) => from === to || (!seen.has(from) && Boolean(seen.add(from)) && (waits.get(from) ?? []).some(id => reaches(id, to, seen)));
  for (const { id } of stories) {
    for (const later of waits.get(id).filter(other => place.get(other) >= place.get(id))) {
      if (reaches(later, id)) waits.set(id, waits.get(id).filter(other => other !== later));
    }
  }
  return stories.map(story => waits.get(story.id).length === story.dependsOn.length ? story : { ...story, dependsOn: waits.get(story.id) });
}

/** Whether a Story counts in the amount: it is approved, or it was until it was written again. */
export const inAmount = story => story.state === 'approved' || (story.state === 'proposed' && story.lastApproved !== undefined);
