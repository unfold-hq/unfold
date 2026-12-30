import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { en } from '../i18n/en.ts';
import { nl } from '../i18n/nl.ts';
import { INTEREST_LIMIT } from '../worker/signup.ts';
import { AUDIENCES } from './audiences.ts';
import { billedByHour, billedLess, HOURS, TASK_PRICE } from './invoice-example.ts';
import { BY_RESULT, BY_SUPPLIER, STATEMENT_TOTAL, totalOf } from './statement-example.ts';
import { TICKETS } from './ticket-example.ts';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const ids = AUDIENCES.map(({ id }) => id);

test('every audience has its words in both languages, and no words are left without a page', () => {
  for (const { audiences } of [en, nl])
    assert.deepEqual(Object.keys(audiences.pages).sort(), [...ids].sort());
});

test('no two audiences get the same picture, title or question', () => {
  assert.equal(new Set(AUDIENCES.map(({ still }) => still)).size, AUDIENCES.length);
  for (const { audiences } of [en, nl])
    for (const part of ['title', 'answer', 'ask', 'limit'] as const)
      assert.equal(new Set(ids.map((id) => audiences.pages[id][part])).size, ids.length, part);
});

test('every audience reads on at three moments, none of them the one its picture shows', () => {
  for (const { id, still, also } of AUDIENCES) assert.equal(new Set([still, ...also]).size, 4, id);
});

test('the page somebody signs up from fits in the field that is stored', () => {
  for (const { audiences } of [en, nl])
    for (const id of ids) assert.ok(audiences.pages[id].name.length <= INTEREST_LIMIT, id);
});

test('every page is scanned by Lighthouse and axe in both languages', () => {
  const lighthouse = read('lighthouserc.json');
  for (const id of ids)
    for (const prefix of ['', '/nl'])
      assert.ok(lighthouse.includes(`localhost:4173${prefix}/for/${id}"`), `${prefix} ${id}`);
});

test('no address of an audience is sent somewhere else', () => {
  const gone = read('public/_redirects')
    .split('\n')
    .map((rule) => rule.split(' ')[0]);
  for (const id of ids)
    for (const prefix of ['', '/nl']) assert.ok(!gone.includes(`${prefix}/for/${id}`), id);
});

test('the made-up invoices and statement add up', () => {
  for (const hours of HOURS) assert.equal(billedByHour(hours) + billedLess(hours), TASK_PRICE);
  assert.equal(totalOf(BY_SUPPLIER), STATEMENT_TOTAL);
  assert.equal(totalOf(BY_RESULT), STATEMENT_TOTAL);
});

test('one ticket in five comes back with a question', () => {
  assert.equal(TICKETS.length, 5);
  assert.equal(TICKETS.filter(({ comes }) => comes === 'asks').length, 1);
  for (const { scenes } of [en, nl])
    assert.deepEqual(
      Object.keys(scenes.tickets.list).sort(),
      TICKETS.map(({ id }) => id).toSorted(),
    );
});
