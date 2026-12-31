import { dl, page, section, skeleton, stack, timeAgo } from '../../components/index.js';
import { collisionCallout } from '../../core/collisions.js';
import { escape } from '../../core/dom.js';
import { harnessName, sessionPlace } from '../../core/linked-sessions.js';
import { linkedFigures, linkedStanding } from './standing.js';
import { conversationPart, sentPart } from './talk.js';
import { commitsPart, workItemsPart } from './work.js';

const mono = value => `<span class="mono">${escape(value)}</span>`;
const unknown = '<span class="subtle">Not reported</span>';

/** The quiet facts under a session's title: where it runs, whose it is and what it works on. */
export function linkedMeta(session) {
  const where = session.repository ? `${session.repository}${session.branch ? ` @ ${session.branch}` : ''}` : session.branch;
  return [escape(sessionPlace(session)), session.model ? escape(session.model) : '', escape(session.mine ? 'Yours' : session.ownerName), where ? mono(where) : ''].filter(Boolean).map(fact => `<span>${fact}</span>`);
}

function detailsPart(session) {
  const { account, dashboardUrl } = session.telemetry ?? {};
  return section({ id: 'linked-session-about', title: 'Details', fold: true, action: '', note: `Started ${timeAgo(session.startedAt)}`, body: dl([
    ['Harness', escape(`${harnessName(session.harness)}${session.harnessVersion ? ` ${session.harnessVersion}` : ''}`)], ...(session.cockpit ? [['Runs in', escape(session.cockpit.name)]] : []),
    ['Model', session.model ? escape(session.model) : unknown], ['Person', escape(session.mine ? 'You' : session.ownerName)],
    ['Repository', session.repository ? mono(session.repository) : unknown], ['Branch', session.branch ? mono(session.branch) : unknown],
    ['Started', timeAgo(session.startedAt)], ['Last heard', timeAgo(session.lastSeenAt)], ['Session id', mono(session.id)],
    ...(account ? [['Claude account', `<span class="mono" title="The account Claude Code reported in its telemetry. Unfold holds no Claude credential.">${escape(account.uuid)}</span>`]] : []),
    ...(session.telemetry ? [['Telemetry', `From Claude Code’s OpenTelemetry export. Prompts and tool content are never read here.${dashboardUrl ? ` <a href="${escape(dashboardUrl)}" target="_blank" rel="noreferrer">Open in Grafana</a>` : ''}`]] : []),
  ], { rows: true }) });
}

/**
 * The page of one agent session that runs outside Unfold: where it stands and what it waits on, the conversation with
 * the place to answer, its Work Items, what it made, and its details. Someone else's session shows what everyone may see.
 * @param {{ session: object, now?: number, titles?: Record<string, string>, suggestions?: object[], clashes?: object[], permissions?: object[] | null, conversation?: object | null, shown?: number, messages?: object[] | null, messagesError?: string, options?: object | null, readiness?: object | null, draft?: object }} model
 * @returns {string}
 */
export function linkedSessionPage({ now = Date.now(), titles = {}, clashes = [], ...rest }) {
  const model = { ...rest, now, titles };
  return page([
    collisionCallout(clashes, { sessionId: model.session.id }), stack([linkedStanding(model), linkedFigures(model.session)], { gap: 'lg' }),
    conversationPart(model), sentPart(model), workItemsPart(model), commitsPart(model), detailsPart(model.session),
  ], { id: 'linked-session-page', label: 'Agent session' });
}

export const loadingLinked = () => page(`<div aria-busy="true">${stack([skeleton({ variant: 'text', rows: 3 }), skeleton({ variant: 'list', rows: 6 })], { gap: 'lg' })}</div>`);
