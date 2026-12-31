import type { Ask } from '../ask/types.ts';
import type { PloegAskAllowance } from '../ploeg.ts';
import type { User } from '../types.ts';
import { money } from '../../public/core/format.js';
import { costStatusWord } from '../../public/core/states.js';

/** The part of the Ask service a side chat calls (system ADR-0031). The host never answers a question itself. */
export interface ChatAskService {
  ask(user: User, workItemId: string, question: unknown, audience?: 'internal', request?: ChatAskRequest): Promise<Ask>;
  about(user: User, workItemId: string): Promise<{ asks: Ask[]; allowance: PloegAskAllowance | null }>;
}

/** How the Ask service may answer: `recordOnly` from the record alone, refused with `ask_needs_model` when only a model could; `model` with a model call. `selection` is what the person had selected, passed as context of the question. */
export type ChatAskRequest = { model?: boolean; recordOnly?: boolean; selection?: string };

/** What a side chat keeps of one Ask to render it again: which Ask, the question, and the allowance Ploeg reported right after it. The answer stays in the Ask store. */
export type ChatAskEntry = { askId: string; turnId?: string; text: string; at: string; allowance: { remainingUsd: number; limitUsd: number; resetAt: string } | null };

/** The day an Ask Allowance resets, as the chat writes it. */
export const resetDay = (iso: string) => { const at = new Date(iso); return Number.isFinite(at.getTime()) ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(at) : 'an unknown date'; };

function spendLine(ask: Ask, entry: ChatAskEntry): string {
  const source = ask.source ?? (ask.demo ? 'record' : 'model');
  if (ask.status === 'answered' && source === 'record') return ask.demo ? 'Demo · answered from the record · no model call, nothing spent' : 'Answered from the Work Item\'s record · no model call, nothing spent';
  if (ask.demo) return 'Demo · no model call, nothing spent';
  if (ask.status === 'refused') return !ask.failureCode || ask.failureCode === 'allowance_used_up' ? 'Nothing was charged. An administrator can raise the allowance.' : 'Nothing was charged.';
  if (ask.status !== 'answered' && ask.costStatus === 'settled' && ask.costUsd === 0) return 'Nothing was charged.';
  if (!ask.ploegAskId) return '';
  const cost = ask.costUsd === null ? `cost ${costStatusWord('unknown')}` : `${money(ask.costUsd)}${ask.costStatus === 'settled' ? '' : ` (${costStatusWord(ask.costStatus)})`}`;
  const left = entry.allowance ? ` · ${money(entry.allowance.remainingUsd)} of ${money(entry.allowance.limitUsd)} left this month, until ${resetDay(entry.allowance.resetAt)}` : '';
  return `${cost}${left}`;
}

/** The Markdown an Ask shows in the chat: a badge that says the team never read it, the answer or why there is none, and its spend. */
export function askMarkdown(ask: Ask | undefined, entry: ChatAskEntry): string {
  if (!ask) return `**Ask** · not sent to the team\n\nThis Ask is no longer stored.`;
  const body = ask.status === 'answered' ? ask.answer
    : ask.status === 'answering' ? 'No answer arrived: the workbench stopped while it was asking. Ask again.'
    : ask.status === 'refused' ? `Not answered. ${ask.failure ?? 'Ploeg refused the question.'}`
    : `Not answered. ${ask.failure ?? 'The question could not be answered.'}${ask.retryable ? ' Send `/ask` again to retry.' : ''}`;
  const cut = ask.status === 'answered' && ask.cutOff ? '\n\n*The model stopped at its length limit, so this answer may be cut off.*' : '';
  const spend = spendLine(ask, entry);
  return [`**Ask** · not sent to the team`, `${body}${cut}`, spend ? `*${spend}*` : ''].filter(Boolean).join('\n\n');
}

/** Asks the questions of side chats through the Ask service. */
export class ChatAsks {
  service?: ChatAskService;

  /** Asks a question about a Work Item through the Ask service, as `request` allows, and reads the allowance left after it. */
  async askAbout(user: User, workItemId: string, question: string, request?: ChatAskRequest): Promise<{ ask: Ask; allowance: ChatAskEntry['allowance'] }> {
    if (!this.service) throw new Error('Asking is not possible: this workbench does not answer Asks.');
    const ask = await (request ? this.service.ask(user, workItemId, question, 'internal', request) : this.service.ask(user, workItemId, question));
    if (ask.demo || ask.status === 'refused' || !ask.ploegAskId) return { ask, allowance: null };
    const about = await this.service.about(user, workItemId).catch(() => undefined);
    const fresh = about?.asks.find(item => item.id === ask.id) ?? ask;
    const allowance = about?.allowance ? { remainingUsd: about.allowance.remainingUsd, limitUsd: about.allowance.limitUsd, resetAt: about.allowance.resetAt } : null;
    return { ask: fresh, allowance };
  }
}
