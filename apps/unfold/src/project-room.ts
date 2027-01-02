import { createHash, randomUUID } from 'node:crypto';
import type { ProjectDesk } from './client-projects.ts';
import type { Database } from './storage/database.ts';
import { TaskError } from './task-providers/shared.ts';
import { administers } from './tenant-scope.ts';
import type { User } from './types.ts';

type Message = { by: string; at: string; text: string; recipients: string[] };
type Room = { members: string[]; messages: Message[] };
const denied = (): never => { throw new TaskError(403, 'forbidden', 'You are not assigned to this team conversation.'); };
const changed = (): never => { throw new TaskError(409, 'room_changed', 'The conversation changed. Check who is here before sharing again.'); };

export class ProjectRoom {
  private readonly db: Database;
  private readonly projects: Pick<ProjectDesk, 'held' | 'mayEdit' | 'nameFor'>;
  private readonly person: (id: string) => User | undefined;
  private readonly find: (name: string) => string | undefined;
  private readonly enforced: boolean;

  constructor(db: Database, projects: ProjectRoom['projects'], person: ProjectRoom['person'], find: ProjectRoom['find'], enforced: boolean) {
    this.db = db;
    this.projects = projects;
    this.person = person;
    this.find = find;
    this.enforced = enforced;
  }

  visit(user: User, id: string, method: string, input: Record<string, unknown>) {
    if (!['GET', 'PUT', 'POST'].includes(method)) throw new TaskError(405, 'method', 'Use GET, PUT or POST for a team conversation.');
    const project = this.projects.held(user, id);
    const row = this.db.prepare('SELECT revision, body FROM project_rooms WHERE client_project_id=?').get(id);
    const owner = project.ownerId ?? (administers(user, project, this.enforced) ? user.id : '');
    const room: Room = row ? JSON.parse(String(row.body)) : { members: [owner], messages: [] };
    const active = (key: string) => {
      const account = this.person(key);
      return account && this.projects.nameFor(account, id) !== undefined ? account : undefined;
    };
    if (!room.members.includes(user.id) || !active(user.id)) return denied();
    const mayEdit = this.projects.mayEdit(user, project.tenant);
    const manage = mayEdit && room.members[0] === user.id;
    const people = () => room.members.flatMap(key => {
      const account = active(key);
      return account ? [[key, account.name] as const] : [];
    });
    const audience = (list: ReturnType<typeof people>) => createHash('sha256').update(JSON.stringify([id, list])).digest('hex');
    if (method === 'PUT') {
      if (!manage) throw new TaskError(403, 'forbidden', 'Only the project owner can change who is here.');
      const adding = typeof input.add === 'string';
      const name = adding ? input.add : input.remove;
      const key = !(adding && 'remove' in input) && typeof name === 'string' && this.find(name.trim());
      if (!key || (adding ? !active(key) || room.members.includes(key) : !room.members.includes(key) || key === user.id)) {
        throw new TaskError(404, 'room_member', 'Choose an existing account with access to this project.');
      }
      if (adding) room.members.push(key);
      else {
        room.members = room.members.filter(member => member !== key);
        for (const message of room.messages) message.recipients = message.recipients.filter(member => member !== key);
      }
    } else if (method === 'POST') {
      if (!mayEdit) throw new TaskError(403, 'forbidden', 'Viewers can only read the team conversation.');
      const list = people();
      if (input.audience !== audience(list)) return changed();
      const text = typeof input.text === 'string' ? input.text.trim() : '';
      if (!text || text.length > 4000 || list.length < 2) throw new TaskError(400, 'room_text', 'Share up to 4000 characters with at least one other person.');
      room.messages = [...room.messages.slice(-99), { by: user.name, at: new Date().toISOString(), text, recipients: list.map(([key]) => key) }];
    }
    if (method !== 'GET') {
      const body = JSON.stringify(room), revision = randomUUID();
      const result = row
        ? this.db.prepare('UPDATE project_rooms SET revision=?, body=? WHERE client_project_id=? AND revision=?').run(revision, body, id, row.revision)
        : this.db.prepare('INSERT INTO project_rooms(client_project_id,revision,body) VALUES(?,?,?) ON CONFLICT(client_project_id) DO NOTHING').run(id, revision, body);
      if (!result.changes) return changed();
    }
    const list = people();
    return {
      project: project.name, manage, mayEdit, people: list.map(([, name]) => name), audience: audience(list),
      messages: room.messages.filter(message => message.recipients.includes(user.id)).map(({ by, at, text }) => ({ by, at, text })),
    };
  }
}
