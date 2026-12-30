import { changeCount, figures } from '../../components/index.js';
import { duration, money, plural } from '../../core/format.js';
import { changesSource, passedText, recordedChanges, recordedChecks } from '../../core/session-evidence.js';
import { verdict } from '../../core/states.js';

const times = values => values.map(value => Date.parse(value)).filter(Number.isFinite);

function tookOf({ runs }) {
  const [started, ended] = [times(runs.map(run => run.startedAt)), times(runs.map(run => run.finishedAt))];
  return started.length && ended.length && ended.length === started.length ? duration((Math.max(...ended) - Math.min(...started)) / 1000) : '';
}

function reviewFigure({ runs }) {
  const reviewed = runs.findLast(run => run.mode === 'read' && run.verdict);
  if (!reviewed) return { label: 'Agent review', value: 'Not yet', means: 'No agent gave a verdict', quiet: true };
  const { short, tone } = verdict(reviewed.verdict);
  return { label: 'Agent review', value: short, means: `By ${reviewed.roleName}. It is not your review`, tone: tone === 'success' ? undefined : tone };
}

function changesFigure(session) {
  const { files, added, removed } = recordedChanges(session);
  if (files.length) return { label: 'Changes', value: plural(files.length, 'file'), meansHtml: changeCount(added, removed) };
  const count = changesSource(session) === 'snapshot' ? session.candidate.fileCount : undefined;
  if (count !== undefined) return { label: 'Changes', value: plural(count, 'file'), means: 'In the repository snapshot' };
  return { label: 'Changes', value: 'None yet', means: 'No diff was recorded', quiet: true };
}

function checksFigure(session) {
  const recorded = recordedChecks(session);
  const last = recorded.at(-1);
  if (!last) return { label: 'Checks', value: 'None yet', means: 'Only commands that ran count', quiet: true };
  const before = recorded.find(({ expected }) => expected);
  return { label: 'Checks', value: passedText(last.summary), means: before && before !== last ? `${passedText(before.summary)} before the change` : last.result.label, tone: last.result.tone === 'danger' ? 'danger' : undefined };
}

function spendFigure(session) {
  const took = tookOf(session);
  const within = took ? `, took ${took}` : '';
  if (session.costStatus === 'demo') return { label: 'Spend', value: 'None', means: `The demo calls no models${within}`, quiet: true };
  if (session.costStatus === 'unknown') return { label: 'Spend', value: 'Not reported', means: `${money(session.budgetUsd)} stays held${within}`, quiet: true };
  const observed = typeof session.observedUsd === 'number' && session.observedUsd > session.spentUsd;
  return { label: 'Spend', value: money(observed ? session.observedUsd : session.spentUsd), means: `Of ${money(session.budgetUsd)}${observed ? ', still settling' : ''}${within}` };
}

/** What a session came to, in four figures. '' before a Role started. */
export function figuresPart({ session }) {
  if (!session.runs.some(run => run.startedAt)) return '';
  return figures([reviewFigure(session), changesFigure(session), checksFigure(session), spendFigure(session)], { label: 'What the session came to' });
}
