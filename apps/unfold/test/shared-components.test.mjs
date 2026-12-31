import assert from 'node:assert/strict';
import { test } from 'node:test';
import { barList, card, checks, choices, codeChange, composer, controlRow, copyButton, copyLine, dialogFrame, field, fieldset, figures, form, guidedSteps, iconButton, menu, message, messageList, note, openRow, page, row, rows, section, shareBar, split, standing, statusLine, switchRow, toggle, trend } from '../public/components/index.js';

const nasty = '<img src=x onerror="a">&\'';
const clean = markup => { assert.ok(!markup.includes('<img src=x'), markup); assert.ok(!markup.includes('undefined'), markup); return markup; };
const attribute = (markup, name) => markup.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];

test('text a caller passes is escaped by every shared component', () => {
  for (const markup of [
    row({ title: nasty, text: nasty, href: '#work/1' }), openRow({ id: 'a', title: nasty, text: nasty }), controlRow({ id: 'a', label: nasty, hint: nasty }), rows([], { empty: nasty }),
    field({ id: 'a', label: nasty, hint: nasty, error: nasty, value: nasty, placeholder: nasty }), field({ id: 'a', label: 'A', type: 'textarea', value: nasty }), field({ id: 'a', label: 'A', type: 'select', options: [nasty, { group: nasty, options: [nasty] }] }), fieldset({ id: 'a', legend: nasty, hint: nasty, error: nasty, body: '' }),
    toggle({ id: 'a', label: nasty, hint: nasty }), choices({ name: 'a', legend: nasty, hint: nasty, options: [{ value: nasty, label: nasty, hint: nasty }] }), form({ name: 'a', label: nasty, note: nasty, error: nasty, fields: '' }),
    standing({ id: 'a', head: nasty, sub: nasty }), statusLine({ text: nasty, detail: nasty }), menu({ items: '', label: nasty }), figures([{ label: nasty, value: nasty, means: nasty }]), checks([{ about: nasty, answer: nasty }]),
    barList([{ label: nasty, value: 1, text: nasty }]), shareBar({ label: nasty, value: 1, max: 2, text: nasty }), trend([{ label: nasty, value: 1, text: nasty }], { label: nasty }), guidedSteps([{ title: nasty, result: nasty }]),
    dialogFrame({ title: nasty, subtitle: nasty, note: nasty, body: '' }), message({ text: nasty, who: nasty }), composer({ form: 'a', id: 'a', label: nasty, value: nasty, note: nasty }), copyButton({ text: nasty, label: nasty }), copyLine({ text: nasty, label: nasty }), note({ text: nasty }), section({ title: nasty, description: nasty, fold: true }), card({ title: nasty, count: 1 }),
  ]) clean(markup);
});

test('a field ties its label, hint and error to its control', () => {
  const markup = field({ id: 'address', label: 'Address', name: 'url', type: 'url', hint: 'As in the browser.', error: 'Start with https://.', required: true });
  assert.equal(attribute(markup, 'for'), 'address');
  assert.equal(attribute(markup, 'aria-describedby'), 'address-hint address-error');
  assert.match(markup, /<input type="url" id="address" name="url" required aria-invalid="true"/);
  assert.match(markup, /id="address-error" role="alert"/);
  assert.doesNotMatch(field({ id: 'a', label: 'A' }), /aria-describedby|aria-invalid/);
  assert.match(field({ id: 'a', label: 'A', type: 'money', value: 12.5 }), /value="12,50"/);
  assert.match(field({ id: 'a', label: 'A', type: 'select', value: 'b', options: ['a', { value: 'b', label: 'B' }] }), /<option value="b" selected>B</);
  assert.deepEqual(clean(field({ id: 'a', label: 'A', control: wiring => `<x-y data-w="${wiring.id}"></x-y>` })).includes('<x-y data-w="a">'), true);
});

test('an unknown type of a field becomes a text field', () => {
  assert.match(field({ id: 'a', label: 'A', type: 'image" onload="' }), /<input type="text" id="a"/);
});

test('a row follows only addresses inside Unfold unless it says it leaves', () => {
  assert.match(row({ title: 'A', href: '#work/1' }), /<a class="row-link" href="#work\/1"/);
  assert.doesNotMatch(row({ title: 'A', href: 'javascript:alert(1)' }), /href/);
  assert.match(row({ title: 'A', href: 'https://example.org', external: true }), /rel="noopener noreferrer".*opens in a new tab/);
});

test('a row that opens says so, and names what it opened only when that is on the page', () => {
  const expand = { action: 'fold', data: { id: 'a' } };
  const closed = row({ id: 'a', title: 'Tests', more: 'Log', expand });
  assert.match(closed, /aria-expanded="false" aria-label="More about Tests"/);
  assert.doesNotMatch(closed, /aria-controls|row-more"/);
  const open = row({ id: 'a', title: 'Tests', more: 'Log', open: true, expand });
  assert.equal(attribute(open, 'aria-controls'), 'a-more');
  assert.match(open, /<div class="row-more" id="a-more">Log<\/div>/);
});

test('of the rows with one name only one stands open, and a title can be a heading with a count', () => {
  const markup = openRow({ id: 'q', title: 'Billing', name: 'questions', data: { guide: 'billing' }, count: 3, level: 3 });
  assert.match(markup, /<details id="q" name="questions" data-guide="billing">/);
  assert.match(markup, /<h3 class="row-title">Billing<span class="count">3<\/span><\/h3>/);
});

test('a title in markup keeps its plain words for the arrow that opens it', () => {
  const markup = row({ id: 'a', title: 'Read app.js', titleHtml: 'Read <code>app.js</code>', expand: { action: 'fold', data: { id: 'a' } } });
  assert.match(markup, /<p class="row-title">Read <code>app\.js<\/code><\/p>/);
  assert.match(markup, /aria-label="More about Read app\.js"/);
});

test('the arrow of a row has a name of its own, so that focus stays on it when the page is drawn again', () => {
  const arrow = open => row({ id: 'a', title: 'Read app.js', open, more: 'body', expand: { action: 'fold', data: { id: 'a' } } }).match(/<button[^>]*class="row-expand"[^>]*>/)[0];
  assert.match(arrow(false), /id="a-expand"[^>]*aria-expanded="false"/);
  assert.match(arrow(true), /id="a-expand"[^>]*aria-expanded="true"[^>]*aria-controls="a-more"/);
});

test('a button that switches something says whether it is on', () => {
  assert.match(iconButton({ icon: 'eye', label: 'Show password', pressed: false }), /aria-pressed="false"/);
  assert.doesNotMatch(iconButton({ icon: 'eye', label: 'Show password' }), /aria-pressed/);
});

test('the error of a form can be named by its fields', () => {
  assert.match(form({ id: 'connect', name: 'connect', fields: '', error: 'Not accepted.' }), /<p class="field-error" id="connect-error" role="alert">/);
});

test('a list without items says what is missing, and nothing when nothing was given', () => {
  assert.match(rows([null, ''], { empty: 'Nothing waits for you.' }), /<p class="row-empty">Nothing waits for you\.<\/p>/);
  assert.equal(rows([]), '');
});

test('a switch says it is one and points at its hint', () => {
  const markup = switchRow({ id: 'ask', label: 'Questions', hint: 'Work stands still.', checked: true });
  assert.match(markup, /type="checkbox" role="switch" id="ask" checked aria-describedby="ask-hint"/);
  assert.match(markup, /<label class="row-title" for="ask">/);
  assert.match(toggle({ id: 'a', label: 'A' }), /<input type="checkbox" id="a">/);
});

test('one of a few choices is chosen, and several with `multiple`', () => {
  const options = [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }];
  assert.equal(choices({ name: 'n', legend: 'N', value: 'b', options }).match(/ checked/g).length, 1);
  assert.match(choices({ name: 'n', legend: 'N', value: 'b', options }), /type="radio" id="n-b" name="n" value="b" checked/);
  assert.equal(choices({ name: 'n', legend: 'N', value: ['a', 'b'], multiple: true, options }).match(/type="checkbox"[^>]* checked/g).length, 2);
});

test('only the step that is due stands open', () => {
  const steps = [{ title: 'One', state: 'done', result: 'Found.', body: 'first' }, { title: 'Two', state: 'now', body: 'second' }, { title: 'Three', body: 'third' }];
  const markup = guidedSteps(steps);
  assert.match(markup, /second/);
  assert.doesNotMatch(markup, /first|third/);
  assert.match(markup, /Found\./);
  assert.equal(markup.match(/aria-current="step"/g).length, 1);
  assert.match(guidedSteps(steps, { all: true }), /first[\s\S]*second[\s\S]*third/);
});

test('an amount that is not known has no bar and is never read as zero', () => {
  assert.doesNotMatch(barList([{ label: 'A', value: null, text: 'Not reported' }]), /bar-fill/);
  assert.doesNotMatch(shareBar({ label: 'A', value: null, max: 5, text: 'Not reported' }), /role="meter"|bar-fill/);
  assert.match(shareBar({ label: 'A', value: 9, max: 5, text: '9 of 5' }), /aria-valuenow="5"[^>]*aria-valuetext="9 of 5"/);
  assert.match(trend([{ label: 'Mon', value: null, text: 'not reported' }], { label: 'Merged' }), /data-empty/);
  assert.equal(trend([], { label: 'Merged' }), '');
});

test('a dialog frame is a form only when a view handles one, and always has a way out', () => {
  assert.match(dialogFrame({ title: 'Cancel this work?', body: '' }), /^<div class="dialog-frame"><header.*<h2 id="confirm-title">.*data-action="close-dialog"/);
  assert.match(dialogFrame({ title: 'Answer', form: 'work-answer', data: { id: 7 }, body: '' }), /^<form class="dialog-frame" data-form="work-answer" data-id="7" novalidate>/);
  assert.doesNotMatch(dialogFrame({ title: 'A', body: '' }), /dialog-footer/);
});

test('a folded section remembers the choice under its id and shows its note while closed', () => {
  const markup = section({ id: 'cost', title: 'What it cost', fold: true, note: 'US$ 1,24', body: 'table' });
  assert.match(markup, /^<details class="section section-fold" id="cost"><summary data-action="fold" data-id="cost">/);
  assert.match(markup, /<span class="section-note">US\$ 1,24<\/span>/);
  assert.match(section({ id: 'cost', title: 'A', fold: true, open: true }), /<details[^>]* open>/);
  assert.match(section({ id: 'cost', title: 'A' }), /^<section class="section" id="cost" aria-labelledby="cost-title">/);
});

test('where something stands names itself and hides what a person seldom does behind More', () => {
  const markup = standing({ id: 'now', tone: 'review', icon: 'eye', head: 'Ready for your review', actions: '<button type="button">Merge</button>', more: '<button type="button">Pause</button>' });
  assert.match(markup, /^<section class="standing" id="now" data-tone="review" aria-labelledby="now-title">/);
  assert.match(markup, /<h2 class="standing-head" id="now-title">/);
  assert.match(markup, /Merge<\/button><details class="menu" data-menu[^>]* id="now-more"/, 'a redraw keeps a menu open by its id');
  assert.match(standing({ id: 'now-live', head: 'Working', more: '<button type="button">Pause</button>', moreId: 'now-more' }), /<details class="menu" data-menu[^>]* id="now-more"/, 'a page whose standing changes keeps one id for its menu');
  assert.doesNotMatch(standing({ head: 'Merged' }), /standing-actions|standing-mark|<details/);
});

test('the parts of a page skip what is empty, and a split says whether an item is open', () => {
  assert.equal(page(['<p>a</p>', '', null, false]), '<div class="page-body"><p>a</p></div>');
  assert.match(page('', { width: 'form' }), /data-width="form"/);
  assert.match(split({ list: 'l', detail: 'd', open: true }), /class="split" data-open/);
  assert.match(messageList([message({ own: true, text: 'Hi' })], { live: true, label: 'Talk' }), /role="log" aria-live="polite" aria-label="Talk"><li class="message" data-own>/);
});

test('a copy button carries its text and what it says afterwards', () => {
  assert.match(copyButton({ text: 'npm i', said: 'Command copied' }), /data-action="copy-text" data-copy="npm i" data-said="Command copied"/);
  assert.match(copyLine({ text: 'npm i', label: 'command' }), /aria-label="Copy command"/);
});

test('a change says how many lines it adds and takes away, and says nothing when it does not know', () => {
  assert.match(codeChange({ name: 'a.js', lines: [{ kind: 'add', text: 'x' }, { kind: 'add', text: 'y' }, { kind: 'del', text: 'z' }] }), /change-count-add[^]*?2<[^]*?change-count-del[^]*?1</);
  assert.doesNotMatch(codeChange({ name: 'a.js', lines: [{ kind: 'note', text: 'This file is too long to show.' }] }), /change-count/);
});
