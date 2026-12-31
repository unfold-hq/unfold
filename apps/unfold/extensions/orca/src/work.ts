import { waitingQuestions } from '../shared/public/core/blackboard.js';
import { ownWorkOf } from '../shared/public/core/own-work.js';
import { detailReason, passedChecksText, waitingGroup } from '../shared/public/core/reasons.js';
import { ciState, displayState, outcomeOf, runState, workItemState } from '../shared/public/core/states.js';
import { handBackOffer, takeControlOffer } from '../shared/public/core/take-over-rules.js';
import { usd } from '../shared/src/action-text.ts';
import { answerPlan, approvePlan, askedQuestion, handBackPlan, notePlan, rejectPlan, retryPlan, sendBackPlan, spentOf, stopPlan, takeOverPlan, WorkRefused, type SendChange, type WorkDone } from '../shared/src/work-plans.ts';
import { repositoryOf, toneOf, yourTurn } from './board.ts';
import { offerOf, ownActionsOf, ownWorkChange, ownWorkIn, wordsOf } from './own-work.ts';
import type { ActionKind, OwnStep, WorkAction, WorkQuestion, WorkRun, WorkStep, WorkView } from './contract.ts';

type Json = Record<string, any>;
/** Who looks, with what they may do. */
export type Viewer = { id: string; role: string } | null;
type Act = (kind: ActionKind, label: string, more?: Partial<WorkAction>) => WorkAction;

const taskShown = 6000;
const runsShown = 8;
const stepChips: Record<OwnStep['state'], string> = { waiting: yourTurn, starting: 'Starting here', running: 'Runs here', elsewhere: 'On your other computer' };
const textField = (label: string, placeholder: string, required: boolean, max: number) => ({ label, placeholder, required, max });
const clipped = (value: unknown, max: number) => { const text = String(value ?? '').trim(); return text.length > max ? `${text.slice(0, max)}…` : text; };

function questionOf(detail: Json): WorkQuestion | null {
  const question = askedQuestion(detail) as Json | null;
  if (!question) return null;
  return { id: question.id, text: question.text, from: question.role ? `${question.role}${question.round ? `, Round ${question.round}` : ''}` : 'Before the first Run', options: question.options ?? [] };
}

/** What a person can do with a step that waits for a computer. One whose person Ploeg does not know anybody may give to the cluster. */
function stepActions({ mine, problem }: OwnStep, known: boolean, act: Act): WorkAction[] {
  const toCluster = act('to-cluster', 'Run it on the cluster');
  return mine ? [act('run-here', problem ? 'Try again here' : 'Run it here', { primary: true }), toCluster] : known ? [] : [toCluster];
}

function actionsOf(detail: Json, question: WorkQuestion | null, viewer: Viewer, ownStep: OwnStep | null): WorkAction[] {
  if (viewer?.role === 'viewer') return [];
  const { item } = detail;
  const act: Act = (kind, label, more = {}) => ({ kind, label, tone: 'neutral', primary: false, text: null, why: '', ...more });
  const stop = act('stop', 'Stop this work', { tone: 'danger' });
  const held = handBackOffer(detail, viewer);
  const control = takeControlOffer(detail, viewer);
  const myself = offerOf(detail, viewer, act);
  if (ownWorkIn(item)) return [...ownActionsOf(item, act), stop];
  if (ownStep?.state === 'starting') return [stop];
  if (ownStep?.state === 'waiting') return [...stepActions(ownStep, Boolean(item.waitingForClient?.actsFor), act), stop];
  if (item.state === 'proposed') return [act('approve', 'Approve', { primary: true }), act('reject', 'Reject', { tone: 'danger', text: textField('Why not', 'What makes this not worth doing', true, 1000) })];
  if (held) return [act('hand-back', 'Hand back to the agents', { primary: true, why: held.enabled ? '' : held.reason, text: textField('Note for the agent (optional)', 'What you changed and what is left', false, 4096) }), ...myself, stop];
  if (question) return [act('answer', 'Answer and go on', { primary: true, text: textField('Your answer', 'What the agent should do', true, 2000) }), ...myself, stop];
  if (item.state === 'needs_human' || item.state === 'stale') return [act('retry', 'Try again', { primary: true, text: textField('Note for the agents (optional)', 'What the next attempt must do differently', false, 4096) }), ...myself, stop];
  if (['queued', 'leased', 'active'].includes(item.state)) return [act('note', 'Leave a note', { text: textField('Note for the next Run', 'What the agents should know', true, 4096) }), ...(control ? [act('take-over', 'Take control', { why: control.reason })] : []), ...(ownStep?.state === 'running' ? [act('stop-here', 'Stop it on this computer')] : []), stop];
  if (item.state === 'awaiting_review') return [act('send-back', 'Send back', { text: textField('What is not right yet', 'What the agents still have to change', true, 4096) }), stop];
  return ['done', 'withdrawn'].includes(item.state) ? [] : [stop];
}

function runsOf(detail: Json): WorkRun[] {
  return [...(detail.runs ?? [])].filter(run => !run.shadow).slice(0, runsShown).map((run: Json) => {
    const meta = run.state === 'finished' ? outcomeOf(run) ?? runState(run.state) : runState(run.state);
    return { id: String(run.id), title: `${run.role}${run.round ? `, Round ${run.round}` : ''}`, chip: meta.label, tone: toneOf(meta.tone), summary: clipped(run.stuckReason || run.summary, 600), at: Date.parse(run.finishedAt ?? run.startedAt ?? '') || 0 };
  });
}

function pullRequestOf(item: Json, listed: Json | undefined): WorkView['pullRequest'] {
  const url = String(ownWorkOf(item as never)?.pullRequest?.url || item.pullRequest?.url || listed?.pullRequestUrl || item.pullRequestUrl || '');
  if (!/^https?:\/\//.test(url)) return null;
  const number = /\/(?:pulls?|merge_requests)\/(\d+)\/?$/.exec(url)?.[1];
  return { url, label: url.includes('/merge_requests/') ? `Merge request !${number}` : number ? `Pull request #${number}` : 'Pull request' };
}

function checksOf(ci: Json | null | undefined): WorkView['checks'] {
  const meta = ci?.state ? ciState(ci.state) : null;
  return meta ? { label: [meta.label, ci!.state === 'success' ? passedChecksText(ci) : ''].filter(Boolean).join('. '), tone: toneOf(meta.tone) } : null;
}

/** The branch the person or the latest attempt works on, or '' while there is none. */
function branchOf(detail: Json): string {
  return String(ownWorkOf(detail.item)?.branch || detail.item?.latestShift?.branch || detail.shifts?.[0]?.branch || '');
}

/** A Work Item as the panel shows it, from its detail and the row Now lists for it. */
export function workView(detail: Json, listed: Json | undefined, { viewer, page, workspace, ownStep, steps }: { viewer: Viewer; page: string; workspace: WorkView['workspace']; ownStep: OwnStep | null; steps: WorkStep[] }): WorkView {
  const { item } = detail;
  const meta = workItemState(displayState(item, detail.events));
  const reason = detailReason(detail) as Json | null;
  const question = questionOf(detail);
  const ownWork = ownWorkIn(item), own = wordsOf(item, reason);
  const attempts = (detail.shifts ?? []).length;
  return {
    id: String(item.id), title: String(item.title || `Work Item ${item.id}`), page, state: ownStep?.mine ? stepChips[ownStep.state] : own?.chip ?? reason?.chip ?? meta.label, tone: toneOf(own?.tone ?? reason?.tone ?? meta.tone), team: String(item.team ?? ''), repository: repositoryOf(item), branch: branchOf(detail),
    sentence: ownStep?.sentence ?? own?.sentence ?? reason?.sentence ?? meta.description ?? '', next: question || ownStep ? '' : own?.next ?? reason?.fix ?? '', task: clipped(item.descriptionMarkdown || item.description, taskShown), change: clipped(listed?.change, 2000), notDone: clipped(listed?.notDone, 1000),
    pullRequest: pullRequestOf(item, listed), checks: checksOf(listed?.ci), reviewable: ownWork?.mine ? false : listed ? waitingGroup(listed) === 'review' : item.state === 'awaiting_review',
    spent: detail.demo ? 'Demo: no model is called and nothing is spent' : attempts ? `${usd(spentOf(detail))} spent in ${attempts === 1 ? '1 attempt' : `${attempts} attempts`}` : 'Nothing spent yet',
    question, moreQuestions: Math.max(0, waitingQuestions(detail).length - 1), runs: runsOf(detail), steps, actions: actionsOf(detail, question, viewer, ownStep), ownStep, ownWork, workspace,
  };
}

/** A change a person looks at before it happens. `firstMessage` is what their own agent is told, if one starts. `perform` makes exactly that change. */
export type Planned = { message: string; firstMessage?: string; confirm: string; perform(send: SendChange, confirmation: string, commandId: string): Promise<WorkDone> };

export const confirms: Record<ActionKind, string> = { approve: 'Approve', reject: 'Reject', answer: 'Send answer', retry: 'Try again', 'send-back': 'Send back', note: 'Leave note', 'take-over': 'Take control', 'hand-back': 'Hand back', 'run-here': 'Run it here', 'stop-here': 'Stop it here', 'to-cluster': 'Run it on the cluster', 'do-myself': 'I’ll do it', 'own-review': 'Have it read', 'own-pull-request': 'Use this one', 'own-hand-over': 'Let agents finish it', 'own-finish': 'It is done', stop: 'Stop this work' };

/** What depends on this computer too, so `Computer` plans it. */
export type ComputerKind = 'run-here' | 'stop-here' | 'to-cluster';

/** The change behind one action, with the text the person agrees to. Throws when the Work Item cannot take it any more. */
export function planned(detail: Json, kind: Exclude<ActionKind, ComputerKind>, text: string, questionId: string): Planned {
  const demo = Boolean(detail.demo);
  const said = text.trim();
  const needed = (what: string) => { if (!said) throw new WorkRefused('text_missing', what); return said; };
  const plan = () => {
    switch (kind) {
      case 'approve': return approvePlan(detail, demo);
      case 'reject': return rejectPlan(detail, needed('Say why, so the proposal does not come back.'), demo);
      case 'retry': return retryPlan(detail, said, demo);
      case 'send-back': return sendBackPlan(detail, needed('Say what is not right yet.'), demo);
      case 'note': return notePlan(detail, needed('Write the note first.'), demo);
      case 'take-over': return takeOverPlan(detail, demo);
      case 'hand-back': return handBackPlan(detail, said, demo);
      case 'stop': return stopPlan(detail, demo);
      case 'do-myself': case 'own-review': case 'own-pull-request': case 'own-hand-over': case 'own-finish': return ownWorkChange(detail, kind, said, demo);
      case 'answer': {
        const question = askedQuestion(detail, questionId);
        if (!question) throw new WorkRefused('question_gone', 'This question no longer waits for an answer.');
        const answer = needed('Write your answer first.');
        const plan = answerPlan(detail, question, demo);
        return { message: plan.message(answer), perform: (send: SendChange, confirmation: string, commandId: string) => plan.perform(answer, send, confirmation, commandId) };
      }
    }
  };
  const { message, perform } = plan();
  return { message, confirm: confirms[kind], perform };
}
