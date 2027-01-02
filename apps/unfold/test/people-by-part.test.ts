import assert from 'node:assert/strict';
import { test } from 'node:test';
import { peopleByPart } from '../src/refinement/people-by-part.ts';

const people = [
  { name: 'Planner', who: ['Anna Berg'], needs: '' }, { name: 'boekhouder', who: ['Bo'], needs: '' }, { name: 'eigenaar', who: ['dhr. K. de Vries'], needs: '' },
  { name: 'bakker', who: ['Omar Said', 'Lies Mol'], needs: '' }, { name: 'hoofd inkoop', who: ['Femke'], needs: '' }, { name: 'Bezoeker', needs: '' },
];
const speaking = (language: string, more: Partial<Parameters<typeof peopleByPart>[0]> = {}) => peopleByPart({ people, client: 'Bakkerij De Korst', language, said: [], ...more });

test('a text for the client says what somebody is instead of their name', () => {
  const { mend } = speaking('nl');
  const reads = {
    'Anna belt de winkels, en Bo maakt de factuur.': 'De planner belt de winkels, en de boekhouder maakt de factuur.',
    'De lijst komt van Anna Berg. Anna kijkt hem na.': 'De lijst komt van de planner. De planner kijkt hem na.',
    'Femke keurt elke bestelling goed': 'Het hoofd inkoop keurt elke bestelling goed',
    'Elke bestelling gaat langs Omar': 'Elke bestelling gaat langs een bakker',
    'Meneer De Vries tekent het contract': 'De eigenaar tekent het contract',
  };
  for (const [text, mended] of Object.entries(reads)) assert.equal(mend(text), mended);
  const english = speaking('en', { people: [{ name: 'Planner', who: ['Anna Berg'], needs: '' }, { name: 'owner', who: ['Bo', 'Kim'], needs: '' }] });
  assert.equal(english.mend("Anna's list goes to Bo."), "The planner's list goes to an owner.");
});

test('a name beside the part of the same person is that part once', () => {
  const { mend } = speaking('nl');
  for (const text of ['De planner Anna belt', 'De planner (Anna) belt', 'De planner, Anna, belt', 'Anna, de planner, belt', 'Anna (planner) belt', 'Anna als planner belt', 'Planner Anna Berg belt']) assert.equal(mend(text), 'De planner belt');
  assert.equal(mend('Het contract wordt getekend door Bo, de boekhouder.'), 'Het contract wordt getekend door de boekhouder.');
});

test('a text stays as it is where a part would not read or would be a guess', () => {
  const { mend, named } = speaking('nl', { client: 'Bo Brood', said: ['elke anna is een munt'] });
  for (const text of ['Bo Brood bestelt elke dag', 'Bo bestelt elke dag', 'Anna telt mee']) assert.equal(mend(text), text, 'a name of the client or an ordinary word');
  for (const text of ['Omar en Lies bakken samen', "Femke's lijst is leidend", 'Femke-lijst', 'Femke Visser werkt elders', 'Femketje']) assert.equal(speaking('nl').mend(text), text);
  assert.equal(speaking('de').mend('Anna ruft an'), 'Anna ruft an', 'another language puts other words before a part');
  assert.equal(speaking('nl', { people: [{ name: 'planner', who: ['Anna'], needs: '' }, { name: 'bakker', who: ['Anna Mol'], needs: '' }] }).mend('Anna belt'), 'Anna belt', 'two people with one first name');
  assert.equal(speaking('nl', { people: [{ name: 'planner', who: ['Wil'], needs: '' }] }).mend('Wil je dit zien?'), 'Wil je dit zien?');
  assert.deepEqual(named(['Omar en Lies bakken samen', 'Bo telt']), [{ who: 'Bo', part: 'boekhouder' }, { who: 'Omar Said', part: 'bakker' }, { who: 'Lies Mol', part: 'bakker' }]);
});

test('a reason leaves out what somebody literally said, unless nothing else says why', () => {
  const { reason } = speaking('nl');
  assert.equal(reason("Anna noemde dit voor later. Anna: 'Nou ja. Ooit, misschien.' Het kan zonder."), 'De planner noemde dit voor later. Het kan zonder.');
  assert.equal(reason('Anna zei “laat maar”.'), 'De planner zei “laat maar”.');
  assert.equal(reason("De knop 'alles wissen' is niet nodig. Het kan per regel."), "De knop 'alles wissen' is niet nodig. Het kan per regel.", 'the words of a button are nobody’s own');
  assert.equal(reason("De foto's komen 's ochtends. Bo telt ze."), "De foto's komen 's ochtends. De boekhouder telt ze.");
});
