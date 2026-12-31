import { button, composer, message, messageList, note, row, rows, section, stack, timeAgo } from '../../components/index.js';
import { escape } from '../../core/dom.js';
import { dateTime, money } from '../../core/format.js';

const deliveryWords = {
  waiting: 'Waiting for Desktop', accepted: 'Accepted by Desktop', running: 'In progress',
  failed: 'Delivery failed', uncertain: 'Check the original chat before sending again.',
  blocked: 'The chat changed. Cancel this message and check the latest reply.',
  expired: 'Expired', cancelled: 'Cancelled', complete: 'Complete',
};

export function desktopList(chats, groups, choice, hosts = []) {
  if (!hosts.length && !chats?.length && !groups?.length) return '';
  const mine = chats.map(c => row({ title: c.model || c.agent, text: c.chat.slice(0, 8), time: timeAgo(new Date(c.synced).toISOString()), href: '#desktop-chat/' + encodeURIComponent(c.chat), icon: 'bot' }));
  const counts = groups.map(g => row({ title: g.team, text: g.week, meta: [
    `${g.sessions} chats · ${g.turns} messages · ${g.errors} errors`,
    `${g.tickets} with a Work Item · ${g.handoffs} handed off · ${g.finished} finished`,
    `${g.switches} switches`, g.timed ? `${Math.round(g.elapsed / g.timed)} ms per turn (${g.timed} measured)` : '',
    g.measured ? `${g.tokens} tokens (${g.measured} measured)` : 'Tokens unknown',
    g.settled ? `${money(g.usd)} settled (${g.settled} measured)` : 'Cost unknown',
    ...g.choices.map(c => `${c.model} · ${c.contributors}`),
  ].filter(Boolean).map(escape) }));
  return stack([
    hosts.length ? section({ id: 'personal-hosts', title: 'Personal hosts', description: 'Last registration for each project. A host may be offline.', body: rows(hosts.map(host => row({ title: host.kind === 'local' ? 'Local computer' : 'Kubernetes', text: host.project, time: timeAgo(new Date(host.seen).toISOString()), href: '#projects/' + encodeURIComponent(host.project) }))) }) : '',
    mine.length ? section({ id: 'desktop-private', title: 'Desktop chats', description: 'Only you can read these encrypted copies. Messages wait up to 24 hours for the original computer.', body: rows(mine) }) : '',
    choice?.revision ? section({ id: 'desktop-metrics', title: 'Desktop measurements', description: 'Share Desktop timings and include your chats in Team totals when device telemetry is on. Conversation text stays private. Turning this off removes stored timings.', body: button({ label: choice.enabled ? 'Turn off Desktop measurements' : 'Allow Desktop measurements', action: 'desktop-metrics' }) }) : '',
    counts.length ? section({ id: 'desktop-teams', title: 'Team usage', description: 'Only groups of at least five contributors are shown.', body: rows(counts) }) : '',
  ]);
}

export function desktopConversation(chat, draft) {
  const title = chat.model || chat.agent;
  const conversation = chat.entries.map(entry => message({ own: entry.kind === 'prompt', who: entry.kind === 'prompt' ? 'You' : title, text: entry.text, time: escape(dateTime(new Date(entry.at).toISOString())) }));
  const observations = chat.observations.map(o => row({ title: o.provider, text: o.model, meta: [
    o.failed ? 'Failed' : '', o.duration == null ? '' : `${o.duration} ms`,
    o.input == null || o.output == null ? 'Tokens unknown' : `${o.input} input tokens · ${o.output} output tokens (estimate)`,
  ].filter(Boolean).map(escape) }));
  const delivery = chat.messages.map(m => {
    const cancel = (['waiting','blocked'].includes(m.state) || (chat.team && ['accepted','running'].includes(m.state))) ? button({ label: 'Cancel', action: 'desktop-cancel', data: { message: m.id } }) : '';
    const price = m.usd == null ? 'Cost unknown' : m.costStatus === 'settled' ? money(m.usd) : 'Cost pending';
    const usage = m.input == null || m.output == null ? '' : `${m.input} input tokens · ${m.output} output tokens`;
    return row({ title: deliveryWords[m.state], text: m.error || '', meta: [m.reported, usage, price, m.state === 'complete' ? '' : m.text].filter(Boolean).map(escape), controls: cancel });
  });
  const synced = dateTime(new Date(chat.synced).toISOString());
  return section({ id: 'desktop-conversation', title, description: `Last synced ${synced}. The computer may be offline.`,
    actions: button({ label: 'Refresh', action: 'desktop-refresh' }) + (chat.model || chat.portable ? '' : button({ label: 'Open on Desktop', action: 'desktop-open' })),
    body: `<div data-private>${stack([
      chat.truncated ? note({ text: 'Older messages may only be available on the original computer.' }) : '',
      chat.entries.some(e => e.partial) ? note({ text: 'The last reply is incomplete.' }) : '',
      conversation.length ? messageList(conversation) : note({ text: 'No messages have synced yet.' }),
      observations.length ? rows(observations) : '',
      chat.estimate == null ? '' : note({ text: `Claude telemetry estimate ${money(chat.estimate)}. Excluded from settled spend.` }),
      delivery.length ? rows(delivery) : '',
      chat.portable ? note({ text: 'Follow this session on its active host.' }) : composer({ form: 'desktop-send', id: 'desktop-message', label: 'Send to this session', value: draft ?? '', maxlength: 12000, note: 'Your message waits up to 24 hours for the original computer. Local permissions still apply.', actions: button({ label: 'Send', type: 'submit', variant: 'primary' }) }),
      button({ label: 'Erase synced copy', action: 'desktop-erase' }),
    ])}</div>` });
}
