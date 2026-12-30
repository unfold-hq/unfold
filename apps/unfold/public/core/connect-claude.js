import { escape } from './dom.js';
import { namedDate } from './format.js';
import { badge, button, callout, card, copyLine, disclosure, field, form, note, row, rows, stack } from '../components/index.js';

const routinesDocs = 'https://code.claude.com/docs/en/routines';
const environmentsDocs = 'https://code.claude.com/docs/en/self-hosted-environments';
const savedPrompt = 'Carry out the Ploeg task in the <routine-fire-payload> block.';
const link = (href, text) => `<a href="${href}" target="_blank" rel="noopener noreferrer">${text}<span class="sr-only"> (opens in a new tab)</span></a>`;

function steps() {
  return `<ol><li>In claude.ai, create a routine (${link(routinesDocs, 'how routines work')}). Choose this installation’s ${link(environmentsDocs, 'self-hosted environment')} and the repositories the Team works on.</li><li>Use this as its prompt:${copyLine({ label: 'Prompt', text: savedPrompt, multiline: true })}</li><li>Add an API trigger to the routine. claude.ai then shows a URL and a token, the token only once.</li><li>Paste both here.</li></ol>`;
}

function connectForm(teams, ui) {
  const names = teams.map(entry => entry.team);
  const chosen = names.includes(ui.team) ? ui.team : (teams.find(entry => !entry.routine) ?? teams[0]).team;
  const team = names.length === 1
    ? `<input type="hidden" name="team" value="${escape(names[0])}">`
    : field({ id: 'claude-team', name: 'team', label: 'Team', type: 'select', required: true, value: chosen, options: teams.map(entry => ({ value: entry.team, label: `${entry.team}${entry.routine ? ' (connected)' : ''}` })) });
  const replaces = teams.some(entry => entry.routine);
  const refused = ui.problem ? `<div id="claude-problem" role="alert" tabindex="-1">${callout({ tone: 'danger', title: 'Not connected', body: `<p>${escape(ui.problem)}</p>` })}</div>` : '';
  return stack([steps(), refused, form({ name: 'claude-connect', fields: [
    team,
    field({ id: 'claude-url', name: 'fireUrl', label: 'Trigger URL', type: 'url', required: true, maxlength: 2048, spellcheck: false, value: ui.fireUrl ?? '', hint: 'Starts with https://api.anthropic.com/v1/claude_code/routines/ and ends with /fire.' }),
    field({ id: 'claude-token', name: 'token', label: 'Trigger token', type: 'password', required: true, minlength: 16, maxlength: 512, autocomplete: 'off', spellcheck: false, hint: replaces ? 'A Team that is already connected gets this URL and token instead.' : '' }),
  ], actions: button({ label: 'Connect', variant: 'primary', type: 'submit', id: 'claude-submit', busy: ui.busy }) })]);
}

function connectedRow({ team, routine }) {
  const updated = routine.updatedAt && routine.updatedAt !== routine.registeredAt ? `, token replaced on ${namedDate(routine.updatedAt)}` : '';
  const used = routine.creatorPinned ? 'Only sessions your own Claude account starts are accepted.' : 'No work has started with it yet.';
  return row({ title: `Team ${team}`, text: `Connected on ${namedDate(routine.registeredAt)}${updated}. ${used}`, controls: button({ label: 'Disconnect', size: 'sm', variant: 'danger-ghost', action: 'claude-remove', data: { team }, ariaLabel: `Disconnect your Claude from Team ${team}` }) });
}

const claude = (state, body) => card({ id: 'link-claude', title: 'Claude', subtitle: 'claude.ai', actions: state, body });

/** One Team or several in words: "Team delivery", "Teams delivery and research". */
export const teamsInWords = names => names.length === 1 ? `Team ${names[0]}` : `Teams ${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

const offered = data => Boolean(data && !data.demo && data.served === true && data.refused?.code !== 'routines_not_accepted' && data.teams.length);

/**
 * The Teams that run work on a person's own Claude, split in those they connected and those they did not, or null when
 * there is nothing they can do with it: no Team of theirs does so, the installation does not, or they start no work.
 * @param {object | null} data `GET /api/claude-routines`, null before it is read.
 * @param {string | undefined} role
 * @returns {{ connected: object[], free: object[] } | null}
 */
export function claudeStanding(data, role) {
  if (role === 'viewer' || !offered(data) || data.refused) return null;
  return { connected: data.teams.filter(entry => entry.routine), free: data.teams.filter(entry => !entry.routine) };
}

/**
 * The card on the page of a person's own Claude account, or '' when there is nothing they can do with it, as for
 * `claudeStanding`. `data` is `GET /api/claude-routines`, null before it is read; `ui` holds a failed read, and what was
 * typed in the form with the problem it met. The token is never sent back to the page.
 * @param {object | null} data
 * @param {string | undefined} role
 * @param {{ error?: string, problem?: string, team?: string, fireUrl?: string, busy?: boolean }} ui
 * @returns {string}
 */
export function claudeCard(data, role, ui = {}) {
  const again = button({ label: 'Check again', icon: 'refresh', size: 'sm', action: 'claude-refresh' });
  if (role === 'viewer') return '';
  if (ui.error) return claude('', callout({ tone: 'danger', title: 'Could not read your Claude connection', body: `<p>${escape(ui.error)}</p>`, actions: again }));
  if (!offered(data)) return '';
  if (data.refused) return claude('', callout({ tone: 'danger', title: 'Ploeg refused', body: `<p>${escape(data.refused.message)} (${escape(data.refused.code)})</p>`, actions: again }));
  const { connected, free } = claudeStanding(data, role);
  const status = connected.length ? badge({ tone: 'success', glyph: 'check-circle', label: 'Linked' }) : badge({ tone: 'neutral', glyph: 'circle-dashed', label: 'Not linked' });
  const who = teamsInWords(data.teams.map(entry => entry.team));
  const why = `<p><strong>${connected.length ? 'With this link you can' : 'Link Claude to'}</strong> ${escape(`start work of ${who} on your own Claude account and limits, with Start with my Claude on a Work Item that waits for you. The task and the repository then go to Anthropic.`)} Other Teams do not need it.</p>`;
  const setup = disclosure({ summary: !connected.length ? 'Link Claude' : free.length ? 'Connect another Team or replace a token' : 'Replace the token', body: connectForm(data.teams, ui), id: 'claude-setup', open: !connected.length || Boolean(ui.problem || ui.busy) });
  const kept = note({ icon: 'lock', text: 'Ploeg keeps the token in its secret store. Unfold never stores or shows it, and no Claude login is stored anywhere.' });
  return `${claude(status, stack([why, connected.length ? rows(connected.map(connectedRow)) : '', setup]))}${kept}`;
}
