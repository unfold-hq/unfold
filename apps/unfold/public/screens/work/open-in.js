import { button, callout, cluster, copyLine, dialogFrame, disclosure, dl, note, section, stack } from '../../components/index.js';
import { escape } from '../../core/dom.js';
import { openInApps, openingNews, terminalCommands } from '../../core/open-in.js';
import { ownWorkButton } from './person.js';

const commandPart = ({ purpose, command }) => stack([`<p>${escape(purpose)}</p>`, copyLine({ text: command, multiline: true })], { gap: 'xs' });

function linksPart(app, work, { origin, claudeCommand }) {
  const buttons = app.links(work, origin).map(({ label, href }) => button({ label, icon: 'external', href, opensApp: true }));
  const command = app.id === 'claude-code' && claudeCommand ? disclosure({ summary: 'Copy a command instead', plain: true, id: 'open-in-claude-command', body: commandPart({ purpose: `In your clone of ${work.repository.slug}:`, command: claudeCommand }) }) : '';
  return stack([stack([cluster(buttons), note({ text: app.needs(work) })], { gap: 'xs' }), command]);
}

function listeningPart(app, work, { machines, opening }) {
  const buttons = machines.map(machine => button({ label: `Open on ${machine}`, icon: 'external', action: 'work-open-in', data: { app: app.id, machine }, busy: opening?.app === app.id && opening.machine === machine, disabled: Boolean(opening) }));
  return stack([cluster(buttons), note({ text: `It listens there now. ${app.needs(work)}` })], { gap: 'xs' });
}

function silentPart(app, work) {
  const where = work.repository.url ? 'in a terminal on your computer' : `in your clone of ${work.repository.slug}`;
  return commandPart({ purpose: `Neither is connected to Unfold now. Unfold Desktop connects by itself once you sign in there, and Orca with the Unfold plugin; then a button stands here. Without it, run this ${where}:`, command: app.command(work) });
}

function appPart(app, work, state) {
  const { listening, opening } = state;
  if (!app.listens) return linksPart(app, work, state);
  if (!listening) return `<div role="status">${note({ text: 'Looking for it on your computers…' })}</div>`;
  const machines = listening.filter(entry => entry.app === app.id).map(entry => entry.machine);
  return machines.length ? listeningPart(app, work, { machines, opening }) : silentPart(app, work);
}

const wholeTaskPart = item => section({ id: 'open-in-own-work', title: 'Doing the whole task yourself?', level: 3, body: stack([
  '<p>Say so, and no agent starts on it any more. Your pull request then finishes it.</p>', cluster([ownWorkButton(item, { size: 'md' })]),
]) });

const factsOf = work => dl([
  ['Branch', `<code data-private>${escape(work.branch)}</code>${work.branchExists ? '' : ', new: no agent has pushed one'}`],
  ['Repository', escape(`${work.repository.slug}${work.baseBranch ? ` into ${work.baseBranch}` : ''}`)],
], { rows: true });

/**
 * What the dialog says while it is open: every app the work opens in, a terminal, the branch, and how to take the whole
 * task. `listening` is undefined until Unfold said which apps listen, `opening` is the button a person pressed that
 * still waits for its app, `claudeCommand` starts Claude Code in a clone and `ownWork` is the Work Item when this person
 * may do all of it themselves.
 * @param {import('../../core/open-in.js').WorkToOpen} work
 * @param {{ origin?: string, listening?: { app: string, machine: string }[], opening?: { app: string, machine: string } | null, claudeCommand?: string, ownWork?: { id: string } | null }} [state]
 */
export function openInChoicesMarkup(work, { origin = '', listening, opening = null, claudeCommand = '', ownWork = null } = {}) {
  const commands = terminalCommands(work);
  return stack([
    ...openInApps.filter(app => app.offers(work)).map(app => section({ id: `open-in-${app.id}`, title: app.title ?? app.name, level: 3, body: appPart(app, work, { origin, listening, opening, claudeCommand }) })),
    commands.length ? section({ id: 'open-in-terminal', title: 'Terminal', level: 3, body: stack(commands.map(commandPart)) }) : '',
    factsOf(work),
    ownWork ? wholeTaskPart(ownWork) : '',
  ], { gap: 'lg' });
}

/** The dialog that opens a Work Item in an app on the person's computer. `reference` is how people name the Work Item. */
export function openInDialogMarkup(work, reference, state) {
  return dialogFrame({
    title: 'Go on yourself', subtitle: `${work.workItem.title || `Work Item ${work.workItem.id}`} · ${reference}`,
    body: ['<div data-open-in-news role="status"></div>', `<div data-open-in-choices>${openInChoicesMarkup(work, state)}</div>`],
    actions: [button({ label: 'Close', action: 'close-dialog' })],
  });
}

/** How the app on the person's computer answered a press, as a notice in the dialog. */
export function openingNewsMarkup(at, outcome) {
  const { tone, text } = openingNews(at, outcome);
  return callout({ tone, body: `<p>${escape(text)}</p>` });
}
