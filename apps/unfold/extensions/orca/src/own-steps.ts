import { readFile, rm } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { UnfoldError, type Unfold } from '../shared/extensions/acp-agent/lib/unfold.mjs';
import { ownStepOf } from '../shared/public/core/own-computer-rules.js';
import { handInPlan, WorkRefused, type WorkPlan } from '../shared/src/work-plans.ts';
import type { Change, OwnStep } from './contract.ts';
import type { OrcaHost } from './host.ts';
import type { Checkout, Run, Workspaces } from './workspaces.ts';

type Json = Record<string, any>;
type OwnChange = Omit<Change, 'prompt'>;
/** A step this computer took. `agreed` is the person's yes to handing it in once it is done, or '' without one. `told` is the last thing that kept it from being handed in. */
type Kept = { server: string; id: string; change: OwnChange; agreed: string; told: string };
/** What the plugin did by itself, for a notification. */
export type News = { title: string; body: string };
export type OwnStepsOptions = { orca: OrcaHost; run: Run; workspaces: Workspaces };

const keptKey = 'own-steps';
const reportName = 'ploeg-outcome.json';
const over = new Set(['already_handed_in', 'no_own_computer_run', 'not_taken', 'not_your_run']);
const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error);
const plainBranch = (ref: unknown) => String(ref ?? '').replace(/^refs\/heads\//, '');

/** Where a step of this Work Item is done, as far as Unfold's record of it says. */
function changeIn({ item, shifts }: Json, page: string): OwnChange {
  const { owner = '', repo = '', baseBranch = '' } = item.target ?? {};
  const url = String(item.pullRequest?.url ?? '');
  return {
    workItem: { id: String(item.id), title: String(item.title || `Work Item ${item.id}`), url: page }, repository: { url: '', slug: `${owner}/${repo}` },
    branch: String(item.latestShift?.branch || shifts?.[0]?.branch || ''), baseBranch: String(baseBranch), branchExists: false, pullRequest: url ? { number: 0, url } : null,
  };
}

/** The steps a person does on this computer: taken from Ploeg, done by their own agent in a workspace, and handed in. */
export class OwnSteps {
  #options: OwnStepsOptions;
  #kept: Promise<Map<string, Kept>>;

  constructor(options: OwnStepsOptions) {
    this.#options = options;
    this.#kept = options.orca.storage.get(keptKey).then(list => new Map((list as Kept[] | null ?? []).map(kept => [`${kept.server} ${kept.id}`, kept])));
  }

  /** The step as the panel says it, or null when none is anybody's own. */
  async view(unfold: Unfold, detail: Json, viewerId: string): Promise<OwnStep | null> {
    const step = ownStepOf(detail, viewerId);
    if (!step) return null;
    const { state, mine, person, message } = step;
    const what = `the ${step.role || 'building'} step`;
    if (!mine) return { state, mine, sentence: state === 'waiting' ? message || `${person || 'A person'} does ${what} on their own computer.` : `${person || 'A person'} has ${what}. It goes on when they hand it in.` };
    if (state === 'waiting') return { state, mine, sentence: `You chose to do ${what} yourself, with your own agent and subscription.` };
    const handsIn = Boolean((await this.#of(unfold, detail.item.id))?.agreed);
    return { state, mine, sentence: `You have ${what}. ${handsIn ? 'It is handed in for you once your agent pushed the branch and wrote its report.' : 'When the branch is pushed, hand it in: Ploeg opens the pull request and the next step starts.'}` };
  }

  /** Where the step is done: what was taken here, else what Unfold's record says. */
  async changeOf(unfold: Unfold, detail: Json): Promise<Change> {
    const kept = await this.#of(unfold, detail.item.id);
    return { ...kept?.change ?? changeIn(detail, unfold.workItemLink(detail.item.id)), prompt: '' };
  }

  /** Takes the step, or reads it again when the person has it already. Nothing is taken while Orca does not have the repository. */
  async take(unfold: Unfold, detail: Json): Promise<Change> {
    const { id } = detail.item, before = await this.changeOf(unfold, detail);
    const { state, note } = await this.#options.workspaces.standing(before);
    if (state === 'no-project') throw new WorkRefused('no_project', `${note} Nothing was taken.`);
    const { work, alreadyTaken } = await unfold.post(`/api/ploeg/work-items/${id}/take`) as { work: Json; alreadyTaken: boolean };
    const change: OwnChange = { ...before, repository: { ...before.repository, slug: `${work.repository.owner}/${work.repository.repo}` }, branch: work.branch, baseBranch: plainBranch(work.ref), branchExists: work.branchExists };
    if (!alreadyTaken) await this.#options.workspaces.checkoutOf(change).then(checkout => checkout && this.#dropReport(checkout));
    await this.#keep({ server: unfold.base, id: String(id), change, agreed: alreadyTaken ? (await this.#of(unfold, id))?.agreed ?? '' : '', told: '' });
    return { ...change, prompt: `${work.prompt.trimEnd()}\n\n## Hand it in\n\nThis is Work Item ${id} in Unfold: ${change.workItem.url}\n\nUnfold's plugin in Orca hands it in when the branch is pushed and the report file\nis written. You need no other command for that.\n` };
  }

  /** Remembers that the person agreed to handing the step in once their agent is done. */
  async agree(unfold: Unfold, id: string, agreed: string): Promise<void> {
    const kept = await this.#of(unfold, id);
    if (kept) await this.#keep({ ...kept, agreed });
  }

  /** The hand-in of the step as it stands on this computer now. */
  async handIn(unfold: Unfold, detail: Json): Promise<WorkPlan> {
    const id = String(detail.item.id), change = await this.changeOf(unfold, detail);
    const checkout = await this.#options.workspaces.checkoutOf(change);
    if (checkout) await this.#refuseUnpushed(checkout, change.branch);
    const { message, perform } = handInPlan(detail, checkout ? await this.#report(checkout) : '', Boolean(detail.demo));
    return { message, perform: async (send, confirmation, commandId) => {
      const done = await perform(send, confirmation, commandId);
      await this.#finish(unfold, id, checkout);
      return done;
    } };
  }

  /** Forgets a step that went to somebody else. */
  async forget(unfold: Unfold, id: string): Promise<void> { await this.#finish(unfold, id, null); }

  /** Hands in every step the person agreed to hand in and whose agent wrote its report. Answers what the person should hear. */
  async handInFinished(unfold: Unfold): Promise<News[]> {
    const news: News[] = [];
    for (const kept of [...(await this.#kept).values()].filter(({ server, agreed }) => agreed && server === unfold.base)) {
      const { id, change: { workItem, branch } } = kept;
      const checkout = await this.#options.workspaces.checkoutOf(kept.change);
      const report = checkout ? await this.#report(checkout) : '';
      if (!checkout || !report) continue;
      try {
        await this.#refuseUnpushed(checkout, branch);
        const { said } = await handInPlan(await unfold.get(`/api/ploeg/work-items/${id}`), report, false).perform((path, body, agreed) => unfold.post(path, body, agreed), kept.agreed, '');
        await this.#finish(unfold, id, checkout);
        news.push({ title: workItem.title, body: said });
      } catch (error) {
        const told = messageOf(error), code = error instanceof UnfoldError || error instanceof WorkRefused ? error.code : '';
        if (over.has(code)) await this.#finish(unfold, id, null);
        else if (told !== kept.told) { await this.#keep({ ...kept, told }); news.push({ title: `Not handed in: ${workItem.title}`, body: told }); }
      }
    }
    return news;
  }

  async #of(unfold: Unfold, id: unknown): Promise<Kept | undefined> { return (await this.#kept).get(`${unfold.base} ${id}`); }

  async #keep(kept: Kept): Promise<void> {
    (await this.#kept).set(`${kept.server} ${kept.id}`, kept);
    await this.#save();
  }

  async #finish(unfold: Unfold, id: string, checkout: Checkout | null): Promise<void> {
    if (checkout) await this.#dropReport(checkout);
    if ((await this.#kept).delete(`${unfold.base} ${id}`)) await this.#save();
  }

  async #save(): Promise<void> { await this.#options.orca.storage.set(keptKey, [...(await this.#kept).values()]); }

  /** The file Ploeg tells the agent to write its report in. It is in the git directory, so it is never committed. */
  async #reportFile({ path }: Checkout): Promise<string> {
    const named = (await this.#options.run('git', ['-C', path, 'rev-parse', '--git-path', reportName])).trim();
    return isAbsolute(named) ? named : join(path, named);
  }

  async #report(checkout: Checkout): Promise<string> { return readFile(await this.#reportFile(checkout), 'utf8').catch(() => ''); }

  async #dropReport(checkout: Checkout): Promise<void> { await rm(await this.#reportFile(checkout), { force: true }); }

  /** Ploeg sees only what is on the forge, so commits that are only here would be left out without a word. */
  async #refuseUnpushed({ path, remote }: Checkout, branch: string): Promise<void> {
    const git = async (...args: string[]) => (await this.#options.run('git', ['-C', path, ...args], { timeoutMs: 60_000 })).trim();
    const [head, pushed] = [await git('rev-parse', 'HEAD'), (await git('ls-remote', remote, `refs/heads/${branch}`)).split(/\s/)[0]];
    if (!pushed || head === pushed) return;
    await git('fetch', '-q', remote, `+refs/heads/${branch}:refs/remotes/${remote}/${branch}`);
    await git('merge-base', '--is-ancestor', head, pushed).catch(() => { throw new WorkRefused('not_pushed', `The newest commits of ${branch} are only on this computer. Push them, then hand it in.`); });
  }
}
