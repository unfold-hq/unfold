import { button, callout, cluster, copyLine, dialogFrame, dl, note, section, stack } from '../../components/index.js';
import { escape } from '../../core/dom.js';
import { openInApps, openingNews, terminalCommands } from '../../core/open-in.js';

const commandPart = ({ purpose, command }) => stack([`<p>${escape(purpose)}</p>`, copyLine({ text: command, multiline: true })], { gap: 'xs' });
const linkPart = (app, work, origin) => stack([cluster([button({ label: `Open in ${app.name}`, icon: 'external', href: app.link(work, origin), opensApp: true })]), note({ text: app.needs(work) })], { gap: 'xs' });

function listeningPart(app, work, { machines, opening }) {
  const buttons = machines.map(machine => button({ label: machines.length === 1 ? `Open in ${app.name}` : `Open in ${app.name} on ${machine}`, icon: 'external', variant: 'primary', action: 'work-open-in', data: { app: app.id, machine }, busy: opening?.app === app.id && opening.machine === machine, disabled: Boolean(opening), title: `Opens it on ${machine}` }));
  return stack([cluster(buttons), note({ text: `${app.name} listens on ${machines.join(' and ')}. ${app.needs(work)}` })], { gap: 'xs' });
}

function silentPart(app, work) {
  const where = work.repository.url ? 'in a terminal on your computer' : `in your clone of ${work.repository.slug}`;
  return commandPart({ purpose: `${app.name} is not connected to Unfold now. With the Unfold plugin in ${app.name} there is a button here. Without it, run this ${where}:`, command: app.command(work) });
}

function appPart(app, work, { origin, listening, opening }) {
  const machines = (listening ?? []).filter(entry => entry.app === app.id).map(entry => entry.machine);
  if (app.listens && !listening) return `<div role="status">${note({ text: `Looking for ${app.name} on your computers…` })}</div>`;
  if (machines.length) return listeningPart(app, work, { machines, opening });
  return app.link ? linkPart(app, work, origin) : silentPart(app, work);
}

const factsOf = work => dl([
  ['Branch', `<code data-private>${escape(work.branch)}</code>${work.branchExists ? '' : ', new: no agent has pushed one'}`],
  ['Repository', escape(`${work.repository.slug}${work.baseBranch ? ` into ${work.baseBranch}` : ''}`)],
], { rows: true });

/**
 * What the dialog says while it is open: the branch, every app the work opens in, and a terminal. `listening` is
 * undefined until Unfold said which apps listen, and `opening` is the button a person pressed that still waits for its app.
 * @param {import('../../core/open-in.js').WorkToOpen} work
 * @param {{ origin?: string, listening?: { app: string, machine: string }[], opening?: { app: string, machine: string } | null }} [state]
 */
export function openInChoicesMarkup(work, { origin = '', listening, opening = null } = {}) {
  const commands = terminalCommands(work);
  return stack([
    factsOf(work),
    ...openInApps.filter(app => app.offers(work)).map(app => section({ id: `open-in-${app.id}`, title: app.name, level: 3, body: appPart(app, work, { origin, listening, opening }) })),
    commands.length ? section({ id: 'open-in-terminal', title: 'Terminal', level: 3, body: stack(commands.map(commandPart)) }) : '',
  ], { gap: 'lg' });
}

/** The dialog that opens a Work Item in an app on the person's computer. `reference` is how people name the Work Item. */
export function openInDialogMarkup(work, reference, state) {
  return dialogFrame({
    title: 'Open this work in…', subtitle: `${work.workItem.title || `Work Item ${work.workItem.id}`} · ${reference}`,
    body: ['<div data-open-in-news role="status"></div>', `<div data-open-in-choices>${openInChoicesMarkup(work, state)}</div>`],
    actions: [button({ label: 'Close', action: 'close-dialog' })],
  });
}

/** How the app on the person's computer answered a press, as a notice in the dialog. */
export function openingNewsMarkup(at, outcome) {
  const { tone, text } = openingNews(at, outcome);
  return callout({ tone, body: `<p>${escape(text)}</p>` });
}
