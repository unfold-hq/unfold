import { LinkError, type Links, type PublicLink } from './links.ts';
import { repositoryKey } from './tenancy.ts';
import type { User } from './types.ts';

/**
 * How a person who is no administrator stands at a forge whose repositories its Maintainers add themselves: `unlinked`
 * until they link their own account there, `linked`, `nothing` when they maintain no repository there, `relink` when that link no longer shows what they maintain, or
 * `unread` while the forge does not answer. `text` says why for the last two.
 */
export type OwnStanding = { provider: string; oauth: boolean; approval: boolean; state: 'unlinked' | 'linked' | 'nothing' | 'relink' | 'unread'; text: string };
/** A forge an administrator connected from the screen, as far as asking for its Maintainers needs it. */
export type MaintainedForge = {
  origin: string; usable(): number; usableConnections(user: User): Promise<{ id: string }[]>; registersFor(user: User): Promise<boolean>;
  granted(user: User, connection: string): Promise<{ repositories: { repository: string }[] }>;
};
type Reads = Pick<Links, 'maintainerLink' | 'maintained' | 'maintains'>;
type Options = { links: Reads | undefined; forges: MaintainedForge[]; now?: () => number };
type Kept = { until: number; answer: Promise<unknown> };

const keptMs = 15_000;
const silenceKeptMs = 5_000;
const keptAnswers = 2_000;
const silent = (error: unknown) => error instanceof LinkError && error.code === 'link_unreachable';
const originOf = (url: string) => new URL(url).origin;
const holding = (user: User, urls: string[]): User => ({ ...user, maintains: new Set(urls.map(repositoryKey)) });

/**
 * Asks the forge, as the person themselves, which repositories they maintain there. What it says goes
 * on the {@link User} that one request carries, where the check who may connect a repository reads it. A forge is asked
 * only when an administrator connected it from the screen and Ploeg registers repositories for this person, so an
 * installation that keeps `targetRegistration.requireClaims` to administrators keeps all of it with them. An answer is
 * kept for a quarter of a minute, so opening a page does not ask the same thing for every repository it shows. That a
 * forge did not answer is kept for a few seconds, so one page waits for it once and not once for every part it shows.
 */
export class RepositoryMaintainers {
  private readonly links: Reads | undefined;
  private readonly forges: MaintainedForge[];
  private readonly now: () => number;
  private readonly kept = new Map<string, Kept>();

  constructor(options: Options) { this.links = options.links; this.forges = options.forges; this.now = options.now ?? Date.now; }

  /** How `user` stands at `forge`, or undefined when its Maintainers add nothing themselves here. */
  async standing(user: User, forge: MaintainedForge): Promise<OwnStanding | undefined> {
    const link = await this.openLink(user, forge);
    if (!link) return undefined;
    const at = (state: OwnStanding['state'], text = ''): OwnStanding => ({ provider: link.provider, oauth: link.oauth, approval: link.approval, state, text });
    if (!link.linked) return at('unlinked');
    try { return at((await this.maintained(user, forge, link)).length ? 'linked' : 'nothing'); }
    catch (error) {
      if (!(error instanceof LinkError)) throw error;
      return at(silent(error) ? 'unread' : 'relink', error.message);
    }
  }

  /** `user` with every repository they maintain on `forge`. Throws a `LinkError` when their link no longer works or the forge does not answer. */
  async on(user: User, forge: MaintainedForge): Promise<User> {
    const link = await this.openLink(user, forge);
    return link?.linked ? holding(user, await this.maintained(user, forge, link)) : user;
  }

  /** `user` with those of `urls` they maintain, each asked on its own. Throws a `LinkError` when their link no longer works or the forge does not answer. */
  async among(user: User, urls: readonly string[]): Promise<User> {
    const held = await Promise.all([...new Set(urls)].map(async url => {
      const forge = this.forges.find(entry => entry.origin === originOf(url));
      const link = forge && await this.openLink(user, forge);
      return link?.linked && await this.once(user, link, repositoryKey(url), () => this.links!.maintains(user.id, url)) ? [url] : [];
    }));
    return holding(user, held.flat());
  }

  /**
   * `user` with the repositories they maintain among those Unfold works with: the ones in `urls`, or else the ones an
   * administrator's connection reaches. A repository of their own that this installation never sees opens nothing.
   */
  async withinReach(user: User, urls: readonly string[]): Promise<User> {
    const known = new Set(urls.map(repositoryKey));
    const reached = await Promise.all(this.forges.map(async forge => {
      const link = await this.openLink(user, forge);
      if (!link?.linked) return [];
      const maintained = await this.maintained(user, forge, link);
      const here = maintained.filter(url => known.has(repositoryKey(url)));
      return here.length ? here : this.once(user, link, 'reach', () => this.connected(holding(user, maintained), forge));
    }));
    return holding(user, reached.flat());
  }

  private async connected(person: User, forge: MaintainedForge): Promise<string[]> {
    const answers = await Promise.all((await forge.usableConnections(person)).map(({ id }) => forge.granted(person, id)));
    return answers.flatMap(({ repositories }) => repositories.map(({ repository }) => `${forge.origin}/${repository}`));
  }

  private async openLink(user: User, forge: MaintainedForge): Promise<PublicLink | undefined> {
    const link = user.role === 'viewer' ? undefined : this.links?.maintainerLink(user.id, forge.origin);
    return link && forge.usable() > 0 && await forge.registersFor(user) ? link : undefined;
  }

  private maintained(user: User, forge: MaintainedForge, link: PublicLink): Promise<string[]> {
    return this.once(user, link, 'all', () => this.links!.maintained(user.id, forge.origin));
  }

  private once<T>(user: User, link: PublicLink, what: string, read: () => Promise<T>): Promise<T> {
    const key = JSON.stringify([user.id, link.provider, link.linkedAt, what]);
    const held = this.kept.get(key);
    if (held && held.until > this.now()) return held.answer as Promise<T>;
    const answer = read();
    if (this.kept.size >= keptAnswers) this.kept.clear();
    this.kept.set(key, { until: this.now() + keptMs, answer });
    answer.catch(error => { if (this.kept.get(key)?.answer === answer) this.keepFailure(key, answer, error); });
    return answer;
  }

  private keepFailure(key: string, answer: Promise<unknown>, error: unknown): void {
    if (silent(error)) this.kept.set(key, { until: this.now() + silenceKeptMs, answer });
    else this.kept.delete(key);
  }
}
