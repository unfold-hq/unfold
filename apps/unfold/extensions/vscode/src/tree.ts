import * as vscode from 'vscode';
import { plainText, providerNames, relativeTime, taskDescription, safeHttpsUrl } from './status.js';
import type { TaskSource, TaskSnapshot, TaskPage } from './types.js';
import type { Core } from './core.js';
import type { PloegNowItem } from './ploeg-types.js';
import { icon } from './now-tree.js';

export type TaskEntry = { kind: 'source'; source: TaskSource } | { kind: 'task'; source: TaskSource; task: TaskSnapshot } | { kind: 'more'; source: TaskSource; page: number } | { kind: 'message'; label: string };

export class TaskTree implements vscode.TreeDataProvider<TaskEntry>, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<TaskEntry | undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  private sources: TaskSource[] = [];
  private repositories = new Map<string, string>();
  private cache = new Map<string, TaskPage>();
  private message = 'Connect to browse linked tasks';
  private readonly load: (sourceId: string, page: number) => Promise<TaskPage>;
  private readonly core: Core;
  private ploeg = new Map<string, PloegNowItem>();
  constructor(core: Core, load: (sourceId: string, page: number) => Promise<TaskPage>) { this.core = core; this.load = load; }

  /** Marks the tasks Ploeg holds (queued, running, ready for review, needs you, proposed), keyed by tracker identity. */
  ploegItems(items: PloegNowItem[]) {
    const next = new Map(items.filter(item => item.provider && item.externalId).map(item => [`${item.provider}:${item.externalId}`, item]));
    const key = (map: Map<string, PloegNowItem>) => JSON.stringify([...map].map(([id, item]) => [id, item.state, item.closeReason, item.team]));
    if (key(next) === key(this.ploeg)) return;
    this.ploeg = next;
    this.changed.fire(undefined);
  }

  update(sources: TaskSource[], message = '', repositories: { id: string; name: string }[] = []) {
    const names = new Map(repositories.map(repository => [repository.id, repository.name]));
    if (JSON.stringify(sources) === JSON.stringify(this.sources) && message === this.message && JSON.stringify([...names]) === JSON.stringify([...this.repositories])) return;
    this.sources = sources; this.message = message; this.repositories = names; this.cache.clear(); this.changed.fire(undefined);
  }

  refresh() { this.cache.clear(); this.changed.fire(undefined); }

  getTreeItem(entry: TaskEntry): vscode.TreeItem {
    if (entry.kind === 'message') {
      const item = new vscode.TreeItem(entry.label);
      item.iconPath = new vscode.ThemeIcon('info');
      return item;
    }
    if (entry.kind === 'source') {
      const item = new vscode.TreeItem(entry.source.name, vscode.TreeItemCollapsibleState.Collapsed);
      item.id = `source:${entry.source.id}`;
      const page = this.cache.get(entry.source.id);
      const repository = this.repositories.get(entry.source.repositoryId) ?? entry.source.repositoryId;
      item.description = `${page ? `${page.tasks.length}${page.nextPage ? '+' : ''} open · ` : ''}${providerNames[entry.source.provider] ?? entry.source.provider} → ${repository}`;
      item.tooltip = `${entry.source.name}\n${providerNames[entry.source.provider] ?? entry.source.provider} board → ${repository}\n${entry.source.executionOwner === 'ploeg' ? entry.source.handoff ? 'Ploeg owns execution. Open a task to hand it to a Ploeg team.' : 'Ploeg owns execution. Assign a Ploeg team in the tracker to hand work over.' : 'Operator-led sessions; import is a separate action.'}`;
      item.iconPath = new vscode.ThemeIcon(entry.source.executionOwner === 'ploeg' ? 'server-process' : 'checklist');
      item.contextValue = `source:${entry.source.executionOwner}`;
      return item;
    }
    if (entry.kind === 'more') {
      const item = new vscode.TreeItem('Browse more tasks…');
      item.iconPath = new vscode.ThemeIcon('ellipsis');
      item.command = { command: 'unfold.browseTasks', title: 'Browse more linked tasks', arguments: [entry] };
      return item;
    }
    const item = new vscode.TreeItem(entry.task.title);
    item.id = `task:${entry.source.id}:${entry.task.id}`;
    const held = this.ploeg.get(`${entry.task.provider}:${entry.task.id}`);
    const meta = held ? this.core.workItemState(held.state) : undefined;
    const reason = held ? this.core.listReason(held) : null;
    item.description = [meta ? `${meta.label}${reason ? ` · ${reason.chip}` : ''}` : '', taskDescription(entry.task)].filter(Boolean).join(' · ');
    const tooltip = new vscode.MarkdownString();
    tooltip.appendText(entry.task.title);
    tooltip.appendMarkdown(`\n\n${entry.task.identifier ?? `#${entry.task.id}`} · ${entry.task.status}${entry.task.updatedAt ? ` · updated ${relativeTime(entry.task.updatedAt)}` : ''}\n\n`);
    const facts = [entry.task.assignees?.length ? `Assigned: ${entry.task.assignees.map(person => person.username).join(', ')}` : 'Unassigned', entry.task.labels?.length ? `Labels: ${entry.task.labels.map(label => label.name).join(', ')}` : ''].filter(Boolean);
    if (held && meta) tooltip.appendText(`Ploeg: ${meta.label} for team ${held.team}${reason ? `. ${reason.sentence}` : ''}\n\n`);
    tooltip.appendText(`${facts.join(' · ')}\n\n${plainText(entry.task.description).slice(0, 400)}`);
    item.tooltip = tooltip;
    item.iconPath = meta ? icon(meta) : new vscode.ThemeIcon(entry.task.assignees?.length ? 'person' : 'circle-large-outline');
    item.contextValue = safeHttpsUrl(entry.task.url) ? 'task:linked' : 'task';
    item.command = { command: 'unfold.openTask', title: 'Open task', arguments: [entry] };
    item.accessibilityInformation = { label: `${entry.task.title}, ${entry.task.status}, ${entry.source.name}` };
    return item;
  }

  async getChildren(entry?: TaskEntry): Promise<TaskEntry[]> {
    if (!entry) return this.message ? [{ kind: 'message', label: this.message }] : this.sources.map(source => ({ kind: 'source', source }));
    if (entry.kind !== 'source') return [];
    try {
      const cached = this.cache.get(entry.source.id);
      const page = cached ?? await this.load(entry.source.id, 1);
      if (!cached) { this.cache.set(entry.source.id, page); this.changed.fire(entry); }
      return [...page.tasks.map(task => ({ kind: 'task' as const, source: entry.source, task })), ...(page.nextPage ? [{ kind: 'more' as const, source: entry.source, page: page.nextPage }] : []), ...(!page.tasks.length ? [{ kind: 'message' as const, label: 'No open tasks in this source' }] : [])];
    } catch (error) { return [{ kind: 'message', label: error instanceof Error ? error.message : 'Could not load tasks. Refresh to try again.' }]; }
  }

  dispose() { this.changed.dispose(); }
}
