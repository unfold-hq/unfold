import type { User } from '../types.ts';
import { PloegError, type PloegDetail } from '../ploeg.ts';
import type { PloegProofFile } from '../ploeg-port.ts';
import type { FactsChangeProof, WorkItemFacts } from '../cards/facts.ts';

/**
 * What shows the change of a Work Item. `proof` is null while Ploeg has none, and always with a Ploeg before
 * its ADR-0217. `current` is false once the pull request got a newer commit than the one the proof shows.
 */
export type WorkChangeProof = { workItemId: string; proof: FactsChangeProof | null; current: boolean };
export type ChangeProofSource = { detail(user: User, id: string): Promise<PloegDetail>; factsSupported(): Promise<boolean>; workItemFacts(id: string): Promise<WorkItemFacts>; changeProofFile(id: string, commit: string, name: string): Promise<PloegProofFile> };
export type ChangeProofOptions = { mostKeptBytes?: number; keepMs?: number; now?: () => number };

const commitName = /^[0-9a-f]{7,64}$/;
const fileName = /^(?:film|before|after|criterion-[1-9][0-9]{0,2})$/;
type Kept = { file: Promise<PloegProofFile>; bytes: number; until: number };

/**
 * Hands a person the film, the pictures and the result per criterion that show a change (Unfold ADR 0094). A browser asks
 * for a film in pieces, so the last files stay in memory for a few minutes; Unfold stores none.
 */
export class ChangeProofService {
  private readonly source: ChangeProofSource;
  private readonly mostKeptBytes: number;
  private readonly keepMs: number;
  private readonly now: () => number;
  private readonly kept = new Map<string, Kept>();
  constructor(source: ChangeProofSource, options: ChangeProofOptions = {}) {
    this.source = source;
    this.mostKeptBytes = options.mostKeptBytes ?? 64 * 1024 * 1024;
    this.keepMs = options.keepMs ?? 10 * 60_000;
    this.now = options.now ?? Date.now;
  }

  async read(user: User, workItemId: string): Promise<WorkChangeProof> {
    const detail = await this.source.detail(user, workItemId);
    if (detail.demo === true || !(await this.source.factsSupported())) return { workItemId, proof: null, current: true };
    const { changeProof: proof = null, pullRequests } = await this.source.workItemFacts(workItemId);
    const head = pullRequests.find(entry => entry.number === proof?.pullRequest)?.headSha;
    return { workItemId, proof, current: !head || head === proof?.commit };
  }

  /** One film or picture, for a person who may read the Work Item. */
  async file(user: User, workItemId: string, commit: string, name: string): Promise<PloegProofFile> {
    if (!commitName.test(commit) || !fileName.test(name)) throw new PloegError(404, 'change_proof_gone', 'There is no such film or picture.');
    await this.source.detail(user, workItemId);
    const key = `${workItemId}/${commit}/${name}`;
    const known = this.kept.get(key);
    if (known && known.until > this.now()) return known.file;
    const entry: Kept = { file: this.source.changeProofFile(workItemId, commit, name), bytes: 0, until: this.now() + this.keepMs };
    this.kept.delete(key);
    this.kept.set(key, entry);
    try { entry.bytes = (await entry.file).content.length; } catch (error) { if (this.kept.get(key) === entry) this.kept.delete(key); throw error; }
    this.forget();
    return entry.file;
  }

  private forget(): void {
    let bytes = [...this.kept.values()].reduce((sum, entry) => sum + entry.bytes, 0);
    for (const [key, entry] of this.kept) {
      if (entry.until > this.now() && bytes <= this.mostKeptBytes) continue;
      this.kept.delete(key);
      bytes -= entry.bytes;
    }
  }
}
