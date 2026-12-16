import { NotFoundError, ServiceUnavailableError } from '@backstage/errors';

/** Live facts about one GitHub repository, for its page in the catalog. Each section is null when GitHub
 * would not give it (for example collaborators, which need push access), with the reason in `unavailable`. */
export type RepoSummary = {
  slug: string;
  fetchedAt: string;
  repo: {
    name: string; description: string | null; url: string; private: boolean; defaultBranch: string;
    language: string | null; stars: number; forks: number; openIssues: number; pushedAt: string; sizeKb: number;
  };
  languages: { name: string; percent: number }[] | null;
  commits: { sha: string; message: string; author: string; date: string; url: string }[] | null;
  pulls: { number: number; title: string; author: string; createdAt: string; draft: boolean; url: string }[] | null;
  ci: {
    total: number;
    runs: { name: string; branch: string; status: string; conclusion: string | null; createdAt: string; url: string }[];
  } | null;
  access: { login: string; role: string; url: string }[] | null;
  unavailable: Record<string, string>;
  rateLimitRemaining: number | null;
};

type Fetch = typeof fetch;

/** Reads repositories through the GitHub REST API with the token of the GitHub integration. Only the
 * repositories listed in config can be asked for, and answers are cached for a minute (rate limits). */
export class GitHubClient {
  private readonly cache = new Map<string, { at: number; data: RepoSummary }>();

  constructor(
    readonly allowed: string[],
    private readonly token?: string,
    private readonly fetchFn: Fetch = fetch,
    private readonly ttlMs = 60_000,
    private readonly apiUrl = 'https://api.github.com',
  ) {}

  isAllowed(slug: string): boolean {
    return this.allowed.some(a => a.toLowerCase() === slug.toLowerCase());
  }

  private async get(path: string): Promise<{ status: number; data: any; remaining: number | null }> {
    let res: Response;
    try {
      res = await this.fetchFn(`${this.apiUrl}${path}`, {
        headers: {
          accept: 'application/vnd.github+json',
          'x-github-api-version': '2022-11-28',
          ...(this.token ? { authorization: `Bearer ${this.token}` } : {}),
        },
      });
    } catch (e) {
      throw new ServiceUnavailableError(`GitHub unreachable: ${(e as Error).message}`);
    }
    const remaining = res.headers.get('x-ratelimit-remaining');
    const text = await res.text();
    return { status: res.status, data: text ? JSON.parse(text) : null, remaining: remaining === null ? null : Number(remaining) };
  }

  /** A person's permission on a configured repository: admin, maintain, write, triage, read or none. */
  async permission(slug: string, login: string): Promise<string> {
    if (!this.isAllowed(slug)) throw new NotFoundError(`${slug} is not one of the configured repositories`);
    const r = await this.get(`/repos/${slug}/collaborators/${encodeURIComponent(login)}/permission`);
    if (r.status === 200) return String(r.data?.role_name ?? r.data?.permission ?? 'none');
    if (r.status === 404) return 'none';   // no such GitHub user, or no access to a private repository
    throw new ServiceUnavailableError(`GitHub answered ${r.status}: ${r.data?.message ?? ''}`);
  }

  async summary(slug: string): Promise<RepoSummary> {
    if (!this.isAllowed(slug)) throw new NotFoundError(`${slug} is not one of the configured repositories`);
    const hit = this.cache.get(slug);
    if (hit && Date.now() - hit.at < this.ttlMs) return hit.data;

    const base = `/repos/${slug}`;
    const [repo, languages, commits, pulls, runs, collaborators] = await Promise.all([
      this.get(base),
      this.get(`${base}/languages`),
      this.get(`${base}/commits?per_page=5`),
      this.get(`${base}/pulls?state=open&per_page=10`),
      this.get(`${base}/actions/runs?per_page=5`),
      this.get(`${base}/collaborators?per_page=50`),
    ]);
    if (repo.status === 404) {
      throw new NotFoundError(`GitHub does not show ${slug}${this.token ? '' : ' (no GitHub token: private repositories are hidden)'}`);
    }
    if (repo.status !== 200) {
      throw new ServiceUnavailableError(`GitHub answered ${repo.status} for ${slug}: ${repo.data?.message ?? ''}`);
    }

    const unavailable: Record<string, string> = {};
    const section = <T>(name: string, r: { status: number; data: any }, map: (d: any) => T): T | null => {
      if (r.status === 200) return map(r.data);
      unavailable[name] = r.status === 403 || r.status === 401
        ? 'needs a GitHub token with push access to this repository'
        : `GitHub answered ${r.status}${r.data?.message ? `: ${r.data.message}` : ''}`;
      return null;
    };

    const r = repo.data;
    const data: RepoSummary = {
      slug,
      fetchedAt: new Date().toISOString(),
      repo: {
        name: r.full_name, description: r.description, url: r.html_url, private: r.private,
        defaultBranch: r.default_branch, language: r.language, stars: r.stargazers_count, forks: r.forks_count,
        openIssues: r.open_issues_count, pushedAt: r.pushed_at, sizeKb: r.size,
      },
      languages: section('languages', languages, (d: Record<string, number>) => {
        const total = Object.values(d).reduce((a, b) => a + b, 0) || 1;
        return Object.entries(d)
          .map(([name, bytes]) => ({ name, percent: Math.round((bytes / total) * 1000) / 10 }))
          .sort((a, b) => b.percent - a.percent);
      }),
      commits: section('commits', commits, (d: any[]) => d.map(c => ({
        sha: c.sha.slice(0, 7), message: String(c.commit.message).split('\n')[0],
        author: c.author?.login ?? c.commit.author?.name ?? 'unknown', date: c.commit.author?.date, url: c.html_url,
      }))),
      pulls: section('pulls', pulls, (d: any[]) => d.map(p => ({
        number: p.number, title: p.title, author: p.user?.login ?? 'unknown', createdAt: p.created_at,
        draft: !!p.draft, url: p.html_url,
      }))),
      ci: section('ci', runs, (d: any) => ({
        total: d.total_count,
        runs: (d.workflow_runs ?? []).map((w: any) => ({
          name: w.name, branch: w.head_branch, status: w.status, conclusion: w.conclusion,
          createdAt: w.created_at, url: w.html_url,
        })),
      })),
      access: section('access', collaborators, (d: any[]) => d.map(u => ({
        login: u.login, role: u.role_name ?? (u.permissions?.admin ? 'admin' : u.permissions?.push ? 'write' : 'read'),
        url: u.html_url,
      }))),
      unavailable,
      rateLimitRemaining: repo.remaining,
    };
    this.cache.set(slug, { at: Date.now(), data });
    return data;
  }
}
