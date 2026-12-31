import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderStory, storyFiles, storyNames } from '../public/live/stories/index.js';
import { scenarioNames } from '../public/live/stories/shared.js';
import { elements } from './markup-support.mjs';

const all = [];
for (const [file, load] of Object.entries(storyFiles)) {
  const module = await load();
  for (const name of storyNames(module)) all.push({ file, name, module });
}

test('every story file is a Component Story Format module; live components take a scenario control', async () => {
  for (const [file, load] of Object.entries(storyFiles)) {
    const module = await load();
    assert.match(module.default.title, /^(Live|Controls|Components|Screens)\//, file);
    assert.equal(typeof module.default.render, 'function', file);
    if (module.default.title.startsWith('Live/')) assert.deepEqual(module.default.argTypes.scenario.options, scenarioNames, file);
    assert.ok(storyNames(module).length > 0, file);
  }
  for (const { file, name, module } of all) if (module.default.title.startsWith('Live/')) assert.ok(scenarioNames.includes({ ...module.default.args, ...module[name].args }.scenario), `${file}--${name}`);
});

test('a story’s play function is handed to the workbench', () => {
  const { module } = all.find(entry => entry.file === 'time-picker');
  assert.equal(typeof renderStory(module, 'PicksATypedSpan').play, 'function');
  assert.equal(renderStory(module, 'Open').play, null);
});

test('every story renders markup the app’s Content Security Policy and screen readers accept', () => {
  for (const { file, name, module } of all) {
    const id = `${file}--${name}`;
    const { html } = renderStory(module, name);
    assert.doesNotMatch(html, /\sstyle=/, `${id}: inline style attributes break style-src 'self'`);
    assert.doesNotMatch(html, /<script|\son[a-z]+=/i, `${id}: no inline script or handlers`);
    assert.doesNotMatch(html, /undefined|NaN|\[object |Infinity/, `${id}: a value leaked into the markup`);
    assert.doesNotMatch(html, /US\$\s?\d+\.\d\d/, `${id}: money is formatted for nl-NL`);
    for (const svg of elements(html, 'svg').map(drawing => drawing.slice(0, drawing.indexOf('>') + 1))) assert.ok(/aria-hidden="true"/.test(svg) || (/role="(?:img|group)"/.test(svg) && /aria-label="[^"]+"/.test(svg)), `${id}: ${svg}`);
    for (const button of html.match(/<button[^>]*>/g) ?? []) assert.match(button, /type="(button|submit|reset)"/, `${id}: ${button}`);
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]);
    assert.equal(new Set(ids).size, ids.length, `${id}: duplicate ids ${ids}`);
  }
});

test('the scenario control re-renders a story from another fixture', () => {
  const { module } = all.find(entry => entry.file === 'work-page');
  const queued = renderStory(module, 'Running', { scenario: 'queued' }).html;
  assert.match(queued, /Waiting for a worker/);
  assert.doesNotMatch(renderStory(module, 'Running').html, /Waiting for a worker/);
});
