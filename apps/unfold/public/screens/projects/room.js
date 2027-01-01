import { button, field, message, messageList, note, page, row, rows, section, stack, timeAgo } from '../../components/index.js';

function assignments({ people }) {
  const members = people.slice(1).map(name => row({
    title: name, controls: button({ label: 'Remove', action: 'room-remove', ariaLabel: `Remove ${name}`, data: { name }, size: 'sm' }),
  }));
  const add = `<form data-form="room-add">${stack([
    field({ id: 'room-name', label: 'Account name', name: 'account', required: true, hint: 'Only people who already have project access can join. They see new messages from then on.' }),
    button({ label: 'Add to conversation', type: 'submit' }),
  ])}</form>`;
  return section({ title: 'Manage participants', fold: true, id: 'room-management', body: stack([members.length ? rows(members) : '', add]) });
}

export function projectRoom(room, error) {
  if (!room) return page(note({ text: error || 'Opening the team conversation…' }));
  const { people, mayEdit, manage, messages, audience } = room;
  const list = people.join(', ');
  const send = mayEdit && people.length > 1 ? `<form data-form="room-share" data-audience="${audience}">${stack([
    field({ id: 'room-text', label: 'Message or selected text', name: 'text', type: 'textarea', rows: 4, maxlength: 4000, required: true, hint: 'Only what you type or paste here is shared. Agents do not receive it.' }),
    note({ text: `Visible to ${list}` }),
    button({ type: 'submit', variant: 'primary', label: 'Share with these people' }),
  ])}</form>` : '';
  return page(stack([
    note({ text: `Participants · ${list}` }),
    manage ? assignments(room) : '',
    messages.length ? messageList(messages.map(({ by, at, text }) => message({ who: by, time: timeAgo(at), text })), { label: 'Team messages', live: true }) : note({ text: 'No messages yet.' }),
    send,
  ]), { width: 'reading' });
}
