import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { publicSession, type Store, type StoredUser } from '../store.ts';
import type { Session } from '../types.ts';
import { withoutKnownSecrets } from '../redaction.ts';
import { databaseTables, rowOrder, tableEntities, tableRow, type TableEntity } from '../tenant-export.ts';

type Row = Record<string, unknown>;
type Named = Pick<StoredUser, 'id' | 'name'>;

/** The format name and version of the copy of what Unfold keeps about a person. */
export const personalDataFormat = { name: 'unfold-personal-data', version: 1 } as const;

const audit = 'audit-records';
const sessionsEntity: TableEntity = { entity: 'sessions', table: 'sessions', scope: { by: 'person', column: 'owner_id' }, json: ['body'], collect: 'id', description: 'Workbench sessions the person started: the task as they wrote it, its settings and its state.' };
const every: readonly TableEntity[] = [sessionsEntity, ...tableEntities];

/** The entities whose table this database has. */
function entitiesOf(db: DatabaseSync): TableEntity[] {
  const present = new Set(databaseTables(db));
  return every.filter(entity => present.has(entity.table));
}

/** What only the person themselves used: their choices, what they looked at and collected, their chats and their sign-ins. Nobody else misses it. */
export const theirOwn: readonly (readonly [table: string, column: string])[] = [
  ['logins', 'user_id'], ['editor_credentials', 'user_id'], ['idp_user_ids', 'user_id'], ['scim_users', 'user_id'],
  ['notify_outbox', 'user_id'], ['notify_shown', 'user_id'], ['notify_targets', 'user_id'], ['notify_preferences', 'user_id'], ['notify_slack_links', 'user_id'], ['notify_slack_pending', 'user_id'],
  ['agent_host_views', 'user_id'], ['changeset_reviews', 'user_id'], ['flag_choices', 'user_id'], ['now_snoozes', 'user_id'], ['start_permissions', 'user_id'], ['project_coordination', 'user_id'],
  ['card_identities', 'user_id'], ['card_binders', 'user_id'], ['card_seen', 'user_id'], ['card_packs', 'user_id'], ['card_pulls', 'user_id'], ['card_worlds', 'user_id'],
  ['chats', 'owner_id'], ['linked_session_remote_approval', 'owner_id'], ['prepared_starts', 'user_id'], ['refinement_follows', 'user_id'],
];

const childrenOfTheirOwn: readonly (readonly [table: string, column: string, parent: string])[] = [
  ['chat_turns', 'chat_id', 'SELECT id FROM chats WHERE owner_id=?'],
  ['scim_group_members', 'member_id', 'SELECT id FROM scim_users WHERE user_id=?'],
];

const namesSomebody = /(?:by|author|actor|owner|person|user|assignee|email|steward|(?:user|owner|opened|display|person)_?name)$/i;

function visit(value: unknown, person: Named, key: string, name: string | undefined): { value: unknown; found: boolean } {
  if (typeof value === 'string') {
    if (value === person.id) return { value, found: true };
    return value === person.name && namesSomebody.test(key) ? { value: name ?? value, found: true } : { value, found: false };
  }
  if (Array.isArray(value)) {
    const items = value.map(item => visit(item, person, key, name));
    return { value: items.map(item => item.value), found: items.some(item => item.found) };
  }
  if (!value || typeof value !== 'object') return { value, found: false };
  const about = (value as Row).id === person.id || namesSomebody.test(key);
  const entries = Object.entries(value).map(([field, item]) => [field, visit(item, person, about && field === 'name' ? 'user_name' : field, name)] as const);
  return { value: Object.fromEntries(entries.map(([field, item]) => [field, item.value])), found: entries.some(([, item]) => item.found) };
}

function parsed(text: unknown): unknown {
  if (typeof text !== 'string') return undefined;
  try { return JSON.parse(text); } catch { return undefined; }
}

const quoted = (name: string) => JSON.stringify(name);
const textColumns = (db: DatabaseSync, table: string): string[] => (db.prepare(`PRAGMA table_info(${quoted(table)})`).all() as { name: string; type: string }[]).filter(column => /TEXT|CHAR/i.test(column.type)).map(column => column.name);

/** The rows of a table that may name the person: a column holds their id or name, or a JSON column holds one of them as a whole string. */
function* candidates(db: DatabaseSync, entity: TableEntity, person: Named): Iterable<Row> {
  const columns = textColumns(db, entity.table);
  if (!columns.length) return;
  const tests = columns.map(column => entity.json?.includes(column) ? `(instr(${quoted(column)}, ?) > 0 OR instr(${quoted(column)}, ?) > 0)` : `${quoted(column)} IN (?, ?)`);
  const values = columns.flatMap(column => entity.json?.includes(column) ? [JSON.stringify(person.id), JSON.stringify(person.name)] : [person.id, person.name]);
  yield* db.prepare(`SELECT * FROM ${quoted(entity.table)} WHERE ${tests.join(' OR ')} ORDER BY ${rowOrder(db, entity.table)}`).iterate(...values) as Iterable<Row>;
}

function namesPerson(entity: TableEntity, row: Row, person: Named): boolean {
  return Object.entries(row).some(([column, value]) => visit(entity.json?.includes(column) ? parsed(value) : value, person, column, undefined).found);
}

/** The entities whose rows belong to something the person owns, with the query that finds those owners' ids. */
function ownedBy(entity: TableEntity): string | undefined {
  if (entity.scope.by !== 'parent') return undefined;
  const { parent } = entity.scope;
  const owner = every.find(candidate => candidate.entity === parent);
  return owner?.scope.by === 'person' ? `SELECT id FROM ${quoted(owner.table)} WHERE ${quoted(owner.scope.column)}=?` : undefined;
}

function* rowsAbout(db: DatabaseSync, entity: TableEntity, person: Named): Iterable<Row> {
  const query = ownedBy(entity);
  const column = entity.scope.by === 'parent' ? entity.scope.column : '';
  const owners = new Set(query ? (db.prepare(query).all(person.id) as { id: string }[]).map(row => row.id) : []);
  if (query) yield* db.prepare(`SELECT * FROM ${quoted(entity.table)} WHERE ${quoted(column)} IN (${query}) ORDER BY ${rowOrder(db, entity.table)}`).iterate(person.id) as Iterable<Row>;
  for (const row of candidates(db, entity, person)) if (!owners.has(String(row[column])) && namesPerson(entity, row, person)) yield row;
}

function copiedRow(entity: TableEntity, row: Row): Row {
  const copied = tableRow(entity, row);
  const session = entity === sessionsEntity ? copied.body as Session | null : null;
  return Array.isArray(session?.runs) ? { ...copied, body: publicSession(session) } : copied;
}

/** What the copy does not hold, for whoever reads it. */
export const keptElsewhere: readonly string[] = [
  'Ploeg, which runs the agents, knows a person only by the id in this file.',
  'Your forge and your task tracker keep what the person wrote there.',
  'Unfold keeps secrets, such as sign-in tokens, and leaves them out of this file.',
  'Logs and backups keep what they held when they were written, for as long as you keep them.',
];

/**
 * Everything Unfold keeps that names `person`, as the text of one JSON document in parts: per kind of record what it is
 * and its rows. Secrets are left out. Rows may name other people as well, so somebody reads the copy before it is given.
 */
export function* personalDataCopy(store: Store, person: StoredUser, { secrets, now }: { secrets: readonly string[]; now: Date }): Iterable<string> {
  const { passwordHash: _passwordHash, ...account } = person;
  const safe = (value: unknown) => withoutKnownSecrets(JSON.stringify(value), secrets);
  yield `{"format":"${personalDataFormat.name}","formatVersion":${personalDataFormat.version},"createdAt":${JSON.stringify(now.toISOString())},\n"person":${safe(account)},\n"keptElsewhere":${JSON.stringify(keptElsewhere)},\n"kept":{`;
  let kinds = 0;
  for (const entity of entitiesOf(store.db)) {
    let rows = 0;
    for (const row of rowsAbout(store.db, entity, person)) yield `${rows++ ? ',\n' : `${kinds++ ? ',' : ''}\n${JSON.stringify(entity.entity)}:{"description":${JSON.stringify(entity.description)},"rows":[\n`}${safe(copiedRow(entity, row))}`;
    if (rows) yield '\n]}';
  }
  yield '\n}}\n';
}

/** The name an account gets once its person was removed. It says nothing about who it was, and the same account always gets the same one. */
export function removedName(id: string): string { return `Removed person ${createHash('sha256').update(id).digest('hex').slice(0, 6)}`; }

/** Whether the person behind an account was removed. */
export function isRemoved(person: Named): boolean { return person.name.startsWith(removedName(person.id)); }

/** What removing a person did: how many records of only theirs are gone, in how many others the name changed, and how many records of the audit trail still name them, with the time of the newest. */
export type RemovedPerson = { deleted: number; renamed: number; audit: { records: number; newest: string | null } };

function rename(db: DatabaseSync, entity: TableEntity, person: Named, name: string): number {
  const order = rowOrder(db, entity.table);
  const changed = [...candidates(db, entity, person)].flatMap(row => {
    const changes = Object.entries(row).flatMap(([column, value]): [string, string][] => {
      const json = entity.json?.includes(column) ? parsed(value) : undefined;
      const result = visit(json ?? value, person, column, name);
      const text = json === undefined ? result.value : JSON.stringify(result.value);
      return result.found && typeof text === 'string' && text !== value && (json === undefined || JSON.stringify(json) !== text) ? [[column, text]] : [];
    });
    return changes.length ? [{ row, changes }] : [];
  });
  if (!changed.length) return 0;
  const keys = order === 'rowid' ? (db.prepare(`PRAGMA table_info(${quoted(entity.table)})`).all() as { name: string; pk: number }[]).filter(column => column.pk > 0).map(column => column.name) : order.split(', ').map(column => JSON.parse(column) as string);
  for (const { row, changes } of changed) {
    const where = keys.length ? keys : Object.keys(row);
    db.prepare(`UPDATE ${quoted(entity.table)} SET ${changes.map(([column]) => `${quoted(column)}=?`).join(', ')} WHERE ${where.map(column => `${quoted(column)} IS ?`).join(' AND ')}`).run(...changes.map(([, text]) => text), ...where.map(column => row[column] as string | number | null));
  }
  return changed.length;
}

/**
 * Removes a person from what Unfold keeps: deletes what only they used, and puts {@link removedName} where other
 * records name them, so work, spend and decisions stay whole. The audit trail is not touched, because it proves that
 * nobody changed it; its records go when they are as old as its retention. Text people typed stays as it is.
 */
export function removePerson(store: Store, person: Named): RemovedPerson {
  const { db } = store;
  const present = new Set(databaseTables(db));
  const entities = entitiesOf(db);
  return store.transaction(() => {
    let deleted = 0;
    for (const [table, column, parent] of childrenOfTheirOwn) if (present.has(table)) deleted += Number(db.prepare(`DELETE FROM ${table} WHERE ${column} IN (${parent})`).run(person.id).changes);
    for (const [table, column] of theirOwn) if (present.has(table)) deleted += Number(db.prepare(`DELETE FROM ${table} WHERE ${column}=?`).run(person.id).changes);
    deleted += Number(db.prepare("DELETE FROM internal_state WHERE substr(id, 1, 5)='link:' AND substr(id, -length(?))=? OR id=?").run(`:${person.id}`, `:${person.id}`, `claude-routines:${person.id}`).changes);
    const name = store.renameUser(person.id, removedName(person.id));
    let renamed = 0;
    for (const entity of entities) if (!entity.table.startsWith('audit_')) renamed += rename(db, entity, person, name);
    const trail = entities.filter(entity => entity.entity === audit).flatMap(entity => [...rowsAbout(db, entity, person)].map(row => String(row.at))).sort();
    return { deleted, renamed, audit: { records: trail.length, newest: trail.at(-1) ?? null } };
  });
}
