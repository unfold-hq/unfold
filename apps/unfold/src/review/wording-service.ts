import type { User } from '../types.ts';
import type { PloegDetail } from '../ploeg.ts';
import { commentPullRequest } from '../agent-trace-comments.ts';
import type { FactsPullRequest, WorkItemFacts } from '../cards/facts.ts';
import type { CardRepositorySettings } from '../cards/settings.ts';
import { findDeliveryPublisher } from '../delivery-publisher.ts';
import { LinkError, type Links } from '../links.ts';
import { wordsSince, type PersonNote } from '../person-notes.ts';
import type { ChangedDiff } from '../link-providers/index.ts';
import { pathRules } from './service.ts';
import { wordingOf, type WordChange } from './wording.ts';

/** A change of words or an amount, with the address of its file in the pull request's changes. */
export type LinkedWordChange = WordChange & { url: string | null };
/**
 * The words and amounts an open pull request changes, as the reader's own account at the forge sees them. `state` says
 * why there are none: `none` without an open pull request or a forge a person can link, `unlinked` until they link
 * their account, `relink` when that link no longer works, `unseen` when it may not see the pull request, and `unread`
 * while the forge does not answer.
 */
export type WorkWording = {
  workItemId: string; state: 'read' | 'none' | 'unlinked' | 'relink' | 'unseen' | 'unread'; provider: string; oauth: boolean; url: string;
  changes: LinkedWordChange[]; hidden: number; files: number; unread: number; otherLines: number; complete: boolean; demo: boolean;
};
export type WordingSource = { detail(user: User, id: string): Promise<PloegDetail>; workItemFacts(id: string): Promise<WorkItemFacts>; personNotes?(detail: PloegDetail): Promise<PersonNote[]> };
type Reads = Pick<Links, 'changesLink' | 'changes'>;
export type WordingOptions = { demo: boolean; repositories?: Record<string, CardRepositorySettings> };

/** The most changes one answer carries. */
export const mostChanges = 200;
const sampleTask = 'Say “Pay with card or iDEAL” on the button, and deliver for free from € 40.';
const sampleFiles: readonly ChangedDiff[] = Object.freeze([
  { path: 'src/checkout/texts.ts', diff: "@@ -4,2 +4,3 @@\n-  pay: 'Pay now',\n+  pay: 'Pay with card or iDEAL',\n+  delivery: 'Free delivery from €…',\n" },
  { path: 'src/checkout/delivery.ts', diff: '@@ -1,1 +1,1 @@\n-export const freeDeliveryFromCents = 5000;\n+export const freeDeliveryFromCents = 4000;\n' },
]);

/**
 * Reads which words, amounts and days a Work Item's open pull request changes, for a reviewer who does not read code
 * (Unfold ADR 0084). It asks the forge with the reader's own linked account, so nobody sees code here that the forge
 * would not show them, and it stores nothing.
 */
export class WordingService {
  private readonly source: WordingSource;
  private readonly links: Reads | undefined;
  private readonly options: WordingOptions;
  constructor(source: WordingSource, links: Reads | undefined, options: WordingOptions) { this.source = source; this.links = links; this.options = options; }

  async read(user: User, workItemId: string): Promise<WorkWording> {
    const detail = await this.source.detail(user, workItemId);
    const answer = (state: WorkWording['state'], rest: Partial<WorkWording> = {}): WorkWording => ({ workItemId, state, provider: '', oauth: false, url: '', changes: [], hidden: 0, files: 0, unread: 0, otherLines: 0, complete: true, demo: false, ...rest });
    if (this.options.demo || detail.demo === true) return answer('read', { ...this.worded([...sampleFiles], sampleTask, null), demo: true });
    if (user.role === 'viewer') return answer('none');
    const pullRequest = commentPullRequest((await this.source.workItemFacts(workItemId)).pullRequests);
    const link = pullRequest && this.links?.changesLink(user.id, pullRequest.url);
    if (!pullRequest || !link) return answer('none');
    const about = { provider: link.provider, oauth: link.oauth, url: pullRequest.url };
    if (!link.linked) return answer('unlinked', about);
    try {
      const change = await this.links!.changes(user.id, pullRequest.url, `${pullRequest.owner}/${pullRequest.repo}`, pullRequest.number);
      if (!change) return answer('unseen', about);
      const task = [detail.item.title, detail.item.description ?? '', ...wordsSince(await this.source.personNotes?.(detail) ?? [], detail.questions)].join('\n');
      return answer('read', { ...about, ...this.worded(change.files, task, pullRequest), complete: change.complete });
    } catch (error) {
      if (!(error instanceof LinkError)) throw error;
      return answer(error.code === 'link_unreachable' ? 'unread' : 'relink', about);
    }
  }

  private worded(files: ChangedDiff[], task: string, pullRequest: FactsPullRequest | null): Pick<WorkWording, 'changes' | 'hidden' | 'files' | 'unread' | 'otherLines'> {
    const rules = pathRules(pullRequest ? this.options.repositories?.[`${pullRequest.owner}/${pullRequest.repo}`.toLowerCase()] : undefined);
    const { changes, files: read, unread, otherLines } = wordingOf(files, task, rules);
    const address = (path: string) => pullRequest && (findDeliveryPublisher(pullRequest.forge)?.changedFileUrl(pullRequest.url, path) ?? null);
    return { changes: changes.slice(0, mostChanges).map(change => ({ ...change, url: address(change.path) })), hidden: Math.max(0, changes.length - mostChanges), files: read, unread: unread.length, otherLines };
  }
}
