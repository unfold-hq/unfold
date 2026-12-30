import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as components from '../public/components/index.js';
import { componentStories } from '../public/components/stories/index.js';
import { storyWords } from '../public/components/stories/render.js';
import { foundations } from '../public/core/design-foundations.js';
import { groupMarkup, guidePage } from '../public/views/design.js';

const groups = await Promise.all(Object.entries(componentStories).map(async ([file, load]) => ({ file, module: await load() })));
const builders = Object.keys(components).filter(name => typeof components[name] === 'function');

test('every shared component is in the style guide, so a new one cannot be missed', () => {
  const shown = new Set(groups.flatMap(({ module }) => module.default.parameters.uses));
  assert.deepEqual(builders.filter(name => !shown.has(name)), []);
  assert.deepEqual([...shown].filter(name => !builders.includes(name)), []);
});

test('a group shows the components it says it shows, and says when to use them', () => {
  for (const { file, module } of groups) {
    const source = readFileSync(new URL(`../public/components/stories/${file}.stories.js`, import.meta.url), 'utf8');
    const { about, uses } = module.default.parameters;
    assert.match(about, /\.$/, file);
    for (const name of uses) assert.match(source, new RegExp(`\\b${name}\\(`), `${file} names ${name} and does not draw it`);
  }
});

test('the samples of one page share no id and leave the first heading to the page', () => {
  for (const { file, module } of groups) {
    const html = groupMarkup(file, module);
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]);
    assert.deepEqual(ids.filter((id, index) => ids.indexOf(id) !== index), [], file);
    assert.doesNotMatch(html, /<h1/, file);
  }
  for (const page of foundations) assert.doesNotMatch(page.draw(), /<h1|\sstyle=/, page.label);
});

test('a hash names a page of the guide only when the guide has it', () => {
  assert.deepEqual(guidePage('design'), { page: '' });
  assert.deepEqual(guidePage('design/colour'), { page: 'colour' });
  assert.deepEqual(guidePage('design/action-list'), { page: 'action-list' });
  for (const other of ['design/nothing', 'design/toString', 'design/', 'designer', 'settings/design']) assert.equal(guidePage(other), null, other);
});

test('a story reads as words in the guide', () => {
  assert.equal(storyWords('LongWordsInLittleRoom'), 'Long words in little room');
  assert.equal(storyWords('NothingInAPart'), 'Nothing in a part');
  assert.equal(storyWords('Kinds'), 'Kinds');
});
