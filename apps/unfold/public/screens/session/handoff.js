import { cluster, disclosure, dl, emptyState, message, messageList, printedText, section, stack } from '../../components/index.js';
import { escape } from '../../core/dom.js';
import { summaryFacts } from '../../core/session-evidence.js';
import { agentVerdict, downloadButton, outside, prose } from './parts.js';

const kinds = ['summary', 'link', 'transcript'];

function factValue([name, text]) {
  const value = text.trim();
  if (/^verdict$/i.test(name)) return agentVerdict(value);
  return /^(true|false)$/i.test(value) ? value.toLowerCase() === 'true' ? 'Yes' : 'No' : escape(text);
}

function kept(artifact) {
  if (artifact.kind === 'transcript') return disclosure({ id: `transcript-${artifact.id}`, summary: 'Show the full transcript', plain: true, body: prose(artifact.content) });
  if (artifact.kind === 'link') return stack([artifact.content ? printedText(artifact.content, { label: artifact.name }) : '', outside('Open artifact', artifact.url, { variant: 'secondary' })]);
  const { facts, rest } = summaryFacts(artifact.content);
  return stack([facts.length ? dl(facts.map(fact => [fact[0], factValue(fact)]), { rows: true }) : '', prose(rest)]);
}

/** What the Team left behind for a person: what each Role reported, and its summaries, transcripts and links. */
export function handoffPanel({ session }) {
  const artifacts = session.artifacts.filter(({ kind }) => kinds.includes(kind));
  const reported = session.runs.filter(({ summary }) => summary);
  if (!artifacts.length && !reported.length) return emptyState({ icon: 'branch', compact: true, title: 'No handoff yet', body: '<p>Each role leaves a summary and the reviewer its findings when they finish.</p>' });
  return stack([
    reported.length ? section({ id: 'handoff-team', title: 'What the team reported', level: 3, body: messageList(reported.map(run => message({ who: run.roleName, text: run.summary, extra: run.verdict ? cluster([agentVerdict(run.verdict)]) : '' })), { label: 'What the team reported' }) }) : '',
    ...artifacts.map(artifact => section({ id: `artifact-${artifact.id}`, title: artifact.name, level: 3, actions: downloadButton(artifact), body: kept(artifact) })),
  ], { gap: 'lg' });
}
