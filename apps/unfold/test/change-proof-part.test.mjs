import './trackers-support.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { filmBeingMade, filmFillsScreen, holdFilm, notNamed, notSeenWorking, notSeenWorkingNote, playFilmAt, verdictOf } from '../public/core/change-proof.js';
import { shownPart } from '../public/screens/work/shown.js';
import { words } from './markup-support.mjs';

const commit = 'a1b2c3d4e5f6';
const saved = { doneWhen: 'An order can be **saved**', proof: '`saves an order`', where: '/orders, click **Save**, "Order <saved>"', result: 'shown', seconds: 64.5, picture: 'criterion-1' };
const locked = { doneWhen: 'A locked order stays as it is', where: '/orders/7', result: 'not_shown', note: '"Locked" was not on the page' };
const entry = (extra = {}, current = true) => ({ data: { workItemId: '42', current, proof: { pullRequest: 7, commit, state: 'made', since: '', settledAt: null, criteria: [saved, locked], film: 'film', before: 'before', after: 'after', ...extra } }, error: null });
const part = (extra, options = {}, current) => shownPart(entry(extra, current), { id: '42', ...options });

test('a film jumps to each criterion, and each says whether a browser saw it work', () => {
  const html = part();
  assert.match(html, /<video[^>]*src="\/api\/ploeg\/work-items\/42\/change-proof\/a1b2c3d4e5f6\/film"[^>]*poster="[^"]*\/after"/);
  assert.match(html, /data-action="work-film-at"[^>]*data-id="64.5"[^]*At 1:04/);
  assert.match(words(html), /1 of 2 points was seen working in a browser\..*Seen working.*Not seen working: "Locked" was not on the page/);
  assert.match(html, /An order can be <strong>saved<\/strong>/);
  assert.match(html, /click <strong>Save<\/strong>, &quot;Order &lt;saved&gt;&quot;/, 'what an agent wrote stays text');
  assert.match(html, /alt="The screen before the change"[^]*alt="The screen after the change"/);
});

test('what was not shown can go back to the agents, with what the browser found', () => {
  assert.match(part({}, { canSendBack: true }), /data-action="work-send-back-unseen"[^>]*data-id="42"[^]*Send back and name it/);
  assert.doesNotMatch(part(), /work-send-back-unseen/, 'a reader cannot send work back');
  assert.doesNotMatch(part({ criteria: [saved] }, { canSendBack: true }), /work-send-back-unseen/);
  assert.deepEqual(notSeenWorking(entry()), [locked]);
  assert.equal(notSeenWorkingNote([locked]), 'A browser followed your steps and did not see this working:\n- A locked order stays as it is. What the browser found: "Locked" was not on the page. The steps were: /orders/7.\nMake it work, or correct the steps in the pull request when they are wrong.');
});

test('without a film the page says why, and never calls the agent’s word a proof', () => {
  const claims = [{ doneWhen: 'An order can be saved', proof: 'a test' }];
  const missing = part({ state: 'missing', reason: 'the preview did not start', jobUrl: 'https://git.example/jobs/9', film: undefined, before: undefined, after: undefined, criteria: claims });
  assert.match(words(missing), /There is no film of this change: the preview did not start\. Open the CI job/);
  assert.match(words(missing), /Said by the agent, not shown/);
  assert.doesNotMatch(missing, /<video|<img|Seen working/);
  assert.doesNotMatch(part({ state: 'missing', jobUrl: 'javascript:alert(1)' }), /javascript:/);
  const described = part({ state: 'described', film: undefined, before: undefined, after: undefined, criteria: claims });
  assert.match(words(described), /How to check it Nothing filmed this change\. The agent wrote how you can check each point yourself\./);
});

const tested = (doneWhen, test, extra = {}) => ({ doneWhen, proof: `\`${doneWhen}\``, result: 'not_tried', test, ...extra });
const withoutPage = (criteria, extra = {}) => ({ film: undefined, before: undefined, after: undefined, note: 'No page shows this change', criteria, ...extra });

test('a change without a page shows what its tests did, and claims no browser', () => {
  const one = words(part(withoutPage([tested('A total is right', 'passed'), tested('An order is refused', 'failed', { note: 'expected 409, got 200' }), tested('A retry is safe', 'not_run')])));
  assert.match(one, /What the tests say No browser went through this change\. 1 of 3 points has a test that passed\. No page shows this change\./);
  assert.match(one, /A total is right Its test passed.*An order is refused Its test failed: expected 409, got 200.*A retry is safe Its test did not run/);
  assert.doesNotMatch(one, /See it working|seen working|Not tried/i);
  assert.match(words(part(withoutPage([tested('A total is right', 'passed'), tested('A retry is safe', 'passed')]))), /Every point has a test that passed\./);
  assert.match(words(part(withoutPage([tested('A total is right', 'passed'), { doneWhen: 'It is fast', result: 'not_tried' }]))), /1 of 2 points has a test that passed\..*It is fast Not tried/);
  assert.match(part(withoutPage([tested('A total is right', 'passed')])), /row-item" data-tone="success"/, 'a tick');
});

test('a change with a page and a job behind it counts both, and only a check that passed', () => {
  assert.match(words(part({ criteria: [saved, tested('The mail is sent', 'passed')] })), /See it working .*Every point was proven: 1 seen working in a browser, 1 by a test that passed\./);
  assert.match(words(part({ criteria: [saved, locked, tested('The mail is sent', 'passed')] })), /2 of 3 points were proven: 1 seen working in a browser, 1 by a test that passed\./);
  assert.match(words(part({ criteria: [{ ...saved, test: 'passed' }, tested('The mail is sent', 'not_run')] })), /1 of 2 points was seen working in a browser\./);
});

test('a test that failed outweighs a browser that saw it work, and can go back to the agents', () => {
  const verdicts = [[{}, ''], [{ result: 'not_tried' }, 'not_tried'], [{ result: 'shown', test: 'passed' }, 'shown'], [{ result: 'shown', test: 'not_run' }, 'shown'], [{ result: 'shown', test: 'failed' }, 'test_failed'], [{ result: 'not_shown', test: 'passed' }, 'not_shown'], [{ result: 'not_tried', test: 'passed' }, 'test_passed'], [{ test: 'not_run' }, 'test_not_run']];
  for (const [criterion, verdict] of verdicts) assert.equal(verdictOf(criterion), verdict, JSON.stringify(criterion));
  const failed = tested('An order is refused', 'failed', { note: 'expected 409, got 200' }), passed = tested('A total is right', 'passed');
  const mixed = entry({ criteria: [passed, failed, locked] });
  assert.deepEqual(notSeenWorking(mixed), [failed, locked]);
  assert.match(part({ criteria: [passed, failed] }, { canSendBack: true }), /Send back and name it/);
  assert.equal(notSeenWorkingNote([failed]), 'The test of this failed in the pipeline:\n- An order is refused. The test is: `An order is refused`. What the pipeline said: expected 409, got 200.\nMake it work, and change the test only when the test is wrong.');
  assert.match(notSeenWorkingNote([failed, locked]), /^A browser followed your steps[^]*A locked order[^]*wrong\.\n\nThe test of this failed[^]*An order is refused/);
});

test('while the film is being made nobody is asked anything', () => {
  const html = part({ state: 'making', film: undefined }, { canSendBack: true });
  assert.match(words(html), /The film of this change is being made\. You are asked to review when it is ready\./);
  assert.doesNotMatch(html, /<video|<ul|work-send-back/);
  assert.equal(filmBeingMade(entry({ state: 'making' })), true);
  assert.equal(filmBeingMade(entry()), false);
});

test('a proof of an earlier commit says so', () => {
  assert.match(words(part({}, {}, false)), /This is about an earlier commit, a1b2c3d4 ?\. The pull request changed after it\./);
  assert.doesNotMatch(part(), /earlier commit/);
});

test('nothing shows before it loads and where the pull request names no proof', () => {
  for (const none of [null, undefined, { data: null, error: { message: 'x' } }, { data: { proof: null, current: true } }]) assert.equal(shownPart(none, { id: '42' }), '');
});

test('a condition of the task that the pull request does not name stays on the list', () => {
  const conditions = ['An order can be saved.', 'The export still works'];
  assert.deepEqual(notNamed(conditions, entry()), ['The export still works'], 'markup, case and punctuation do not matter');
  assert.deepEqual(notNamed(conditions, null), conditions);
});

function page({ src = '/film', currentTime = 0, paused = true } = {}) {
  const film = { id: 'film-42', currentTime, paused, played: 0, getAttribute: () => src, play() { this.played += 1; this.paused = false; return Promise.resolve(); }, replaceWith(other) { document.film = other; } };
  const document = { film, fullscreenElement: null, querySelector: () => document.film, getElementById: id => document.film?.id === id ? document.film : null };
  return { document, film };
}

test('a film that plays goes on after the page is drawn again', () => {
  const { document, film } = page({ currentTime: 12, paused: false });
  const again = holdFilm(document);
  document.film = page().film;
  document.film.replaceWith = other => { document.film = other; };
  again();
  assert.equal(document.film, film);
  assert.equal(film.played, 1);
});

test('a film nobody started, and one of another change, make room for what is drawn', () => {
  for (const [shown, drawn] of [[{}, {}], [{ currentTime: 5 }, { src: '/newer-film' }]]) {
    const { document } = page(shown);
    const again = holdFilm(document);
    const next = page(drawn).film;
    document.film = next;
    again();
    assert.equal(document.film, next);
  }
});

test('a chapter plays the film from its second', () => {
  const { document, film } = page();
  playFilmAt(64.5, document);
  assert.deepEqual([film.currentTime, film.played], [64.5, 1]);
  assert.equal(filmFillsScreen(document), false);
  document.fullscreenElement = film;
  assert.equal(filmFillsScreen(document), true);
  assert.equal(filmFillsScreen({ querySelector: () => null, fullscreenElement: null }), false);
});
