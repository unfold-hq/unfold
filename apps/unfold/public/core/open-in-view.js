import { escape } from './dom.js';
import { icon } from './icons.js';
import { button, callout, dl } from './ui.js';
import { openInApps, openInAppName, terminalCommands } from './open-in.js';

const commandPart = ({ purpose, command }) => `<div class="work-checkout-part"><p>${escape(purpose)}</p><pre data-private class="work-checkout-command mono">${escape(command)}</pre>${button({ label: 'Copy command', icon: 'copy', variant: 'secondary', action: 'work-copy-command', data: { value: command } })}</div>`;

const linkPart = (app, work, origin) => `<div class="work-checkout-part"><a class="button secondary" href="${escape(app.link(work, origin))}">${icon('external')}<span class="button-label">Open in ${escape(app.name)}</span></a><p class="meta">${escape(app.needs(work))}</p></div>`;

function listeningPart(app, work, { machines, opening }) {
  const buttons = machines.map(machine => button({ label: machines.length === 1 ? `Open in ${app.name}` : `Open in ${app.name} on ${machine}`, icon: 'external', variant: 'primary', action: 'work-open-in', data: { app: app.id, machine }, busy: opening?.app === app.id && opening.machine === machine, disabled: Boolean(opening), title: `Opens it on ${machine}` })).join('');
  return `<div class="work-checkout-part"><div class="work-open-in-machines">${buttons}</div><p class="meta">${escape(`${app.name} listens on ${machines.join(' and ')}. ${app.needs(work)}`)}</p></div>`;
}

function silentPart(app, work) {
  const purpose = work.repository.url
    ? `${app.name} is not connected to Unfold now. With the Unfold plugin in ${app.name} there is a button here. Without it, run this in a terminal on your computer:`
    : `${app.name} is not connected to Unfold now. With the Unfold plugin in ${app.name} there is a button here. Without it, run this in your clone of ${work.repository.slug}:`;
  return commandPart({ purpose, command: app.command(work) });
}

function appSection(app, work, { origin, listening, opening }) {
  const machines = (listening ?? []).filter(entry => entry.app === app.id).map(entry => entry.machine);
  const looking = app.listens && !listening;
  const body = looking ? `<p class="meta" role="status">${escape(`Looking for ${app.name} on your computers…`)}</p>`
    : machines.length ? listeningPart(app, work, { machines, opening })
      : app.link ? linkPart(app, work, origin) : silentPart(app, work);
  return `<section class="work-open-in-app" aria-labelledby="open-in-${app.id}"><h3 id="open-in-${app.id}" class="field-label">${escape(app.name)}</h3>${body}</section>`;
}

function factsOf(work) {
  const branch = `<span class="mono">${escape(work.branch)}</span>${work.branchExists ? '' : ' <span class="subtle">new, no agent has pushed one</span>'}`;
  const repository = `${escape(work.repository.slug)}${work.baseBranch ? ` <span class="subtle">→ ${escape(work.baseBranch)}</span>` : ''}`;
  return dl([['Branch', branch], ['Repository', repository]], { rows: true });
}

/**
 * What the dialog says while it is open: the branch, every app the work opens in, and a terminal. `listening` is
 * undefined until Unfold said which apps listen, and `opening` is the button a person pressed that still waits for its app.
 * @param {import('./open-in.js').WorkToOpen} work
 * @param {{ origin?: string, listening?: { app: string, machine: string }[], opening?: { app: string, machine: string } | null }} [state]
 */
export function openInChoicesMarkup(work, { origin = '', listening, opening = null } = {}) {
  const apps = openInApps.filter(app => app.offers(work)).map(app => appSection(app, work, { origin, listening, opening })).join('');
  const commands = terminalCommands(work);
  const terminal = commands.length ? `<section class="work-open-in-app" aria-labelledby="open-in-terminal"><h3 id="open-in-terminal" class="field-label">Terminal</h3>${commands.map(commandPart).join('')}</section>` : '';
  return `${factsOf(work)}${apps}${terminal}`;
}

/** The dialog that opens a Work Item in an app on the person's computer. `reference` is how people name the Work Item. */
export function openInDialogMarkup(work, reference, state) {
  return `<form method="dialog" class="work-checkout-form"><header class="dialog-header"><h2 id="confirm-title">Open this work in…</h2><button type="submit" class="button ghost icon-only sm" value="close" aria-label="Close" title="Close">${icon('x')}</button></header><div class="dialog-body"><p><strong>${escape(work.workItem.title || `Work Item ${work.workItem.id}`)}</strong> <span class="subtle">${escape(reference)}</span></p><div class="work-open-in-news" data-open-in-news role="status"></div><div data-open-in-choices>${openInChoicesMarkup(work, state)}</div></div><footer class="dialog-footer"><button type="submit" class="button secondary" value="close" autofocus>Close</button></footer></form>`;
}

/**
 * What the person reads after a press: how the app on their computer answered, or why Unfold refused.
 * @param {{ app: string, machine: string }} at
 * @param {{ state: 'opened' | 'failed' | 'collected' | 'waiting' | 'refused', message: string, workspace: string }} outcome
 */
export function openingNews({ app, machine }, { state, message, workspace }) {
  const where = `${openInAppName(app)} on ${machine}`;
  if (state === 'opened') return { tone: 'success', text: `Opened in ${where}${workspace ? `, workspace ${workspace}` : ''}.` };
  if (state === 'collected') return { tone: 'success', text: `${where} is opening it. A large repository takes longer; look there.` };
  if (state === 'refused') return { tone: 'danger', text: message };
  if (state === 'failed') return { tone: 'danger', text: `${where} could not open it${message ? `: ${message}` : '.'}` };
  return { tone: 'attention', text: `${where} did not answer. Check that it is still open, or use the command under Terminal.` };
}

/** {@link openingNews} as a notice in the dialog. */
export function openingNewsMarkup(at, outcome) {
  const { tone, text } = openingNews(at, outcome);
  return callout({ tone, body: `<p>${escape(text)}</p>` });
}
