import assert from 'node:assert/strict';
import { test } from 'node:test';
import { typedDates } from '../public/core/typed-dates.js';

function field(type = 'date') {
  const taken = [], target = { type, value: '' }, dates = typedDates(event => taken.push(event.target.value));
  const at = event => ({ target, ...event });
  return {
    taken,
    type(key, value) { dates.key(at({ key })); if (value !== undefined) { target.value = value; dates.change(at({})); } },
    pick(value) { target.value = value; dates.change(at({})); },
    leave() { dates.leave(at({})); },
  };
}

test('a typed date is taken once, when the person leaves the field', () => {
  const start = field();
  start.type('1', '2027-01-08');
  start.type('8', '2027-01-18');
  start.type('2', '0002-01-18');
  start.type('7', '2027-01-18');
  assert.deepEqual(start.taken, []);
  start.leave();
  start.leave();
  assert.deepEqual(start.taken, ['2027-01-18']);
});

test('a typed date is taken at once with Enter, and what is typed after it waits again', () => {
  const start = field();
  start.type('ArrowUp', '2027-02-18');
  start.type('Enter');
  assert.deepEqual(start.taken, ['2027-02-18']);
  start.type('Backspace', '');
  assert.deepEqual(start.taken, ['2027-02-18']);
  start.leave();
  assert.deepEqual(start.taken, ['2027-02-18', '']);
});

test('a date typed in one go is taken with its last digit, and one that was corrected on the way waits', () => {
  const start = field(), corrected = field();
  [...'18012027'].forEach((digit, at) => start.type(digit, at < 7 ? '0202-01-18' : '2027-01-18'));
  assert.deepEqual(start.taken, ['2027-01-18']);
  [...'18'].forEach(digit => corrected.type(digit, '2027-01-18'));
  corrected.type('ArrowLeft');
  [...'180120'].forEach(digit => corrected.type(digit, '0020-01-18'));
  assert.deepEqual(corrected.taken, []);
  corrected.leave();
  assert.deepEqual(corrected.taken, ['0020-01-18']);
});

test('a date from the calendar and every other field are taken at once', () => {
  const start = field(), size = field('text');
  start.pick('2027-01-18');
  start.type('Tab');
  start.pick('2027-01-19');
  size.type('4', '4');
  assert.deepEqual([start.taken, size.taken], [['2027-01-18', '2027-01-19'], ['4']]);
});
