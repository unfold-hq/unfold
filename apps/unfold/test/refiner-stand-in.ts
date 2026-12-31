import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

type Json = Record<string, unknown>;
export type AskedModel = { name: string; system: string; text: string; schema: boolean; pictures: number };
export type StandIn = { url: string; asked: AskedModel[]; answers: Record<string, (asked: AskedModel) => Json | string | Promise<Json | string>>; refuseSchema: boolean; refuseFiles: boolean; status: number; close: () => Promise<void> };

const quoteOf = (text: string, words: string) => text.includes(words) ? words : '';
const story = (id: string, title: string, more: Json = {}): Json => ({ id, title, role: 'planner', want: 'to see every visit of today', soThat: 'nobody waits for a technician', value: { outcome: 'Fewer missed visits', basis: 'client' }, kind: 'crud', worth: 'must', clarity: 'clear', size: 'normal', acceptance: ['A visit without a technician stands at the top', 'An empty day says so'], outOfScope: ['Planning by itself'], systems: [], evidence: [{ path: 'src/pages/Visits.tsx', quote: 'All visits of today' }, { path: 'src/pages/Visits.tsx', quote: 'words nobody wrote' }], assumes: ['q-1'], dependsOn: [], ...more });

/** An answer about the numbered sentences the question asks for, with the points `say` finds in each. */
export function sentencesSaying(text: string, say: (asked: { number: number; sentence: string }) => Json[]): Json {
  const range = text.match(/The numbers: (\d+) to (\d+)\./), list = text.match(/These numbers have no entry yet: ([\d, ]+)\./);
  const wanted = range ? Array.from({ length: Number(range[2]) - Number(range[1]) + 1 }, (_, index) => Number(range[1]) + index) : (list?.[1] ?? '').split(', ').map(Number);
  return { sentences: wanted.map(number => ({ number, points: say({ number, sentence: text.match(new RegExp(`^${number}\\. (.*)$`, 'm'))?.[1] ?? '' }) })) };
}

/** An answer that gives every numbered text again, as `again` has it or else as it was. */
export const writtenAgain = (again: Record<string, string>): StandIn['answers'][string] => ({ text }) => ({ texts: [...text.matchAll(/^(\d+)\. (.*)$/gm)].map(([, number, was]) => ({ number: Number(number), text: again[was] ?? was })) });
/** An answer that calls the versions in `correct` correct, and the other one of each pair wrong. */
export const versionsIn = (correct: readonly string[]): StandIn['answers'][string] => ({ text }) => ({ entries: [...text.matchAll(/^(\d+)\.\na: (.*)\nb: (.*)$/gm)].map(([, number, a, b]) => ({ number: Number(number), because: 'The form', right: correct.includes(a) ? 'a' : correct.includes(b) ? 'b' : 'neither' })) });

/** What the stand-in says for the small planner prototype of the tests when a test gives no other answer. */
export const plannerAnswers: StandIn['answers'] = {
  lines: ({ text }) => sentencesSaying(text, ({ sentence }) => /hours go to the ledger every night/i.test(sentence) ? [{ point: 'Hours go to the ledger every night', kind: 'decided' }] : []),
  facts: ({ text }) => ({ facts: text.includes('ledger') ? [{ point: 'Hours go to the ledger every night', kind: 'decided', quote: quoteOf(text, 'hours go to the ledger every night') }] : [] }),
  essence: () => ({
    purpose: 'Planners see at once which visit has no technician.',
    people: [{ name: 'Planner', needs: 'one list of today' }],
    core: ['A planner gives every visit a technician'],
    screens: [{ name: 'Visits', does: 'Shows the visits of today', evidence: [{ path: 'src/pages/Visits.tsx', quote: 'All visits of today' }] }],
    hidden: [{ what: 'Hours to the ledger', why: 'It was said and no screen shows it', evidence: [] }],
    setAside: [{ what: 'Weather widget', why: 'Nobody asked for it', evidence: [] }],
    questions: [{ ask: 'Which ledger is it?', why: 'The link depends on it', proposal: 'The one they use now', options: ['The one they use now', 'A new one'], weight: 'high', evidence: [] }, { ask: 'Who may change a visit?', why: 'It decides the rights', proposal: 'Every planner', options: ['Every planner', 'Only the lead'], weight: 'normal', evidence: [] }],
  }),
  outline: () => ({ epics: [
    { title: 'Planning', outcome: 'A planner runs the day', stories: [{ title: 'Visits: list of today', kind: 'crud', worth: 'must', covers: ['c-1', 's-1'], files: ['src/pages/Visits.tsx'] }] },
    { title: 'Ledger', outcome: 'Hours arrive by themselves', stories: [{ title: 'Ledger: hours every night', kind: 'external-write', worth: 'should', covers: ['h-1'], files: [] }] },
  ] }),
  pages: () => ({ pages: [] }),
  quotes: () => ({ quotes: [] }),
  mending: () => ({ texts: [] }),
  heard: () => ({ heard: [] }),
  prototype: () => ({ found: [] }),
  placing: () => ({ points: [] }),
  joining: () => ({ missing: [] }),
  combing: () => ({ steps: [] }),
  lacking: () => ({ steps: [] }),
  sizing: () => ({ stories: [] }),
  ordering: () => ({ stories: [] }),
  answering: () => ({ answers: [] }),
  adding: () => ({ answers: [] }),
  comparing: () => ({ clashes: [] }),
  checking: () => ({ wrong: [] }),
  proofreading: () => ({ texts: [] }),
  choosing: () => ({ entries: [] }),
  words: () => ({ words: [] }),
  merging: () => ({ groups: [] }),
  holding: ({ text }) => ({ stories: [...text.matchAll(/^(st-\d+) /gm)].map(([, id]) => ({ id, because: 'The answer says so', first: 'no' })) }),
  keeping: () => ({ entries: [] }),
  splitting: () => ({ stories: [] }),
  stories: ({ text }) => ({ stories: [...text.matchAll(/\bst-\d+\b/g)].map(([id]) => id).filter((id, index, all) => all.indexOf(id) === index).map(id => story(id, id === 'st-1' ? 'st-1 Visits: list of today' : 'Ledger: hours every night')) }),
  wish: ({ text }) => text.includes('The answer:') || !text.includes('something with maps')
    ? { title: 'Visits on a map', question: '', options: [], already: [], epic: 'new', epicTitle: 'Map', epicOutcome: 'A planner sees where everyone is', stories: [{ ...story('n-1', 'Map: visits of today'), covers: [], dependsOn: ['st-1'] }, { ...story('n-2', 'Map: technicians on it'), covers: [], dependsOn: ['n-1'] }], changes: [{ story: 'st-1', check: 'A visit opens on the map' }] }
    : { title: 'Something with maps', question: 'Only to look at, or also to plan on?', options: ['Only to look at', 'Also to plan on'], already: [], epic: 'e-1', epicTitle: '', epicOutcome: '', stories: [], changes: [] },
  revision: () => ({ stories: [{ ...story('', 'Visits: list with a filter'), covers: ['s-1'] }] }),
};

/** An OpenAI-compatible endpoint that answers as `answers` says, a few words at a time, and remembers what it was asked. */
export async function modelStandIn({ pause = 0 } = {}): Promise<StandIn> {
  const world: StandIn = { url: '', asked: [], answers: { ...plannerAnswers }, refuseSchema: false, refuseFiles: false, status: 200, close: async () => {} };
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    const refuse = (status: number, message: string) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ error: { message } }));
    if (world.status !== 200) return refuse(world.status, 'refused');
    if (world.refuseSchema && body.response_format) return refuse(400, 'response_format json_schema is not supported');
    const parts = body.messages[1].content as Json[];
    if (world.refuseFiles && parts.some(part => part.type === 'file')) return refuse(400, 'Unknown part type: file');
    const system = body.messages[0].content as string;
    const name = body.response_format?.json_schema.name ?? Object.keys(plannerAnswers).find(key => ({ heard: /Find only what the client said about time and money/, checking: /Name only the sentences that are wrong/, proofreading: /Give every one of them again in correct/, choosing: /holds the same text twice/, words: /the words between \*\* and \*\* are wrong/, mending: /words named in front of it/, lines: /It is cut into numbered sentences/, facts: /You read one piece of the context/, essence: /strip it down/, outline: /You divide the work/, pages: /The pages below are not among them/, quotes: /Find for each point the words/, prototype: /You read one part of the code/, placing: /some points are in none/, comparing: /Find the pairs that do not go together/, sizing: /hold so many checks/, ordering: /You plan the order in which/, answering: /No Story says that it goes by one of these answers/, adding: /found no Story that builds what these answers ask/, joining: /nobody can fill in/, merging: /cut too small/, keeping: /An answer can ask for such a thing all the same/, holding: /whether it is in the first version when that answer holds/, splitting: /an estimate would come out too low/, stories: /write out the Stories/, wish: /asks for one thing more/, revision: /remark about one Story/ })[key]!.test(system))!;
    const asked = { name, system, text: parts.filter(part => part.type === 'text').map(part => part.text).join('\n'), schema: Boolean(body.response_format), pictures: parts.filter(part => part.type === 'image_url').length };
    world.asked.push(asked);
    const given = await world.answers[name](asked), one = body.response_format?.json_schema.schema.properties?.story;
    const answer = one && typeof given === 'object' ? { story: (given as { stories: Json[] }).stories[0] } : given;
    const text = typeof answer === 'string' ? answer : JSON.stringify(answer);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (let at = 0; at < text.length && !res.destroyed; at += 40) {
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: text.slice(at, at + 40) } }] })}\n\n`);
      if (pause) await new Promise(resolve => setTimeout(resolve, pause));
    }
    res.end(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 50 } })}\n\ndata: [DONE]\n\n`);
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  world.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  world.close = () => new Promise(resolve => { server.closeAllConnections(); server.close(() => resolve()); });
  return world;
}
