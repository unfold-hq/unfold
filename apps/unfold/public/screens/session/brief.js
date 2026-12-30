import { disclosure, note, printedText, section, stack } from '../../components/index.js';
import { opening } from '../../core/agent-text.js';
import { escape } from '../../core/dom.js';
import { providerName } from '../../core/lookup.js';
import { outside, prose, shortHash } from './parts.js';

const firstWords = 90;
const named = Object.freeze({ '&nbsp;': ' ', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&amp;': '&' });

function plainText({ provider, description }) {
  const text = String(description ?? '');
  if (provider !== 'vikunja' || !/<\/?[a-z][^>]*>/i.test(text)) return text;
  return text.replace(/<li[^>]*>/gi, '\n- ').replace(/<(br|\/p|\/div|\/li|\/ul|\/ol|\/h[1-6])\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '').replace(/&(nbsp|lt|gt|quot|#39|amp);/g, entity => named[entity]).replace(/\n{3,}/g, '\n\n').trim();
}

function importedBrief({ sourceTask: task, title, objective }) {
  return stack([
    note({ html: `Imported from <strong>${escape(providerName(task.provider))} #${escape(task.id)}</strong>, revision ${shortHash(task.revision)} ${outside('Open original task', task.url)}` }),
    task.title && task.title !== title ? `<p data-private><strong>${escape(task.title)}</strong></p>` : '',
    prose(plainText(task)) || note({ text: 'The task has no description.' }),
    disclosure({ id: 'session-agent-prompt', plain: true, summary: 'What the team was told', body: stack([
      note({ text: 'The workbench wraps the task in this prompt. The task text inside it is treated as untrusted reference material.' }), printedText(objective, { label: 'What the team was told' }),
    ]) }),
  ]);
}

/** What the Team was asked to do. It stands open while a person has to judge it: before the start and at the review. */
export function briefPart({ session }) {
  const { sourceTask, objective, status, review } = session;
  const words = sourceTask ? plainText(sourceTask) || sourceTask.title || '' : objective;
  const open = status === 'queued' || (status === 'completed' && !review);
  return section({
    id: 'session-brief', title: 'Brief', fold: true, action: '', open, note: open ? '' : `<span data-private>${escape(opening(words, firstWords))}</span>`,
    body: sourceTask ? importedBrief(session) : prose(objective),
  });
}
