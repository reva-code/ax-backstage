import { NotAllowedError } from '@backstage/errors';
import { GitHubClient } from './github';

/** What the signed-in user may do in Change Intelligence. */
export type Access = {
  user: string;
  githubLogin: string | null;
  repo: string | null;
  permission: string | null;      // GitHub: admin, maintain, write, triage, read or none
  canAct: boolean;
  enforced: boolean;
  reason: string;
};

const CAN_ACT = new Set(['admin', 'maintain', 'write']);

/**
 * Who may start runs, approve, implement and open pull requests: people with push access to the repository the
 * changes go to (changeIntel.accessRepo). Off when accessRepo is not set: then every signed-in user may act, as before.
 *
 * GitHub sign-in (usernameMatchingUserEntityName) makes the user `user:default/<github login>`; guests are
 * `user:development/guest` and have no GitHub login, so they can look but not act.
 */
export class RepoAccess {
  private readonly cache = new Map<string, { at: number; permission: string }>();

  constructor(
    private readonly github: GitHubClient | undefined,
    readonly repo: string | undefined,
    private readonly ttlMs = 5 * 60_000,
  ) {}

  static githubLogin(userRef: string): string | null {
    const m = /^user:default\/([A-Za-z0-9-]{1,39})$/i.exec(userRef);
    return m ? m[1] : null;
  }

  async of(user: string): Promise<Access> {
    const githubLogin = RepoAccess.githubLogin(user);
    if (!this.repo) {
      return { user, githubLogin, repo: null, permission: null, canAct: true, enforced: false,
        reason: 'Access is not restricted (changeIntel.accessRepo is not set).' };
    }
    const base = { user, githubLogin, repo: this.repo, enforced: true };
    if (!githubLogin) {
      return { ...base, permission: null, canAct: false,
        reason: `Sign in with GitHub to act: only people with write access to ${this.repo} can start runs, approve or open pull requests.` };
    }
    if (!this.github) {
      return { ...base, permission: null, canAct: false, reason: 'GitHub is not configured on the Backstage backend, so access cannot be checked.' };
    }
    let permission: string;
    try {
      permission = await this.permission(githubLogin);
    } catch (e) {
      return { ...base, permission: null, canAct: false, reason: `Could not check access on GitHub: ${(e as Error).message}` };
    }
    const canAct = CAN_ACT.has(permission);
    return { ...base, permission, canAct,
      reason: canAct
        ? `${githubLogin} has ${permission} access to ${this.repo}.`
        : `${githubLogin} has ${permission} access to ${this.repo}; write access is needed to act.` };
  }

  /** Throws NotAllowedError unless the user may act. */
  async require(user: string): Promise<Access> {
    const a = await this.of(user);
    if (!a.canAct) throw new NotAllowedError(a.reason);
    return a;
  }

  private async permission(login: string): Promise<string> {
    const hit = this.cache.get(login);
    if (hit && Date.now() - hit.at < this.ttlMs) return hit.permission;
    const permission = await this.github!.permission(this.repo!, login);
    this.cache.set(login, { at: Date.now(), permission });
    return permission;
  }
}
