import type { TaskSnapshot } from './types.js';
import type { PloegTeam } from './ploeg-types.js';

export function relativeTime(value: string, now = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - Date.parse(value)) / 1000));
  if (!Number.isFinite(seconds)) return '';
  if (seconds < 45) return 'just now';
  if (seconds < 3600) return `${Math.round(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)}h ago`;
  return `${Math.round(seconds / 86400)}d ago`;
}

export function safeHttpsUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password ? url.toString() : undefined; } catch { return undefined; }
}

export function plural(count: number, noun: string): string { return `${count} ${noun}${count === 1 ? '' : 's'}`; }
export function teamDescription(team: PloegTeam): string { return `${team.paused ? 'paused · ' : ''}${plural(team.roles.length, 'role')} · ${team.queueDepth} queued`; }
/** A Work Item title as a plain-text label: Markdown backslash escapes from a tracker or an agent are dropped, since a tree label never renders Markdown. */
export function plainTitle(value: string): string {
  return value.replace(/\\([\\`*_{}[\]()#+\-.!|<>~&$])/g, '$1');
}
/** Reduces tracker HTML to readable single-spaced text for tooltips. */
export function plainText(value: string): string {
  return value.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|tr|blockquote)>/gi, '\n').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\\([\\`*_[\]{}()#+\-.!<>~|&])/g, '$1').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{2,}/g, '\n').trim();
}

export const providerNames: Record<string, string> = { vikunja: 'Vikunja', forgejo: 'Forgejo', github: 'GitHub', gitlab: 'GitLab', clickup: 'ClickUp', demo: 'Demo' };

/** The compact row text after a task title: tracker id, who holds it, and age. */
export function taskDescription(task: TaskSnapshot): string {
  const holders = task.assignees?.map(person => person.username) ?? [];
  return [task.identifier ?? `#${task.id}`, holders.length ? `→ ${holders.slice(0, 2).join(', ')}${holders.length > 2 ? ` +${holders.length - 2}` : ''}` : '', task.updatedAt ? relativeTime(task.updatedAt) : ''].filter(Boolean).join(' · ');
}
