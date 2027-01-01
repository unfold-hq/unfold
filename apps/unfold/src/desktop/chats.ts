import { inspect, transition, type Control, type PersonalHost } from './portable.ts';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { seal, open, parsedStoreKey } from '../store.ts';
import { cleanText } from '../ask/service.ts';
import type { ChatService, ChatHistoryEntry } from '../chat/service.ts';
import type { User } from '../types.ts';
import type { PloegChatRecord } from '../ploeg.ts';

type Fields = Record<string, unknown>;
type Entry = { id: string; revision: number; at: number; kind: 'prompt' | 'reply'; text: string; partial: boolean };
type Message = { mobile?: boolean; id: string; text: string; at: number; revision: number; state: 'waiting' | 'accepted' | 'running' | 'complete' | 'failed' | 'cancelled' | 'expired' | 'uncertain' | 'blocked'; error?: string; admission?: string; input?: number | null; output?: number | null; reported?: string; usd?: number | null; costStatus?: string; started?: number; ended?: number };
type Observation = { id: string; at: number; revision: number; provider: string; model: string; duration: number | null; failed: boolean; input: number | null; output: number | null };
type Chat = { shareRevision?: number; access?: string; requested?: number; alias?: string; handoff?: boolean; finished?: boolean; first: number; observations: Observation[]; reportTeam: string; removed: string[]; chat: string; session: string; agent: string; workItem?: string; team: string; model: string; sequence: number; digest: string; revision: number; synced: number; truncated: boolean; entries: Entry[]; messages: Message[]; analytics: boolean };
type Link = { personal?: PersonalHost; controls?: Record<string, Control>; generation: string; owner: string; tenant: string; project: string; device: string; workspace: string; erased: string[]; chats: Chat[] };
type Options = {
  clock: () => number;
  guard: DatabaseSync;
  readOnly?: boolean;
  portable?: boolean;
  pilot?: { project: string; tenant: string };
  valid?: (link: Link) => boolean;
  projectTeam?: (project: string) => string | undefined;
  evidence?: (user: User, project: string, alias: string, workItem?: string) => { estimate?: number; handoff: boolean } | undefined;
  tenant: (user: User, project: string) => string | undefined;
  teams: (user: User) => Promise<string[]>;
  offers: Record<string, string[]>;
  work: (user: User, project: string, id: string) => Promise<boolean | 'done'>;
  analytics: boolean;
  consent?: (owner: string) => boolean;
  service?: ChatService;
  record?: (user: User, team: string, id: string) => Promise<PloegChatRecord>;
  secrets?: readonly string[];
};
const day = 86400000;
function fail(status = 400, code = 'desktop_invalid'): never {
  throw Object.assign(new Error('Desktop chat request refused.'), { status, code });
}
const missing = (): never => fail(404, 'desktop_missing');
const conflict = (): never => fail(409, 'desktop_conflict');
function token(value: unknown): string {
  return typeof value === 'string' && /^[a-zA-Z0-9_:@./-]{1,160}$/.test(value) ? value : fail();
}
function text(value: unknown, secrets: readonly string[]) {
  if (typeof value !== 'string' || value.length > 12000) return fail();
  return cleanText(value, 12000, secrets)
    .replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/g, '[redacted]')
    .replace(/\b(password|secret|api[_-]?key|token)\s*[:=]\s*\S+/gi, '$1=[redacted]')
    .replace(/\b(Bearer|Basic)\s+\S+|\b(?:gh[pousr]_|github_pat_|vle_)[\w-]+/gi, '[redacted]') || fail();
}
function fingerprint(data: unknown): string { return createHash('sha256').update(JSON.stringify(data)).digest('hex'); }
function waiting(chat: Chat) { return chat.messages.find(m => ['waiting', 'accepted', 'running', 'uncertain', 'blocked'].includes(m.state)); }
function visible(chat: Chat) {
  const { digest, session, analytics, removed, reportTeam, requested, alias, ...view } = chat;
  return { ...view, messages: chat.messages.map(({ admission, mobile, ...message }) => message) };
}
function expire(link: Link, now: number) {
  for (const control of Object.values(link.controls ?? {})) {
    if (control.command && !control.command.claimed && now >= control.command.expires) delete control.command;
    if (control.expires && now >= control.expires) delete control.packet;
  }
  for (const chat of link.chats) {
    const keep = now - 30 * day;
    if (chat.entries.some(e => e.at <= keep)) chat.truncated = true;
    chat.observations = chat.observations.filter(o => o.at > keep);
    chat.entries = chat.entries.filter(e => e.at > keep);
    for (const m of chat.messages) {
      if (now >= m.at + day && m.state === 'accepted') m.state = 'uncertain';
      if ((m.state === 'waiting' || m.state === 'blocked') && now >= m.at + (m.mobile ? 60_000 : day)) { m.state = 'expired'; m.text = ''; }
      if (now >= m.at + day && m.state === 'uncertain') m.text = '';
    }
    chat.messages = chat.messages.filter(m => m.at > keep);
  }
}

export class DesktopChats {
  private db: DatabaseSync;
  private key: Buffer;
  private options: Options;
  private running = new Map<string, AbortController>();

  constructor(db: DatabaseSync, key: Buffer, previous: Buffer | undefined, options: Options) {
    this.db = db;
    this.key = key;
    this.options = options;
    db.exec('PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS desktop_links (generation TEXT PRIMARY KEY, binding TEXT UNIQUE, principal TEXT, payload TEXT); CREATE INDEX IF NOT EXISTS desktop_owner ON desktop_links(principal)');
    options.guard.exec('PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS current_links (generation TEXT PRIMARY KEY, digest TEXT, wrapped TEXT)');
    for (const row of this.rows()) {
      let secret: string;
      try { secret = open(key, row.generation, row.wrapped); }
      catch { if (!previous) throw new Error('Desktop chat key unavailable.'); secret = open(previous, row.generation, row.wrapped); }
      const link = this.decode(row, secret);
      if (!this.authorized(link)) continue;
      for (const chat of link.chats) for (const message of chat.messages) {
        if (options.readOnly && ['blocked','waiting'].includes(message.state)) { message.state = 'cancelled'; message.text = ''; }
        if (message.state === 'accepted' || message.state === 'running') message.state = 'uncertain';
      }
      this.save(link, secret);
    }
  }

  private authorized(link: Link) {
    if (!this.options.valid || this.options.valid(link)) return true;
    this.revoke(link);
    return false;
  }
  private revoke(link: Link) {
    for (const chat of link.chats) this.running.get(chat.chat)?.abort();
    this.options.guard.prepare('DELETE FROM current_links WHERE generation=?').run(link.generation);
    this.db.prepare('DELETE FROM desktop_links WHERE generation=?').run(link.generation);
  }
  private rows(owner?: string, generation?: string) {
    const filter = generation ? ' WHERE generation=?' : owner ? ' WHERE principal=?' : '';
    const rows = this.db.prepare('SELECT generation, payload FROM desktop_links' + filter).all(...(generation ? [generation] : owner ? [fingerprint(owner)] : []));
    const lookup = this.options.guard.prepare('SELECT digest, wrapped FROM current_links WHERE generation=?');
    return rows.flatMap(row => {
      const generation = String(row.generation), payload = String(row.payload);
      const guard = lookup.get(generation);
      if (!guard || guard.digest !== fingerprint(payload)) {
        this.db.prepare('DELETE FROM desktop_links WHERE generation=?').run(generation);
        return [];
      }
      return [{ generation, payload, wrapped: String(guard.wrapped) }];
    });
  }
  private decode(row: { generation: string; payload: string }, secret: string): Link {
    const link: Link = JSON.parse(open(Buffer.from(secret, 'base64'), row.generation, row.payload));
    expire(link, this.options.clock());
    return link;
  }
  private save(link: Link, secret: string) {
    const binding = fingerprint([link.owner, link.tenant, link.project, link.device, link.workspace]);
    const payload = seal(Buffer.from(secret, 'base64'), link.generation, JSON.stringify(link));
    this.options.guard.prepare('INSERT OR REPLACE INTO current_links VALUES(?,?,?)').run(link.generation, fingerprint(payload), seal(this.key, link.generation, secret));
    this.db.prepare('INSERT INTO desktop_links VALUES(?,?,?,?) ON CONFLICT(generation) DO UPDATE SET payload=excluded.payload').run(link.generation, binding, fingerprint(link.owner), payload);
  }
  private links(owner?: string, generation?: string) {
    return this.rows(owner, generation).map(row => {
      const secret = open(this.key, row.generation, row.wrapped);
      return { link: this.decode(row, secret), secret };
    }).filter(row => this.authorized(row.link));
  }
  purge() {
    for (const row of this.rows()) {
      const secret = open(this.key, row.generation, row.wrapped);
      const original = open(Buffer.from(secret, 'base64'), row.generation, row.payload);
      const link: Link = JSON.parse(original);
      if (!this.authorized(link)) continue;
      expire(link, this.options.clock());
      if (JSON.stringify(link) !== original) this.save(link, secret);
    }
  }
  close() { for (const control of this.running.values()) control.abort(); this.db.close(); this.options.guard.close(); }

  private included(project: string, tenant: string) {
    const pilot = this.options.pilot;
    return !pilot || (project === pilot.project && tenant === pilot.tenant);
  }

  private directory(user: User) {
    return this.links(user.id).flatMap(({ link }) =>
      link.personal && this.included(link.project, link.tenant) && link.owner === user.id && this.options.tenant(user, link.project) === link.tenant
        ? [{ project: link.project, kind: link.personal.kind, seen: link.personal.seen }] : []);
  }

  private portable(user: User, device: string, project: string, data: Fields) {
    if (!this.options.portable) return missing();
    if (data.protocol !== 1) fail(409, 'desktop_version');
    if (data.action === 'directory') return { protocol: 1, hosts: this.directory(user) };
    if (!device || !project) return missing();
    const tenant = this.options.tenant(user, project);
    if (!tenant || !this.included(project, tenant)) return missing();
    const rows = this.links(user.id).filter(({ link }) => link.owner === user.id && link.project === project && link.tenant === tenant);
    if (data.action === 'sessions') {
      const hosts = new Map(rows.map(({ link }) => [link.generation, link.personal?.kind]));
      return { protocol: 1, sessions: rows.flatMap(({ link }) => link.chats.flatMap((item): Fields[] => {
        const { chat, team, agent, synced, access } = item;
        const control = link.controls?.[chat];
        if (access && !control && link.personal && !team) {
          const pending = waiting(item);
          const delivery = !pending ? 'idle' : pending.state === 'waiting' ? 'waiting' : pending.state === 'blocked' || pending.state === 'uncertain' ? 'blocked' : 'claimed';
          return [{ chat, holder: link.generation, epoch: item.revision + 1, phase: 'active', agent, synced,
            kind: link.personal.kind, delivery, access }];
        }
        const kind = control && hosts.get(control.holder);
        if (team || !link.personal || !control || !kind) return [];
        const { holder, epoch, phase } = control;
        const delivery = !control.command ? 'idle' : control.command.claimed ? 'claimed' : 'waiting';
        return [{ chat, holder, epoch, phase, agent, synced, kind, delivery }];
      })) };
    }
    const actor = rows.find(({ link }) => link.generation === data.generation && link.device === device && link.workspace === data.workspace);
    const steering = data.action === 'steer';
    if (!actor && !steering && data.action !== 'history') return missing();
    const now = this.options.clock();
    if (actor && data.action === 'register') {
      const kind = data.kind;
      if ((kind !== 'local' && kind !== 'kubernetes') || data.confirmed !== true) fail();
      if (actor.link.personal && actor.link.personal.kind !== kind) conflict();
      actor.link.personal = { kind, seen: now };
      this.save(actor.link, actor.secret);
      return { protocol: 1, generation: actor.link.generation };
    }
    if (!steering && data.action !== 'history' && !actor?.link.personal) return missing();
    const hosts = rows.map(row => row.link).filter(link => link.personal);
    if (data.action === 'hosts') return { protocol: 1, hosts: hosts.map(link => ({ generation: link.generation, ...link.personal })) };
    if (data.action === 'incoming' && actor) {
      const target = actor.link.generation;
      const transfers = hosts.flatMap(link => link.chats.flatMap(item => {
        const control = link.controls?.[item.chat];
        if (item.team || item.access || control?.phase !== 'restoring' || control.target !== target ||
            !control.packet || !control.expires || control.expires <= now ||
            !hosts.some(host => host.generation === control.holder)) return [];
        const session = { source: control.holder, target, chat: item.chat, epoch: control.epoch, project };
        return [{ session, expires: control.expires }];
      }));
      return { protocol: 1, transfers };
    }
    const origin = rows.find(({ link }) => link.chats.some(chat => chat.chat === data.chat && !chat.team));
    if (!origin || !origin.link.personal) return missing();
    const chat = origin.link.chats.find(item => item.chat === data.chat)!;
    const current = origin.link.controls?.[chat.chat];
    if (!current && (steering || data.action === 'history')) {
      if (!chat.access || data.access !== chat.access || data.holder !== origin.link.generation) return missing();
      if (data.action === 'history') {
        return { entries: chat.entries.slice(-50), truncated: chat.truncated || chat.entries.length > 50,
          messages: chat.messages.slice(-20).map(({ id, text, state }) => ({ id, text, state })) };
      }
      const id = token(data.operation);
      const content = text(data.text, this.options.secrets ?? []);
      const message = chat.messages.find(m => m.id === id);
      if (message) {
        if (!message.mobile || message.text !== content || message.revision + 1 !== data.epoch) conflict();
      } else {
        if (data.epoch !== chat.revision + 1 || waiting(chat) || chat.messages.length >= 1000) conflict();
        chat.messages.push({ id, text: content, revision: chat.revision, state: 'waiting', at: now, mobile: true });
        this.save(origin.link, origin.secret);
      }
      return { holder: origin.link.generation, epoch: chat.revision + 1, appliedEpoch: data.epoch, pending: !message || message.state === 'waiting' ? id : undefined };
    }
    if (data.action === 'history' || (steering && data.access !== undefined)) return missing();
    if (!current && origin !== actor) return missing();
    if (!current && (data.action === 'share' || data.action === 'unshare')) {
      if (data.action === 'share') {
        if (data.confirmed !== true || data.shareRevision !== (chat.shareRevision ?? 0)) conflict();
        chat.access ??= randomUUID();
      } else {
        if (!chat.access || data.access !== chat.access) conflict();
        delete chat.access;
        chat.shareRevision = (chat.shareRevision ?? 0) + 1;
        for (const message of chat.messages) {
          if (message.mobile && (message.state === 'waiting' || message.state === 'blocked')) {
            message.state = 'cancelled';
            message.text = '';
          }
        }
      }
      this.save(origin.link, origin.secret);
      return { shared: Boolean(chat.access) };
    }
    if (chat.access) conflict();
    if (current && !hosts.some(host => host.generation === current.holder)) return missing();
    if (data.action === 'download') {
      if (!current?.packet || current.phase !== 'restoring' || current.target !== actor?.link.generation ||
          !current.expires || current.expires <= now || current.epoch !== data.epoch) return missing();
      return { packet: current.packet };
    }
    if (data.packet !== undefined && !current?.packet &&
        Object.values(origin.link.controls ?? {}).filter(c => c.packet).length >= 4) conflict();
    if (data.action === 'inspect') return current ? inspect(current) : missing();
    if (!current && chat.messages.some(m => ['waiting','blocked','accepted','running','uncertain'].includes(m.state))) conflict();
    const sender = steering ? { generation: 'editor-' + fingerprint(device) } : actor?.link;
    if (!sender) return missing();
    const fields = steering ? { ...data, text: text(data.text, this.options.secrets ?? []) } : data;
    const { control, result } = transition(current, sender, hosts, fields, now);
    if (!result.replayed) {
      origin.link.controls ??= {};
      origin.link.controls[chat.chat] = control;
      this.save(origin.link, origin.secret);
    }
    return result;
  }

  async request(user: User, device: string, data: Fields): Promise<Record<string, any>> {
    if (data.version !== 1) fail(409, 'desktop_version');
    const { op } = data;
    const project = data.id ? token(data.id) : '';
    if (this.options.readOnly && !['list','usage','status','read','pending','cancel','erase','unlink','receipt'].includes(String(op))) fail(409, 'desktop_read_only');
    if (op === 'portable') {
      this.options.guard.exec('BEGIN IMMEDIATE');
      try {
        const response = this.portable(user, device, project, data);
        this.options.guard.exec('COMMIT');
        return response;
      } catch (error) {
        this.options.guard.exec('ROLLBACK');
        throw error;
      }
    }
    if (device && (op === 'list' || op === 'usage')) missing();
    const teamIds = ['status','managed','accept','usage','sync','pending','read'].includes(String(op)) ? await this.options.teams(user).catch(() => []) : [];
    const offers = teamIds.flatMap(team => Object.hasOwn(this.options.offers, team) ? this.options.offers[team]!.map(model => ({ team, model })) : []);
    const work = data.workItem && op === 'sync' ? await this.options.work(user, project, token(data.workItem)) : undefined;
    if (data.workItem && !work) missing();
    const team = this.options.projectTeam?.(project);
    const reporting = team ? teamIds.includes(team) ? team : '' : teamIds.length === 1 ? teamIds[0]! : '';
    const tenant = project ? this.options.tenant(user, project) : undefined;
    const all = this.links(op === 'usage' ? undefined : user.id, device && data.generation ? token(data.generation) : undefined);
    const mine = all.filter(({ link }) => link.owner === user.id && this.options.tenant(user, link.project) === link.tenant);
    if (op === 'list') return { version: 1, ...(this.options.portable ? { hosts: this.directory(user) } : {}), chats: mine.flatMap(({ link }) => link.chats.map(c => ({ chat: c.chat, agent: c.agent, model: c.model, synced: c.synced, project: link.project, generation: link.generation }))) };
    if (op === 'usage') return this.usage(user, all.map(row => row.link), teamIds);
    const browser = device === '';
    const byChat = ['read','send','cancel','erase','open'].includes(String(op));
    const found = mine.find(({ link }) => byChat ? link.chats.some(c => c.chat === data.chat) :
      link.device === device && link.project === project && link.tenant === tenant && link.workspace === data.workspace);
    if (op === 'status' || op === 'link') {
      if (!tenant || browser) return missing();
      const workspace = token(data.workspace);
      if (op === 'link' && data.confirmed !== true) fail();
      if (!found && op === 'link') {
        const generation = randomUUID();
        this.save({ generation, owner: user.id, tenant, device, project, workspace, erased: [], chats: [] }, randomBytes(32).toString('base64'));
        return { version: 1, generation, offers, chats: [] };
      }
      if (found && found.link.generation === data.generation && data.analytics === false && found.link.chats.some(c => c.analytics)) {
        for (const chat of found.link.chats) chat.analytics = false;
        this.save(found.link, found.secret);
      }
      const personal = this.options.portable && !this.options.readOnly && found && this.included(project, found.link.tenant) ? {
        protocol: 1,
        registered: !!found.link.personal,
        mobileSharing: 1,
        hosts: this.directory(user).filter(host => host.project === project),
      } : undefined;
      return { version: 1, ...(personal ? { personal } : {}), generation: found?.link.generation, offers, chats: found?.link.chats.map(c => ({ session: c.session, chat: c.chat, agent: c.agent, model: c.model, team: c.team, sequence: c.sequence, revision: c.revision, requested: (c.requested ?? 0) > this.options.clock(), pending: waiting(c)?.state })) ?? [] };
    }
    if (!found || (device && device !== found.link.device)) return missing();
    const { link, secret } = found;
    if (device && (link.workspace !== data.workspace || link.project !== project || data.generation !== link.generation)) missing();
    if (!byChat && (browser || link.generation !== data.generation)) missing();
    if (op === 'unlink') {
      this.revoke(link);
      return { removed: true };
    }
    const now = this.options.clock();
    let chat = link.chats.find(c => byChat ? c.chat === data.chat : c.session === data.session);
    if (chat && link.controls?.[chat.chat] && !['read','pending','erase'].includes(String(op))) conflict();
    if (op === 'sync' || op === 'managed') {
      if (!chat) {
        if (link.erased.includes(fingerprint(token(data.session)))) missing();
        if (link.chats.length >= 1000) fail(409, 'desktop_full');
        const team = op === 'managed' ? token(data.team) : '';
        const model = op === 'managed' ? token(data.model) : '';
        if (op === 'managed' && !offers.some(o => o.team === team && o.model === model)) fail(403, 'desktop_model');
        chat = { first: now, reportTeam: team || reporting, observations: [], removed: [], chat: randomUUID(), session: token(data.session), agent: model ? 'LiteLLM' : token(data.agent), team, model, sequence: 0, digest: '', revision: 0, synced: now, entries: [], messages: [], analytics: false, truncated: false };
        link.chats.push(chat);
      }
      if (op === 'sync') {
        if (chat.team) conflict();
        this.sync(chat, data, now);
        chat.agent = token(data.agent);
        if (reporting) chat.reportTeam = reporting;
        if (data.alias) {
          const alias = token(data.alias);
          const evidence = this.options.evidence?.(user, project, alias, work ? token(data.workItem) : undefined);
          if (evidence) {
            chat.alias = alias;
            chat.handoff ||= evidence.handoff;
          }
        }
        chat.finished ||= work === 'done';
      } else if (chat.team !== data.team || chat.model !== data.model) conflict();
      chat.analytics = this.options.analytics && data.analytics === true;
      if (data.workItem) chat.workItem = token(data.workItem);
      else if (data.workItem === null) delete chat.workItem;
      this.save(link, secret);
      return visible(chat);
    }
    if (!chat) return missing();
    const c = chat;
    if (op === 'open' || op === 'opened') {
      if (c.team) conflict();
      const opened = op === 'opened' && (c.requested ?? 0) > now;
      c.requested = op === 'open' ? now + 60000 : 0;
      this.save(link, secret);
      return { opened };
    }
    if (op === 'pending' || op === 'read') {
      if (link.controls?.[c.chat]) return { ...visible(c), portable: true };
      if (c.alias && !c.team) {
        const estimate = this.options.evidence?.(user, link.project, c.alias, c.workItem)?.estimate;
        return { ...visible(c), estimate };
      }
      if (!c.team || !teamIds.includes(c.team) || !c.messages.some(m => m.admission && m.costStatus !== 'settled')) return visible(c);
      await this.settle(user, c);
      const refreshed = this.links(user.id, link.generation)[0];
      if (!refreshed || this.options.tenant(user, link.project) !== link.tenant) return missing();
      const current = refreshed.link.chats.find(item => item.chat === c.chat) ?? missing();
      for (const m of c.messages) {
        const last = current.messages.find(v => v.id === m.id);
        if (last && m.costStatus) { last.costStatus = m.costStatus; last.usd = m.usd; }
      }
      this.save(refreshed.link, refreshed.secret);
      return visible(current);
    }
    if (op === 'erase') {
      this.running.get(c.chat)?.abort();
      link.chats = link.chats.filter(item => item !== c);
      delete link.controls?.[c.chat];
      link.erased.push(fingerprint(c.session));
      this.save(link, secret);
      return { removed: true };
    }
    const id = token(data.message);
    const message = c.messages.find(m => m.id === id);
    if (op === 'send') {
      const content = text(data.text, this.options.secrets ?? []);
      if (message) {
        if (message.text !== content) conflict();
        return visible(c);
      }
      if (data.revision !== c.revision || c.messages.length >= 1000 || c.messages.filter(m => m.state === 'waiting').length >= 50) conflict();
      c.messages.push({ id, text: content, revision: c.revision, state: 'waiting', at: now });
    } else {
      if (!message) return missing();
      if (op === 'cancel') {
        if (['accepted','running'].includes(message.state) && this.running.has(c.chat)) this.running.get(c.chat)?.abort();
        else if (message.state !== 'waiting' && message.state !== 'blocked') conflict();
        else { message.state = 'cancelled'; message.text = ''; }
      } else if (op === 'accept') {
        if (message !== waiting(c) || message.state !== 'waiting') conflict();
        if (message.revision !== c.revision || data.revision !== c.revision || data.ready !== true) {
          message.state = 'blocked';
        } else if (c.team && (!this.options.service || !offers.some(o => o.team === c.team && o.model === c.model))) {
          message.state = 'failed'; message.error = 'model_unavailable';
        } else {
          message.started = now;
          message.state = 'accepted';
          if (c.team) {
            message.admission = randomUUID();
            this.save(link, secret);
            void this.run(user, link, c, message).catch(() => undefined);
            return { state: 'accepted' };
          }
        }
      } else if (op === 'receipt') {
        if (data.state === message.state && !c.team && ['complete','failed','running','uncertain'].includes(message.state)) return visible(c);
        if (c.team || message !== waiting(c) || !['accepted','running','uncertain'].includes(message.state)) conflict();
        if (data.state !== 'complete' && data.state !== 'failed' && data.state !== 'running' && data.state !== 'uncertain') fail();
        message.state = data.state;
        if (message.state === 'complete' || message.state === 'failed') {
          message.ended = now;
          if (message.state === 'complete') this.advance(c);
        }
      } else fail();
    }
    this.save(link, secret);
    return visible(c);
  }

  private sync(chat: Chat, data: Fields, now: number) {
    if (!Array.isArray(data.entries) || data.entries.length > 200) fail();
    const digest = fingerprint([data.entries, data.truncated, data.snapshot, data.turns, data.agent]);
    if (data.turns !== undefined && (!Array.isArray(data.turns) || data.turns.length > 200)) fail();
    if (data.sequence === chat.sequence && digest === chat.digest) return;
    if (data.sequence !== chat.sequence + 1) conflict();
    const entries = new Map(chat.entries.map(entry => [entry.id, entry]));
    const ids = new Set<string>();
    let changed = false;
    for (const raw of data.entries) {
      if (!raw || typeof raw !== 'object') fail();
      const id = token(raw.id);
      if (ids.has(id)) conflict();
      ids.add(id);
      if (chat.removed.includes(id)) continue;
      if (raw.kind !== 'prompt' && raw.kind !== 'reply') fail();
      if (!Number.isSafeInteger(raw.revision) || raw.revision < 1 || !Number.isSafeInteger(raw.at) || raw.at > now + 60000) fail();
      if (raw.at <= now - 30 * day) { chat.truncated = true; continue; }
      const previous = entries.get(id);
      if (previous && (previous.revision > raw.revision || previous.at !== raw.at || previous.kind !== raw.kind)) conflict();
      const content = text(raw.text, this.options.secrets ?? []);
      const partial = raw.partial === true;
      if (previous && previous.revision === raw.revision && (previous.text !== content || previous.partial !== partial)) conflict();
      if (!previous || previous.text !== content || previous.partial !== partial) changed = true;
      entries.set(id, { id, kind: raw.kind, text: content, revision: raw.revision, at: raw.at, partial });
    }
    if (data.snapshot === true && !data.truncated) {
      for (const id of entries.keys()) if (!ids.has(id)) {
        chat.removed.push(id);
        entries.delete(id);
        changed = true;
      }
    }
    const turns = new Map(chat.observations.map(o => [o.id,o]));
    const count = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : null;
    for (const raw of (data.turns ?? []) as Fields[]) {
      const id = token(raw?.id);
      const revision = count(raw.revision), at = count(raw.at);
      if (!revision || !at || at > now + 60000) fail();
      if (at <= now - 30 * day || (turns.get(id)?.revision ?? 0) >= revision) continue;
      turns.set(id, { id, revision, at, provider: token(raw.provider), model: raw.model ? token(raw.model) : '', duration: count(raw.duration), failed: raw.failed === true, input: count(raw.input), output: count(raw.output) });
    }
    chat.observations = [...turns.values()].sort((a,b) => a.at - b.at).slice(-200);
    chat.entries = [...entries.values()].sort((a,b) => a.at - b.at).slice(-200);
    chat.truncated ||= entries.size > 200 || data.truncated === true;
    if (changed) chat.revision++;
    chat.synced = now;
    chat.sequence++;
    chat.digest = digest;
  }

  private advance(chat: Chat) {
    for (const next of chat.messages) if (next.state === 'waiting') next.revision = chat.revision;
  }

  private async run(user: User, link: Link, chat: Chat, message: Message) {
    const service = this.options.service;
    if (!service || !message.admission) fail(409, 'desktop_conflict');
    const controller = new AbortController();
    this.running.set(chat.chat, controller);
    const current = () => this.links(user.id, link.generation)[0];
    const active = () => this.options.tenant(user, link.project) === link.tenant && !!current() && !controller.signal.aborted;
    const update = (operation: (c: Chat, m: Message) => void) => {
      const row = current();
      const c = row?.link.chats.find(value => value.chat === chat.chat);
      const m = c?.messages.find(value => value.id === message.id);
      if (row && c && m) { operation(c,m); this.save(row.link, row.secret); }
    };
    const history: ChatHistoryEntry[] = chat.entries.slice(-20).map(e => ({ role: e.kind === 'prompt' ? 'user' : 'assistant', content: e.text }));
    let reply = '';
    try {
      const result = await service.respond(user, chat.team, message.text, history, {
        say: content => { reply += content; },
        admitted: () => update((_,m) => { m.state = 'running'; }),
        tool: () => fail(),
      }, controller.signal, {
        id: message.admission, model: chat.model, allowed: this.options.offers[chat.team] ?? [], active,
        usage: (reported,input,output) => update((_,m) => { Object.assign(m, { reported, input, output }); }),
      });
      update((c,m) => {
        m.ended = this.options.clock();
        m.state = result.state === 'error' ? 'failed' : result.state;
        if (result.state === 'error') m.error = result.error.errorType;
        if (result.state === 'complete') {
          c.entries.push({ id: randomUUID(), at: m.at, kind: 'prompt', text: m.text, revision: 1, partial: false },
            { id: randomUUID(), at: m.ended, kind: 'reply', text: reply, revision: 1, partial: false });
          c.truncated ||= c.entries.length > 200;
          c.entries = c.entries.slice(-200);
          c.revision++;
          c.synced = m.ended;
          this.advance(c);
        }
      });
    } catch { update((_,m) => { m.state = 'uncertain'; }); }
    finally { this.running.delete(chat.chat); }
  }

  private async settle(user: User, c: Chat) {
    if (!this.options.record || this.running.has(c.chat)) return;
    for (const m of c.messages.filter(m => m.admission && m.costStatus !== 'settled').slice(-8)) {
      const record = await this.options.record(user, c.team, m.admission!).catch(() => undefined);
      if (record?.chatId !== m.admission || !record) continue;
      if (record.state === 'open' && !this.running.has(c.chat)) await this.options.service?.abandon(user, c.team, record.chatId);
      m.usd = record.usd;
      m.costStatus = record.costStatus;
    }
  }

  private usage(user: User, links: Link[], teams: string[]) {
    const groups = new Map<string,{ owners: Set<string>; choices: Map<string, Set<string>>; team: string; week: string; sessions: number; turns: number; errors: number; tokens: number; measured: number; settled: number; usd: number; tickets: number; switches: number; handoffs: number; finished: number; elapsed: number; timed: number }>();
    if (this.options.analytics) for (const link of links) {
      if (this.options.tenant(user, link.project) !== link.tenant || this.options.consent?.(link.owner) === false) continue;
      for (const c of link.chats) {
        if (!c.analytics || !teams.includes(c.reportTeam) || c.first <= this.options.clock() - 30 * day) continue;
        const start = new Date(c.first);
        start.setUTCDate(start.getUTCDate() - (start.getUTCDay() + 6) % 7);
        const week = start.toISOString().slice(0,10);
        const key = JSON.stringify([link.tenant,c.reportTeam,week]);
        const group = groups.get(key) ?? { owners: new Set<string>(), choices: new Map<string, Set<string>>(), team: c.reportTeam, week, sessions: 0, turns: 0, errors: 0, tokens: 0, measured: 0, settled: 0, usd: 0, tickets: 0, switches: 0, handoffs: 0, finished: 0, elapsed: 0, timed: 0 };
        group.owners.add(link.owner);
        group.sessions++;
        if (c.workItem) group.tickets++;
        if (c.handoff) group.handoffs++;
        if (c.finished) group.finished++;
        let previous = '';
        const measure = (choice: string, failed: boolean, duration?: number | null, input?: number | null, output?: number | null) => {
          group.turns++;
          if (failed) group.errors++;
          if (duration != null && duration >= 0) { group.elapsed += duration; group.timed++; }
          if (input != null && output != null) { group.tokens += input + output; group.measured++; }
          if (previous && previous !== choice) group.switches++;
          previous = choice;
          const people = group.choices.get(choice) ?? new Set<string>();
          people.add(link.owner);
          group.choices.set(choice, people);
        };
        for (const turn of c.observations) {
          const provider = ['claude','claude-code','codex','opencode','gemini','copilot','pi'].includes(turn.provider) ? turn.provider : 'other';
          measure(provider, turn.failed, turn.duration, turn.input, turn.output);
        }
        for (const m of c.messages) {
          if (c.team && m.started) measure(this.options.offers[c.team]?.includes(c.model) ? c.model : 'other', m.state === 'failed', m.ended ? m.ended - m.started : null, m.input, m.output);
          if (m.costStatus === 'settled' && m.usd != null) { group.usd += m.usd; group.settled++; }
        }
        groups.set(key, group);
      }
    }
    return { groups: [...groups.values()].flatMap(({ owners, choices, ...stats }) => {
      if (owners.size < 5) return [];
      const safe = [...choices.values()].every(group => group.size >= 5 && (group.size === owners.size || owners.size - group.size >= 5));
      return [{ ...stats, choices: safe ? [...choices].map(([model, people]) => ({ model, contributors: people.size })) : [] }];
    }) };
  }
}

export function desktopStorage(options: Omit<Options, 'guard'>) {
  const path = process.env.UNFOLD_DESKTOP_CHAT_DB;
  const key = parsedStoreKey('UNFOLD_DESKTOP_CHAT_KEY', process.env.UNFOLD_DESKTOP_CHAT_KEY);
  const ledger = process.env.UNFOLD_DESKTOP_CHAT_LEDGER;
  if (!path || !key || !ledger) return undefined;
  if (!isAbsolute(ledger) || resolve(ledger) === resolve(path)) throw new Error('UNFOLD_DESKTOP_CHAT_LEDGER requires a separate absolute path');
  if (!isAbsolute(path)) throw new Error('UNFOLD_DESKTOP_CHAT_DB requires an absolute path');
  if (existsSync(path) && !existsSync(ledger)) throw new Error('Desktop chat ledger unavailable.');
  const raw = process.env.UNFOLD_PERSONAL_HOST_PILOT;
  const scope = raw === undefined ? undefined : JSON.parse(raw);
  const pilot = raw === undefined ? undefined : { project: token(scope?.project), tenant: token(scope?.tenant) };
  const db = new DatabaseSync(path);
  const chats = new DesktopChats(db, key, parsedStoreKey('UNFOLD_DESKTOP_CHAT_KEY_PREVIOUS', process.env.UNFOLD_DESKTOP_CHAT_KEY_PREVIOUS), { ...options, guard: new DatabaseSync(ledger), pilot, portable: process.env.UNFOLD_PERSONAL_HOSTS === '1' || !!pilot, readOnly: process.env.UNFOLD_DESKTOP_CHAT_READ_ONLY === '1' });
  const timer = setInterval(() => chats.purge(), 60000);
  timer.unref();
  return { chats, close: () => { clearInterval(timer); chats.close(); } };
}
