import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { setTimeout as sleep } from 'node:timers/promises';
import { deciderSettings } from '../src/config.ts';
import { ChatDecider, type Decider } from '../src/decider/decider.ts';
import { deciderFailure } from '../src/decider/watch.ts';
import { messageText, progressQuestions } from '../src/tripwire/reader.ts';
import type { TranscriptEntry } from '../src/run-transcript.ts';
import { progressChecks, raiseScore } from '../public/core/checks.js';
import { alertRule, courseAlerts } from '../public/core/course-alert.js';

type Case = { name: string; language: string; calls: string | null; changedFrom: number | null; title: string; asks: string; since?: string[]; said: { text: string; means: string[] }[] };
type Hit = { check: string; score: number; at: string };
export type Judged = { name: string; expected: string | null; called: string[]; messages: { means: string[]; scores: Record<string, number> | null; failure: string; ms: number }[] };

/** The hand-written Runs a decider is measured on. */
export function deciderCases(): Case[] { return (JSON.parse(readFileSync(new URL('./decider/cases.json', import.meta.url), 'utf8')) as { runs: Case[] }).runs; }

/** Reads one Run to a decider the way the tripwire reader does, a minute between two messages, with the agent's own first change just before message `changedFrom`, and says for which problems a person would have been called. */
export async function judgeRun(decider: Decider, run: Case, clock: () => number = Date.now): Promise<Judged> {
  const started = Date.parse('2026-01-01T09:00:00Z');
  const hits: Hit[] = [];
  const ownWorkFrom = run.changedFrom === null ? null : started + run.changedFrom * 60_000 - 1000;
  const called = new Set<string>();
  const messages: Judged['messages'] = [];
  for (const [index, { text, means }] of run.said.entries()) {
    const now = started + index * 60_000;
    const entry = { seq: index + 1, at: new Date(now).toISOString(), kind: 'message', text } as TranscriptEntry;
    const asked = clock();
    try {
      const { scores } = await decider.ask(messageText(entry, run.title, [], run.asks, run.since), progressQuestions(), 'message');
      messages.push({ means, scores, failure: '', ms: clock() - asked });
      for (const check of progressChecks) hits.push({ check: check.key, score: scores[check.key] ?? 0, at: entry.at });
    } catch (error) {
      messages.push({ means, scores: null, failure: deciderFailure(error), ms: clock() - asked });
    }
    for (const alert of courseAlerts({ course: { running: true, share: 100, problems: [], ownWorkFrom }, checks: hits, now })) called.add(alert.problem);
  }
  return { name: run.name, expected: run.calls, called: [...called], messages };
}

/** What a person would have noticed over all Runs, and how each check scored on the messages themselves. */
export function summary(runs: readonly Judged[]) {
  const messages = runs.flatMap(run => run.messages);
  const answered = messages.filter(message => message.scores);
  const checks = progressChecks.map(({ key, label }) => {
    const says = (message: Judged['messages'][number]) => (message.scores?.[key] ?? 0) >= raiseScore;
    const meant = answered.filter(message => message.means.includes(key));
    return { key, label, meant: meant.length, found: meant.filter(says).length, wrong: answered.filter(message => !message.means.includes(key) && says(message)).length };
  });
  const astray = runs.filter(run => run.expected);
  const fine = runs.filter(run => !run.expected);
  return {
    checks,
    astray: astray.length, calledRight: astray.filter(run => run.called.includes(run.expected!)).length,
    fine: fine.length, calledForNothing: fine.filter(run => run.called.length).length,
    calledForSomethingElse: astray.filter(run => run.called.length && !run.called.includes(run.expected!)).length,
    unanswered: messages.length - answered.length, messages: messages.length,
    seconds: answered.length ? answered.reduce((sum, message) => sum + message.ms, 0) / answered.length / 1000 : 0,
  };
}

const title = (problem: string) => alertRule(problem)?.title ?? problem;

const usage = `Measures how well a decider reads what agents write, on ${deciderCases().length} made-up Runs, before runs.progress-checks lets it call people.

node scripts/decider-check.ts [--config <settings file>] [--base-url <url>] [--model <name>] [--key-env <variable>]
                              [--per-minute <requests>] [--timeout-seconds <seconds>] [--only <run,run>] [--json]

Without --config it reads the file UNFOLD_CONFIG names. The other options replace what its decider block says.`;

function settings(values: { config?: string; 'base-url'?: string; model?: string; 'key-env'?: string; 'per-minute'?: string }) {
  const file = values.config ?? process.env.UNFOLD_CONFIG;
  const configured = file ? (JSON.parse(readFileSync(file, 'utf8')) as { decider?: object }).decider : undefined;
  const given = { baseUrl: values['base-url'], model: values.model, keyEnv: values['key-env'], requestsPerMinute: values['per-minute'] && Number(values['per-minute']) };
  return deciderSettings({ ...configured, ...Object.fromEntries(Object.entries(given).filter(([, value]) => value)) }, 'live')!;
}

/** The same decider, asked at most `perMinute` times a minute, so that a provider's limit does not read as a bad answer. */
export function paced(decider: Decider, perMinute: number, clock: () => number = Date.now, rest: (ms: number) => Promise<unknown> = sleep): Decider {
  let next = 0;
  return {
    identity: decider.identity,
    async ask(...asked) {
      const wait = next - clock();
      if (wait > 0) await rest(wait);
      next = clock() + 60_000 / perMinute;
      return await decider.ask(...asked);
    },
  };
}

async function main(): Promise<number> {
  const { values } = parseArgs({ options: { config: { type: 'string' }, 'base-url': { type: 'string' }, model: { type: 'string' }, 'key-env': { type: 'string' }, 'per-minute': { type: 'string' }, 'timeout-seconds': { type: 'string' }, only: { type: 'string' }, json: { type: 'boolean' }, help: { type: 'boolean' } } });
  if (values.help) { console.log(usage); return 0; }
  let chosenDecider: ReturnType<typeof settings>;
  try { chosenDecider = settings(values); } catch (error) { console.error(`${(error as Error).message}\n\n${usage}`); return 2; }
  const { baseUrl, model, name, keyEnv, requestsPerMinute } = chosenDecider;
  const decider = paced(new ChatDecider({ baseUrl, model, name, key: () => process.env[keyEnv], ...(values['timeout-seconds'] ? { timeoutMs: Number(values['timeout-seconds']) * 1000 } : {}) }), requestsPerMinute);
  const chosen = deciderCases().filter(run => !values.only || values.only.split(',').includes(run.name));
  const asks = chosen.reduce((sum, run) => sum + run.said.length, 0);
  console.error(`Asking ${model} about ${asks} messages, at most ${requestsPerMinute} a minute: at least ${Math.ceil(asks / requestsPerMinute)} min.`);
  const judged: Judged[] = [];
  for (const run of chosen) {
    const result = await judgeRun(decider, run);
    judged.push(result);
    if (judged.length === 1 && result.messages.every(message => !message.scores)) { console.error(`${model} gave no usable answer to the first Run: ${result.messages[0]!.failure}. Nothing was measured.`); return 1; }
    const verdict = result.expected ? (result.called.includes(result.expected) ? 'called, rightly' : result.called.length ? 'called for something else' : 'missed') : (result.called.length ? 'called for nothing' : 'left alone, rightly');
    console.error(`${verdict.padEnd(26)}${run.name.padEnd(26)}${result.called.map(title).join('; ') || '-'}`);
  }
  const total = summary(judged);
  if (values.json) { console.log(JSON.stringify({ decider: { model }, total, runs: judged }, null, 2)); return 0; }
  console.log(`\n${model} read ${total.messages} messages of ${judged.length} made-up Runs, ${total.seconds.toFixed(1)} s each${total.unanswered ? `; ${total.unanswered} got no usable answer` : ''}.`);
  console.log(`Runs that went wrong: a person was called for ${total.calledRight} of ${total.astray}${total.calledForSomethingElse ? `, and for ${total.calledForSomethingElse} with the wrong reason` : ''}.`);
  console.log(`Runs that were fine: a person was called for nothing in ${total.calledForNothing} of ${total.fine}.\n`);
  for (const check of total.checks) console.log(`${check.label.padEnd(28)}found ${check.found} of ${check.meant} messages that said so, and ${check.wrong} that did not`);
  return 0;
}

if (process.argv[1] && import.meta.filename === process.argv[1]) process.exitCode = await main();
