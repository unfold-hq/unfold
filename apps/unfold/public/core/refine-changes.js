import { escape } from './dom.js';
import { clarityNames, kindNames, sizeNames, worthNames } from './refine.js';
import { alike } from './refine-scope.js';

/** A sentence as it was and as it is, with only the words that differ struck out and put in. One or two words between two changes go along with them, so that a person reads whole phrases. */
export function corrected({ was, now }) {
  if (!was || !now) return was ? `<del>${escape(was)}</del>` : `<ins>${escape(now)}</ins>`;
  const [before, after] = [was, now].map(text => text.split(' '));
  const alike = (a, b) => before[a].replace(/[.,;:!?]+$/, '') === after[b].replace(/[.,;:!?]+$/, '');
  const shared = Array.from({ length: before.length + 1 }, () => Array(after.length + 1).fill(0));
  for (let a = before.length - 1; a >= 0; a -= 1) for (let b = after.length - 1; b >= 0; b -= 1) shared[a][b] = alike(a, b) ? shared[a + 1][b + 1] + 1 : Math.max(shared[a + 1][b], shared[a][b + 1]);
  const parts = [];
  const add = (same, gone, come) => {
    if (parts.at(-1)?.same !== same) parts.push({ same, gone: [], come: [] });
    parts.at(-1).gone.push(...gone);
    parts.at(-1).come.push(...come);
  };
  for (let a = 0, b = 0; a < before.length || b < after.length;) {
    const [more, other] = [a < before.length, b < after.length];
    if (more && other && alike(a, b)) add(true, [before[a++]], [after[b++]]);
    else if (more && (!other || shared[a + 1][b] >= shared[a][b + 1])) add(false, [before[a++]], []);
    else add(false, [], [after[b++]]);
  }
  const phrases = parts.splice(0);
  phrases.forEach(({ same, gone, come }, place) => add(same && (come.length > 2 || !place || place === phrases.length - 1), gone, come));
  const text = words => escape(words.join(' '));
  return parts.map(({ same, gone, come }) => same ? text(come) : [gone.length && `<del>${text(gone)}</del>`, come.length && `<ins>${text(come)}</ins>`].filter(Boolean).join(' ')).join(' ');
}

/** What a change took out of a Story and put in, with the part it stands in. A line that says the same in other words stands there once. `ours` marks a part in our words, not those of the material. */
export function changedLines({ previous, ...story }, names = new Map()) {
  const named = ids => ids.map(id => names.get(id)).filter(Boolean);
  const of = ({ title, role, want, soThat, value, acceptance, outOfScope, assumes, systems, covers, dependsOn, kind, size, worth, clarity }) => [['Title', [title]], ['As', [role]], ['I want', [want]], ['So that', [soThat]], ['What the client gains', [value.outcome]], ['Done when', acceptance], ['Not included', outOfScope], ['Goes by', named(assumes)], ['Touches', systems], ['From', named(covers)], ['After', named(dependsOn)], ['Kind of work', [kindNames[kind]], true], ['Size beside the others', [sizeNames[size]], true], ['Worth', [worthNames[worth]], true], ['How clear it is', [clarityNames[clarity]], true]];
  const now = of(story);
  return of(previous).flatMap(([part, before, ours = false], at) => {
    const after = now[at][1], come = after.filter(text => text && !before.includes(text));
    const gone = before.filter(text => text && !after.includes(text)).map(was => {
      const place = come.findIndex(text => after.length === 1 && before.length === 1 || alike(was, text) >= 1 / 3);
      return { part, ours, was, now: place < 0 ? '' : come.splice(place, 1)[0] };
    });
    return [...gone, ...come.map(text => ({ part, ours, was: '', now: text }))];
  });
}
