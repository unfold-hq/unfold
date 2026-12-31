import { createHash } from 'node:crypto';
import type { Board, ProjectView, TicketRow, Requests } from './contract.ts';

export const spaceKey = (server: string) => createHash('sha256').update(server).digest('hex').slice(0, 24);
export const scoped = (key: string, id: string) => key && id ? `@${key}/${id}` : id;

export function destination(name: keyof Requests, input: Record<string, string>) {
  const fields = name.startsWith('ticket') ? ['source', 'project'] : name === 'project-here' ? ['chosen'] : name === 'confirm' ? ['token'] : ['id'];
  const keys = new Set<string>();
  const local = { ...input };
  for (const field of fields) {
    const value = input?.[field];
    if (!value) continue;
    const match = /^@([a-f0-9]{24})\//.exec(value);
    keys.add(match?.[1] ?? '');
    if (match) local[field] = value.slice(match[0].length);
  }
  if (keys.size > 1) throw new Error('The ticket and project belong to different Unfold servers.');
  return { key: [...keys][0] ?? '', local };
}

export function scopedBoard(key: string, board: Board | null): Board | null {
  return board && { ...board, here: null, groups: board.groups.map(group => ({ ...group, rows: group.rows.map(row => ({ ...row, id: scoped(key, row.id) })) })) };
}

export function scopedProject(key: string, project: ProjectView): ProjectView {
  return { ...project, id: scoped(key, project.id),
    groups: project.groups.map(group => ({ ...group, rows: group.rows.map(row => ({ ...row, id: scoped(key, row.id) })) })),
    turns: project.turns.map(turn => ({ ...turn, parts: turn.parts.map(part => {
      if (part.kind === 'news') return { ...part, id: scoped(key, part.id) };
      if (part.kind === 'offer') return { ...part, workItemId: scoped(key, part.workItemId) };
      return part;
    }) })) };
}

export function scopedAnswer(key: string, name: keyof Requests, answer: any) {
  const id = (value: string) => scoped(key, value);
  const ticket = (row: TicketRow) => ({ ...row, source: id(row.source), taken: row.taken && { ...row.taken, workItemId: id(row.taken.workItemId) } });
  switch (name) {
    case 'project': case 'project-say': case 'project-stop': case 'project-decide': return scopedProject(key, answer);
    case 'project-tickets': return { lists: (answer as Requests['project-tickets']['output']).lists.map(list => ({ ...list, id: id(list.id), tickets: list.tickets.map(ticket) })) };
    case 'ticket': return ticket(answer);
    case 'ticket-make': return { ...answer, source: id(answer.source) };
    case 'ticket-take': case 'ticket-give': return { ...answer, workItemId: id(answer.workItemId) };
    case 'agent-preview': case 'preview': return { ...answer, token: id(answer.token) };
    case 'work-change':
    case 'work': case 'work-look': case 'confirm': return { ...answer, id: id(answer.id) };
    default: return answer;
  }
}
