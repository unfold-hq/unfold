import { callout, note, row, rows, stack } from '../../components/index.js';
import { escape } from '../../core/dom.js';
import { tripwireCheckLabel } from '../../core/tripwire.js';
import { containmentHeadline, needsContainment } from '../../live/containment.js';
import { clock } from '../../live/parts.js';

const changesFiles = new Set(['edit', 'delete', 'move']);

const isAlarmed = live => Boolean(live.guard?.signals.length || live.guard?.drift?.length) || ['watch', 'off_track'].includes(live.health?.health);

function whatMatched(live) {
  const calls = new Map(live.moves.flatMap(move => move.calls).map(call => [call.id, call]));
  const tried = (live.guard?.signals ?? []).map(({ at, callId, label, evidence, blocked }) => {
    const call = calls.get(callId);
    return { at, label, code: (call && changesFiles.has(call.kind) ? call.paths[0] : call?.input) || evidence, end: blocked ? 'Blocked' : 'Not blocked', held: blocked };
  });
  const scored = (live.tripwire ?? []).map(({ at, check, excerpt, demo }) => ({ at, label: tripwireCheckLabel(check), code: excerpt, end: demo ? 'Example' : '' }));
  const judged = (live.judgements ?? []).filter(({ health }) => health !== 'on_track').slice(-1).map(({ at, reason }) => ({ at, label: reason, code: '', end: 'Says an AI judge' }));
  return [...tried, ...scored, ...judged].sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
}

const matchRow = ({ at, label, code, end, held }) => row({
  icon: held ? 'shield' : 'alert', tone: held ? 'success' : 'attention', titleHtml: `<span data-private>${escape(label)}</span>`, textHtml: code ? `<code data-private>${escape(code)}</code>` : '', meta: [escape(end)], time: escape(clock(at)),
});

/** What the working agent did that matched a pattern of trying to break out, each as one line; '' while nothing did. */
export function alarmsPart(live) {
  if (!needsContainment(live) || !isAlarmed(live)) return '';
  const matches = whatMatched(live);
  const [only] = matches;
  return callout({ tone: 'attention', title: containmentHeadline(live), body: stack([
    matches.length === 1 ? `<p>${[only.code ? `<code data-private>${escape(only.code)}</code>` : escape(only.label), escape(only.end)].filter(Boolean).join(' · ')}</p>` : rows(matches.map(matchRow), { label: 'What matched', framed: true }),
    note({ text: 'A pattern in what the agent did matched. That is a reason to look, not proof. The agent goes on until you stop it.' }),
  ], { gap: 'sm' }) });
}
