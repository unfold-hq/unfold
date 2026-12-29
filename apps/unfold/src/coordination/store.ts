import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

/** Whether the coordinator sends an answer it found itself, or shows it to a person first. */
export type CoordinationMode = 'propose' | 'answer';
/** That a person lets a coordinator work for them in one Client Project, until a day. */
export type Coordination = { projectId: string; userId: string; mode: CoordinationMode; until: string; since: string };

/** `question` waits for an answer, `tell` is meant for one other task, `said` for the tasks of the same Epic, `decision` and `delivered` for all of them. */
export type MessageKind = 'question' | 'tell' | 'said' | 'decision' | 'delivered';
/**
 * `waiting` until the coordinator dealt with it, `asked` while another task owes the answer, `proposed` while a person
 * looks at an answer, `answering` while Ploeg is told; then `answered`, `sent`, `shared`, `person` or `missed`.
 */
export type MessageState = 'waiting' | 'asked' | 'proposed' | 'answering' | 'answered' | 'sent' | 'shared' | 'person' | 'missed';
/** Words an answer rests on, and where they stand. */
export type Quote = { source: string; words: string };
/** One message in a project. `answeredBy` is `coordinator`, `agent`, or the id of the person who sent the answer, and `person` the id of whoever decided something for the whole project. `circle` is the Epic a `said` message stays in, with `toTitle` its title, and empty for the whole project; `fromTask` is the task whose version said it. */
export type Message = {
  seq: number; id: string; projectId: string; kind: MessageKind; from: string; fromTitle: string; to: string; toTitle: string; questionId: string; text: string;
  state: MessageState; answer: string; quotes: Quote[]; answeredBy: string; person: string; circle: string; fromTask: string; reason: string; tries: number; createdAt: string; settledAt: string | null;
};

type Row = Record<string, string | number | null>;
const messageOf = (row: Row): Message => ({
  seq: Number(row.seq), id: String(row.id), projectId: String(row.client_project_id), kind: String(row.kind) as MessageKind, from: String(row.from_item), fromTitle: String(row.from_title), to: String(row.to_item), toTitle: String(row.to_title),
  questionId: String(row.question_id), text: String(row.text), state: String(row.state) as MessageState, answer: String(row.answer), quotes: JSON.parse(String(row.quotes)) as Quote[], answeredBy: String(row.answered_by),
  person: String(row.person), circle: String(row.circle), fromTask: String(row.from_task), reason: String(row.reason), tries: Number(row.tries), createdAt: String(row.created_at), settledAt: row.settled_at === null ? null : String(row.settled_at),
});
const open = "('waiting','asked','proposed','answering')";

/** The tables behind {@link CoordinationStore}. */
export const coordinationTables = `
  CREATE TABLE IF NOT EXISTS project_coordination (client_project_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, mode TEXT NOT NULL, until TEXT NOT NULL, since TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS project_messages (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, client_project_id TEXT NOT NULL, key TEXT NOT NULL, kind TEXT NOT NULL, from_item TEXT NOT NULL DEFAULT '', from_title TEXT NOT NULL DEFAULT '', to_item TEXT NOT NULL DEFAULT '', to_title TEXT NOT NULL DEFAULT '', question_id TEXT NOT NULL DEFAULT '', text TEXT NOT NULL, state TEXT NOT NULL, answer TEXT NOT NULL DEFAULT '', quotes TEXT NOT NULL DEFAULT '[]', answered_by TEXT NOT NULL DEFAULT '', person TEXT NOT NULL DEFAULT '', circle TEXT NOT NULL DEFAULT '', from_task TEXT NOT NULL DEFAULT '', reason TEXT NOT NULL DEFAULT '', tries INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, settled_at TEXT, UNIQUE (client_project_id, key));
  CREATE TABLE IF NOT EXISTS project_told (client_project_id TEXT NOT NULL, work_item_id TEXT NOT NULL, upto INTEGER NOT NULL, PRIMARY KEY (client_project_id, work_item_id));
`;

/** Which projects have a coordinator, and every message it passed on, in the workbench database. */
export class CoordinationStore {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
    this.db.exec(coordinationTables);
    const columns = new Set((this.db.prepare('PRAGMA table_info(project_messages)').all() as { name: string }[]).map(column => column.name));
    for (const column of ['circle', 'from_task']) if (!columns.has(column)) this.db.exec(`ALTER TABLE project_messages ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`);
  }
  all(): Coordination[] { return (this.db.prepare('SELECT * FROM project_coordination ORDER BY client_project_id').all() as Row[]).map(row => ({ projectId: String(row.client_project_id), userId: String(row.user_id), mode: String(row.mode) as CoordinationMode, until: String(row.until), since: String(row.since) })); }

  of(projectId: string): Coordination | undefined { return this.all().find(entry => entry.projectId === projectId); }

  put({ projectId, userId, mode, until, since }: Coordination): void {
    this.db.prepare('INSERT INTO project_coordination(client_project_id,user_id,mode,until,since) VALUES(?,?,?,?,?) ON CONFLICT(client_project_id) DO UPDATE SET user_id=excluded.user_id, mode=excluded.mode, until=excluded.until').run(projectId, userId, mode, until, since);
  }

  end(projectId: string): void { this.db.prepare('DELETE FROM project_coordination WHERE client_project_id=?').run(projectId); }

  /** Writes a message down once: the same `key` in the same project adds nothing. */
  add(message: Pick<Message, 'projectId' | 'kind' | 'text' | 'state' | 'createdAt'> & Partial<Pick<Message, 'from' | 'fromTitle' | 'to' | 'toTitle' | 'questionId' | 'person' | 'circle' | 'fromTask' | 'reason' | 'settledAt'>> & { key: string }): void {
    this.db.prepare('INSERT OR IGNORE INTO project_messages(id,client_project_id,key,kind,from_item,from_title,to_item,to_title,question_id,person,circle,from_task,reason,text,state,created_at,settled_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(randomUUID(), message.projectId, message.key, message.kind, message.from ?? '', message.fromTitle ?? '', message.to ?? '', message.toTitle ?? '', message.questionId ?? '', message.person ?? '', message.circle ?? '', message.fromTask ?? '', message.reason ?? '', message.text, message.state, message.createdAt, message.settledAt ?? null);
  }

  get(projectId: string, id: string): Message | undefined {
    const row = this.db.prepare('SELECT * FROM project_messages WHERE client_project_id=? AND id=?').get(projectId, id) as Row | undefined;
    return row && messageOf(row);
  }

  /** The newest messages of a project, newest first. */
  newest(projectId: string, limit: number): Message[] { return (this.db.prepare('SELECT * FROM project_messages WHERE client_project_id=? ORDER BY seq DESC LIMIT ?').all(projectId, limit) as Row[]).map(messageOf); }

  /** Every message still to be dealt with, oldest first. */
  open(projectId: string): Message[] { return (this.db.prepare(`SELECT * FROM project_messages WHERE client_project_id=? AND state IN ${open} ORDER BY seq`).all(projectId) as Row[]).map(messageOf); }

  /** What is for more than one task after message `seq`, oldest first: what is settled for the whole project, and what agents said to their Epic. */
  shared(projectId: string, seq = 0): Message[] { return (this.db.prepare("SELECT * FROM project_messages WHERE client_project_id=? AND state='shared' AND seq>? ORDER BY seq").all(projectId, seq) as Row[]).map(messageOf); }

  question(projectId: string, from: string, questionId: string): Message | undefined {
    const row = this.db.prepare("SELECT * FROM project_messages WHERE client_project_id=? AND from_item=? AND question_id=? AND kind='question'").get(projectId, from, questionId) as Row | undefined;
    return row && messageOf(row);
  }

  /** How many questions of a Work Item the coordinator answered without a person. */
  answeredFor(projectId: string, from: string): number { return (this.db.prepare("SELECT count(*) AS n FROM project_messages WHERE client_project_id=? AND from_item=? AND kind='question' AND answered_by IN ('coordinator','agent')").get(projectId, from) as { n: number }).n; }

  has(projectId: string, key: string): boolean { return this.db.prepare('SELECT 1 FROM project_messages WHERE client_project_id=? AND key=?').get(projectId, key) !== undefined; }

  /** How many things a Work Item said to others that were passed on. */
  toldBy(projectId: string, from: string): number { return (this.db.prepare("SELECT count(*) AS n FROM project_messages WHERE client_project_id=? AND from_item=? AND kind IN ('tell','said') AND state<>'missed'").get(projectId, from) as { n: number }).n; }

  change(id: string, change: Partial<Pick<Message, 'state' | 'answer' | 'quotes' | 'answeredBy' | 'reason' | 'tries' | 'settledAt'>>): void {
    const columns = { state: change.state, answer: change.answer, quotes: change.quotes && JSON.stringify(change.quotes), answered_by: change.answeredBy, reason: change.reason, tries: change.tries, settled_at: change.settledAt };
    const named = Object.entries(columns).filter((entry): entry is [string, string | number | null] => entry[1] !== undefined);
    this.db.prepare(`UPDATE project_messages SET ${named.map(([name]) => `${name}=?`).join(', ')} WHERE id=?`).run(...named.map(([, value]) => value), id);
  }

  /** The last shared message a Work Item was told about, or undefined when it was not introduced yet. */
  told(projectId: string, workItemId: string): number | undefined { return (this.db.prepare('SELECT upto FROM project_told WHERE client_project_id=? AND work_item_id=?').get(projectId, workItemId) as { upto: number } | undefined)?.upto; }

  tell(projectId: string, workItemId: string, upto: number): void { this.db.prepare('INSERT INTO project_told(client_project_id,work_item_id,upto) VALUES(?,?,?) ON CONFLICT(client_project_id,work_item_id) DO UPDATE SET upto=excluded.upto').run(projectId, workItemId, upto); }

  introduced(projectId: string): number { return (this.db.prepare('SELECT count(*) AS n FROM project_told WHERE client_project_id=?').get(projectId) as { n: number }).n; }
}
