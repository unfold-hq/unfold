import { randomBytes } from 'node:crypto';
import { clip } from '../action-text.ts';
import { projectNoteLimits } from '../client-projects.ts';
import { dollars } from '../hand-off-spend.ts';
import { startChoice } from '../mcp-start-work.ts';
import type { StartOptions } from '../start-work.ts';
import type { ChatTool, ChatToolbox, ToolAnswer } from '../chat/service.ts';
import type { User } from '../types.ts';
import type { Offer } from './types.ts';

type Json = Record<string, any>;

/** The tool with which the model keeps something for all later work in a project. */
export const noteTool = 'keep_note';
export const startTool = 'unfold_start_work';
const reading = new Set(['unfold_get_work', 'unfold_find_work']);
const buttons: Record<string, string> = {
  [startTool]: 'Start', unfold_answer_question: 'Send answer', unfold_retry_work: 'Try again', unfold_add_note: 'Send note', unfold_stop_work: 'Stop it', unfold_approve_work: 'Approve', unfold_reject_work: 'Reject', [noteTool]: 'Keep this',
};
const keepNote: ChatTool = {
  name: noteTool, title: 'Keep a note', readOnly: true,
  description: 'Keep one thing the person decided that holds for all later work in this project, such as a rule, a preference or a choice between two ways. Every agent that starts here reads it from then on. Not for one task, and not for how things stand.',
  inputSchema: { type: 'object', properties: { text: { type: 'string', description: `The decision in one sentence, at most ${projectNoteLimits.characters} characters` } }, required: ['text'], additionalProperties: false },
};
const startDescription = 'Put one piece of work ready to start in this project: agents build it on a branch of its own and open a pull request. The person sees the title and the brief and presses Start.';

const shownToThem = 'Not started and not sent. The person sees this as a card with a button, and decides. Once every card is there, answer with one short sentence: that it is ready, or what you assumed. Do not say that anything started, and do not list what the cards show.';

const plainly = (text: string) => text.replace(/^Unfold answered \d{3}: /, '').split(/(?<=[.!?])\s+/).filter(sentence => !/\bunfold_\w+/.test(sentence)).join(' ');

/** What one tool call did, in words for the person: what the answer says to an AI client about its own tools is left out. */
export function outcomeOf(tool: string, answer: ToolAnswer): { done: boolean; said: string; workItemId: string } {
  try {
    const { summary, done, result } = JSON.parse(answer.text) as Json;
    const did = answer.ok && done === true, workItemId = String(result?.workItemId ?? '');
    return { done: did, said: did && tool === startTool && workItemId ? `Work Item ${workItemId} started. You hear it here when it needs you.` : plainly(String(summary ?? '')), workItemId };
  } catch { return { done: false, said: plainly(answer.text), workItemId: '' }; }
}

/** What an offer asks the person, without the brief that stands above it already. */
export function askedOf(message: string, brief: string): string {
  const repeated = ` Brief: ${clip(brief, 1000)}`;
  return message.endsWith(repeated) ? message.slice(0, -repeated.length) : message;
}

/** Where a start happens and what it may cost, in one line, or '' when the start is not clear yet. */
export function startFacts(options: StartOptions | null, args: Json): string {
  const word = (value: unknown) => typeof value === 'string' ? value : '';
  const choice = options && startChoice(options, { project: word(args.project), repository: word(args.repository), team: word(args.team), agents: [...Array.isArray(args.agents) ? args.agents.map(word) : [], word(args.agent)].filter(Boolean) });
  if (!choice || typeof choice === 'string') return '';
  const budget = choice.project?.budgetUsd ?? null;
  return [choice.target.repository, `Team ${choice.team.id}`, ...[choice.agent, ...choice.versions].flatMap(agent => agent ? [agent.name] : []), budget === null ? 'within the budget of the Team' : `at most ${dollars(budget)} for one attempt`].filter(Boolean).join(' · ');
}

export const newOffer = (tool: string, args: Json, text: string, change: Partial<Offer> = {}): Offer => ({
  id: `of-${randomBytes(6).toString('hex')}`, tool, args, label: buttons[tool] ?? 'Yes', title: tool === startTool ? String(args.title ?? '') : '', brief: tool === startTool ? String(args.brief ?? '') : '', facts: '', text, state: 'open', said: '', workItemId: '', ...change,
});

function inProject(tool: ChatTool): ChatTool {
  if (tool.name !== startTool) return { ...tool, readOnly: true };
  const { project: _, ...properties } = tool.inputSchema.properties as Json;
  return { ...tool, description: startDescription, inputSchema: { ...tool.inputSchema, properties }, readOnly: true };
}

/**
 * The tools of a project's conversation. Reading runs at once. Anything that changes something becomes an offer that
 * goes to `put`: the person reads it under the answer and presses its button, so the model never waits for them. Work
 * the person lets start without asking is started and reported the same way.
 */
export function offeringToolbox(tools: ChatToolbox, projectId: string, options: StartOptions | null, put: (offer: Offer) => void): ChatToolbox {
  const before = new Set<string>();
  async function offer(user: User, name: string, given: Json): Promise<ToolAnswer> {
    const args = name === startTool ? { ...given, project: projectId } : given;
    const same = JSON.stringify([name, args]);
    if (before.has(same)) return { ok: true, text: shownToThem };
    if (name === noteTool) {
      const text = String(given.text ?? '').trim();
      if (!text || text.length > projectNoteLimits.characters) return { ok: false, text: `Write the decision in at most ${projectNoteLimits.characters} characters.` };
      put(newOffer(name, { text }, text));
      before.add(same);
      return { ok: true, text: shownToThem };
    }
    const plan = await tools.plan(user, name, args);
    if (plan.kind === 'answer') {
      const outcome = outcomeOf(name, plan.answer);
      if (outcome.done) put(newOffer(name, args, '', { state: 'done', said: outcome.said, workItemId: outcome.workItemId }));
      return plan.answer;
    }
    put(newOffer(name, args, askedOf(plan.message, String(args.brief ?? '')), name === startTool ? { facts: startFacts(options, args) } : {}));
    before.add(same);
    return { ok: true, text: shownToThem };
  }
  return {
    async list() { return [...(await tools.list()).filter(tool => reading.has(tool.name) || tool.name in buttons).map(inProject), keepNote]; },
    confirmsFirst: () => false,
    run: (user, name, args) => reading.has(name) ? tools.run(user, name, args) : offer(user, name, args),
    plan: (user, name, args) => tools.plan(user, name, args),
    perform: (user, name, args, requestState) => tools.perform(user, name, args, requestState),
  };
}
