import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { unpackMaterial } from '../src/refinement/files.ts';
import { pdfText } from '../src/refinement/pdf.ts';
import { languageOf } from '../src/refinement/language.ts';
import { loggedReason, StructuredModel } from '../src/refinement/model.ts';
import { modelStandIn, plannerAnswers } from './refiner-stand-in.ts';
import { text, zipOf, planner, settings, agency } from './refinement-support.ts';

test('a second project whose files have the same names does not overwrite the first, and a newer version does', async t => {
  const { operator: { call, drop } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  const other = await drop(id, 'site.zip', zipOf({ 'site/package.json': '{"name":"site"}', 'site/a.ts': '1', 'site/b.ts': '2' }));
  assert.deepEqual(other.body.refinement.materials.map(({ path }) => path), ['src/pages/Visits.tsx', 'package.json', 'site/package.json', 'a.ts', 'b.ts']);
  const newer = await drop(id, 'planner.zip', zipOf({ ...planner, 'planner/package.json': '{"name":"planner","version":"2"}' }));
  assert.equal(newer.body.refinement.materials.length, 5);
});

test('a mail, a long table and a compressed zip are read as text', () => {
  const mail = unpackMaterial('hours.eml', 'context', Buffer.from('Subject: Hours\r\nFrom: a@example.com\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nThe rate is 95 an hour.'));
  assert.match(mail.files[0].content.toString(), /The rate is 95 an hour/);
  const table = unpackMaterial('list.csv', 'context', Buffer.from(`name;kind\n${Array.from({ length: 500 }, (_, at) => `Machine ${at};${at % 2 ? 'boiler' : 'pump'}`).join('\n')}`)).files[0].content.toString();
  assert.match(table, /500 rows/);
  assert(table.length < 6000);
  const name = text('note.md'), content = deflateRawSync(Buffer.from('# Hello'));
  const local = Buffer.alloc(30), central = Buffer.alloc(46), end = Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(content.length, 18); local.writeUInt32LE(7, 22); local.writeUInt16LE(name.length, 26);
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10); central.writeUInt32LE(content.length, 20); central.writeUInt32LE(7, 24); central.writeUInt16LE(name.length, 28);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 10); end.writeUInt32LE(46 + name.length, 12); end.writeUInt32LE(30 + name.length + content.length, 16);
  assert.equal(unpackMaterial('x.zip', 'context', Buffer.concat([local, name, content, central, name, end])).files[0].content.toString(), '# Hello');
});

test('an endpoint that refuses a JSON schema gets the shape in words, and a broken reply is asked for once more', async t => {
  const world = await modelStandIn();
  t.after(() => world.close());
  const model = new StructuredModel(settings(world.url));
  world.refuseSchema = true;
  const heard: string[] = [];
  const question = { name: 'outline', system: 'You divide the work.', parts: [{ text: 'x' }], schema: { type: 'object' } };
  const { value } = await model.ask({ ...question, onText: soFar => heard.push(soFar) });
  assert.equal((value.epics as unknown[]).length, 2);
  assert(heard.length > 1);
  assert.match(world.asked[0].system, /Answer with one JSON object/);
  let times = 0;
  world.answers.outline = asked => (times += 1) === 1 ? 'Sorry, here it is' : plannerAnswers.outline(asked);
  assert.equal((await model.ask(question)).use.inputTokens, 200);
  world.answers.outline = () => 'never';
  await assert.rejects(model.ask(question), { code: 'bad_reply' });
  world.status = 429;
  await assert.rejects(model.ask(question), { code: 'rate_limited' });
  world.status = 400;
  const logged = t.mock.method(console, 'error', () => {});
  await assert.rejects(model.ask(question), { code: 'refused', message: /trying again does not help/ });
  assert.deepEqual(JSON.parse(String(logged.mock.calls[0].arguments[0])), { level: 'error', event: 'refiner.refused', model: model.model, question: 'outline', status: 400, code: 'refused', reason: 'refused' });
});

test('the log says why the gateway refused, without the key and without the material', () => {
  const parts = [{ text: 'Anna said the hours go to the ledger every night, except on Sunday.' }];
  const said = (message: string) => loggedReason(JSON.stringify({ error: { message } }), { parts }, ['the-secret-key']);
  assert.equal(said('temperature is not supported for the-secret-key'), 'temperature is not supported for [redacted]');
  assert.doesNotMatch(said('invalid input: said the hours go to the ledger every night'), /ledger/);
  assert.equal(loggedReason('upstream says no', { parts }, []), 'upstream says no');
  assert.equal(said(`busy for key ${'0a'.repeat(32)} now`), 'busy for key [left out] now');
});

test('the Stories follow the language of what was said, until a person chooses', async t => {
  const text = (value: string) => () => value;
  const dutch = 'De klant wil dat het overzicht niet te vol wordt. Een monteur moet zijn bonnen ook onderweg zien, maar geen prijzen.';
  assert.equal(languageOf([{ path: 'gesprek.txt', origin: 'context', text: text(dutch) }, { path: 'a.html', origin: 'prototype', text: text('<p>The customer and you will have the list when they are there, not every day.</p>') }]), 'nl');
  assert.equal(languageOf([{ path: 'a.html', origin: 'prototype', text: text(`<script>the and you are not</script><p>${dutch}</p>`) }]), 'nl');
  assert.equal(languageOf([{ path: 'a.tsx', origin: 'prototype', text: text('export const x = 1') }]), null);

  const { operator: { call, drop } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner', language: 'en' })).body.refinement;
  await drop(id, 'gesprek.txt', dutch);
  const { language, languageFrom } = (await call('GET', `/${id}`)).body.refinement;
  assert.deepEqual([language, languageFrom], ['nl', 'material']);
  assert.equal((await call('PATCH', `/${id}`, { language: 'fr' })).body.refinement.language, 'fr');
  await drop(id, 'nog-een.txt', dutch);
  assert.equal((await call('GET', `/${id}`)).body.refinement.language, 'fr');
});

const pdfOf = (lines: string[]) => {
  const drawn = lines.length ? `BT /F1 12 Tf 40 700 Td ${lines.map(line => `(${line}) Tj 0 -16 Td`).join(' ')} ET` : '';
  const objects = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 800]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>', `<</Length ${drawn.length}>>stream\n${drawn}\nendstream`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'];
  let written = '%PDF-1.4\n';
  const places = objects.map((object, index) => { const place = written.length; written += `${index + 1} 0 obj${object}endobj\n`; return place; });
  const start = written.length;
  return Buffer.from(`${written}xref\n0 6\n0000000000 65535 f \n${places.map(place => `${String(place).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${start}\n%%EOF`);
};

test('a PDF gives its text, and a scan or a broken file gives none', async () => {
  assert.equal(await pdfText(pdfOf(['Work order 31877', 'hours go to the ledger every night'])), 'Work order 31877\nhours go to the ledger every night');
  assert.equal(await pdfText(pdfOf([])), '');
  assert.equal(await pdfText(Buffer.from('%PDF-1.4 broken')), '');
});

test('a model that refuses a PDF gets its text, and only a scan stays unread', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.refuseFiles = true;
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await drop(id, 'work-order.pdf', pdfOf(['Work order 31877', 'hours go to the ledger every night']));
  await drop(id, 'scan.pdf', pdfOf([]));
  await call('POST', `/${id}/read`);
  const read = await rested(id);
  assert.equal(read.failure, null);
  assert.deepEqual(read.facts.map(fact => fact.evidence), [[{ path: 'work-order.pdf', quote: 'hours go to the ledger every night' }]]);
  assert.deepEqual(read.unread.map(({ path }) => path), ['scan.pdf']);
  assert.match(read.unread[0].why, /no text to select/);
});
