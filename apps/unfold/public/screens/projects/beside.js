import { escape, safeUrl } from '../../core/dom.js';
import { agentName } from '../../core/agents.js';
import { openSections } from '../../core/folds.js';
import { plural } from '../../core/format.js';
import { markdown } from '../../core/markdown.js';
import { proposedAnswers } from '../../core/project-waits.js';
import { projectWork, waitsForPerson } from '../../core/project-work.js';
import { workItemState } from '../../core/states.js';
import { button, disclosure, iconButton, note, row, rows, section, stack, timeAgo } from '../../components/index.js';
import { fileRows } from './files.js';

const pullRequest = url => `<a href="${escape(url)}" target="_blank" rel="noopener noreferrer">Pull request<span class="sr-only"> (opens in a new tab)</span></a>`;

function workRow({ id, title, state, waitsFor, pullRequestUrl, repository, agent, list, startedAt, startedBy }, { namesRepository, me }) {
  const from = list ? `From ${list}` : startedBy && startedBy !== me ? `Started by ${startedBy}` : '';
  const url = safeUrl(pullRequestUrl);
  const quiet = waitsForPerson(state) || state === 'done' ? '' : workItemState(state).label;
  return row({
    title, href: `#work/${id}`, live: state === 'active', textHtml: waitsFor ? `<span data-private>${escape(waitsFor)}</span>` : escape(quiet), time: timeAgo(startedAt),
    meta: [[escape(from), agent ? escape(agentName(agent)) : '', namesRepository ? escape(repository) : '', url ? pullRequest(url) : ''].filter(Boolean).join(' · ')],
  });
}

const answersRow = (project, answers) => row({ title: `${plural(answers, 'answer', 'answers')} between agents to look at`, icon: 'pause-circle', tone: 'attention', href: `#projects/${project.id}/settings` });

/** All work of a project, by what it needs, with what waits for a person first and what is done folded away. `me` is the reader’s name, which a row leaves out. */
export function talkWork({ detail, coordination = null, me = '' }) {
  const { project, work, workError, started } = detail;
  const open = openSections();
  const grouped = projectWork(work);
  const answers = proposedAnswers(coordination);
  const drawn = grouped.map(({ key, title, items }) => {
    const lines = items.map(entry => workRow(entry, { namesRepository: project.targets.length > 1, me }));
    if (key === 'waiting' && answers) lines.push(answersRow(project, answers));
    if (!lines.length) return '';
    const id = `talk-${key}`;
    return section({ id, title, count: lines.length, level: 3, body: rows(lines, { label: title, framed: true }), ...(key === 'done' ? { fold: true, open: open.has(id) } : {}) });
  }).filter(Boolean);
  const rest = started - grouped.reduce((count, { items }) => count + items.length, 0);
  const nothing = workError || (started ? 'The work here is done by Teams you are not in.' : 'Nothing yet.');
  return section({
    id: 'talk-all-work', title: 'Work', actions: work.length ? button({ label: 'Write an update', size: 'sm', variant: 'ghost', action: 'project-update' }) : '',
    body: stack(drawn.length
      ? [...drawn, note({ text: workError }), rest > 0 ? note({ html: `${escape(plural(rest, 'more, older', 'more, older'))} or of Teams you are not in. <a href="#work">All work</a>` }) : '']
      : [note({ text: nothing })], { gap: 'lg' }),
  });
}

const noteRow = mayEdit => ({ id, text, by }) => row({ titleHtml: `<span data-private title="${escape(by)}">${escape(text)}</span>`, controls: mayEdit ? iconButton({ icon: 'x', label: `Remove: ${text}`, size: 'sm', action: 'note-remove', data: { note: id } }) : '' });

/** What every agent gets with its work here: the goal, the brief, the files and what people decided on the way. */
export function talkKnows({ detail }) {
  const { project, mayEdit } = detail;
  const known = [
    project.goal ? `<p data-private>${escape(project.goal)}</p>` : '',
    project.brief ? disclosure({ id: 'talk-brief', summary: 'Brief', open: openSections().has('talk-brief'), body: `<div class="prose" data-private>${markdown(project.brief)}</div>`, plain: true, remembered: true }) : '',
    rows(fileRows({ ...project, files: project.files.filter(file => !file.onDemand) }), { label: 'Files', framed: true }),
    rows(project.notes.map(noteRow(mayEdit)), { label: 'Decided on the way', framed: true }),
  ].filter(Boolean);
  return section({
    id: 'talk-known', title: 'What every agent knows', actions: mayEdit ? button({ label: 'Edit', size: 'sm', variant: 'ghost', action: 'project-edit' }) : '',
    body: stack(known.length ? known : [note({ text: 'Nothing yet. Say in the conversation what holds for all work here, or write a brief.' })]),
  });
}
