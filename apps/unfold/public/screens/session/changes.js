import { button, changeCount, cluster, codeChange, emptyState, note, section, skeleton, stack, toggle } from '../../components/index.js';
import { escape } from '../../core/dom.js';
import { plural } from '../../core/format.js';
import { changesSource, countedLines } from '../../core/session-evidence.js';
import { isFinished } from '../../core/session-outcome.js';
import { parseDiff } from '../../core/unified-diff.js';
import { downloadButton } from './parts.js';

const openFiles = 8;
const signed = new Set(['add', 'del', 'context']);
const withoutSign = line => signed.has(line.kind) ? { ...line, text: line.text.slice(1) } : line;

const patchButton = () => button({ label: 'Download', icon: 'download', variant: 'ghost', size: 'sm', action: 'candidate-download', data: { format: 'patch' }, ariaLabel: 'Download the patch' });

function changesOf(recorded, { wrap, download, about }) {
  const files = recorded.flatMap(({ files: own }) => own);
  const { added, removed } = countedLines(files);
  const fileList = ({ id, files: own }) => stack(own.map((file, index) => codeChange({ id: `diff-${id}-${index}`, name: file.path || 'Unnamed file', lines: file.lines.map(withoutSign), open: files.length <= openFiles, wrap })), { gap: 'sm' });
  return stack([
    cluster([`<p><strong>${escape(plural(files.length, 'file'))} changed</strong> ${changeCount(added, removed)}</p>`, cluster([toggle({ id: 'diff-wrap', label: 'Wrap long lines', checked: wrap }), download])], { align: 'between' }),
    about ? note({ text: about }) : '',
    ...recorded.map(change => recorded.length > 1 ? section({ title: change.name, level: 3, actions: downloadButton(change), body: fileList(change) }) : fileList(change)),
  ]);
}

function snapshotChanges({ session, snapshot, wrap }) {
  if (snapshot.sessionId !== session.id || snapshot.status === 'loading') return `<div aria-busy="true">${skeleton({ variant: 'list', rows: 4 })}</div>`;
  if (snapshot.status === 'error') return emptyState({ icon: 'x-circle', tone: 'danger', compact: true, title: 'The changes did not load', body: `<p>${escape(snapshot.content)}</p>`, actions: button({ label: 'Try again', icon: 'refresh', size: 'sm', action: 'snapshot-reload' }) });
  if (snapshot.status === 'large') return emptyState({ icon: 'code', compact: true, title: 'Too large to show here', body: '<p>Download the patch to read these changes.</p>', actions: patchButton() });
  const files = parseDiff(snapshot.content);
  if (!files.length) return emptyState({ icon: 'code', compact: true, title: 'No changes', body: '<p>The repository snapshot matches the commit the session started from.</p>' });
  return changesOf([{ id: 'snapshot', name: 'Repository snapshot', files }], { wrap, download: patchButton(), about: 'Read from the repository snapshot.' });
}

/** The files a session changed, line by line. */
export function changesPanel(model) {
  const { session, wrap } = model;
  if (changesSource(session) === 'snapshot') return snapshotChanges(model);
  const recorded = session.artifacts.filter(({ kind }) => kind === 'diff').map(({ id, name, content }) => ({ id, name, files: parseDiff(content) }));
  if (!recorded.length) return emptyState({ icon: 'code', compact: true, title: isFinished(session) ? 'No changes were recorded' : 'Changes will appear here', body: '<p>The team attaches the actual diff of its workspace as the session progresses.</p>' });
  return changesOf(recorded, { wrap, download: recorded.length === 1 ? downloadButton(recorded[0]) : '' });
}
