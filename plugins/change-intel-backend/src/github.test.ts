import { mockCredentials, mockServices } from '@backstage/backend-test-utils';
import { MiddlewareFactory } from '@backstage/backend-defaults/rootHttpRouter';
import express from 'express';
import request from 'supertest';
import { GitHubClient } from './github';
import { createRouter } from './router';
import { ChangeIntelClient } from './client';

const ANSWERS: Record<string, [number, unknown]> = {
  '/repos/reva-code/subscription-engine': [200, {
    full_name: 'reva-code/subscription-engine', description: 'TMF services', html_url: 'https://github.com/reva-code/subscription-engine',
    private: false, default_branch: 'main', language: 'Java', stargazers_count: 1, forks_count: 0, open_issues_count: 8,
    pushed_at: '2026-12-15T10:00:00Z', size: 900,
  }],
  '/repos/reva-code/subscription-engine/languages': [200, { Java: 900, Shell: 100 }],
  '/repos/reva-code/subscription-engine/commits?per_page=5': [200, [
    { sha: 'abcdef1234567', html_url: 'u', author: { login: 'reva' }, commit: { message: 'Fix status\n\nbody', author: { name: 'Reva', date: '2026-12-15T10:00:00Z' } } },
  ]],
  '/repos/reva-code/subscription-engine/pulls?state=open&per_page=10': [200, [
    { number: 7, title: 'Add hub', user: { login: 'reva' }, created_at: '2026-12-01T00:00:00Z', draft: false, html_url: 'p' },
  ]],
  '/repos/reva-code/subscription-engine/actions/runs?per_page=5': [200, {
    total_count: 36, workflow_runs: [{ name: 'CI', head_branch: 'main', status: 'completed', conclusion: 'success', created_at: 'd', html_url: 'r' }],
  }],
  '/repos/reva-code/subscription-engine/collaborators?per_page=50': [403, { message: 'Must have push access' }],
};

function fakeFetch() {
  const calls: { url: string; auth?: string }[] = [];
  const fn = jest.fn(async (url: string, init?: any) => {
    const path = url.replace('https://api.github.com', '');
    calls.push({ url: path, auth: init?.headers?.authorization });
    const [status, body] = ANSWERS[path] ?? [404, { message: 'Not Found' }];
    return new Response(JSON.stringify(body), { status, headers: { 'x-ratelimit-remaining': '4999' } });
  });
  return { calls, fn: fn as unknown as typeof fetch };
}

describe('GitHubClient', () => {
  it('summarises a repository, and says which sections GitHub would not give', async () => {
    const { calls, fn } = fakeFetch();
    const gh = new GitHubClient(['reva-code/subscription-engine'], 'tok', fn);
    const s = await gh.summary('reva-code/subscription-engine');
    expect(s.repo).toMatchObject({ name: 'reva-code/subscription-engine', defaultBranch: 'main', openIssues: 8 });
    expect(s.languages).toEqual([{ name: 'Java', percent: 90 }, { name: 'Shell', percent: 10 }]);
    expect(s.commits).toEqual([{ sha: 'abcdef1', message: 'Fix status', author: 'reva', date: '2026-12-15T10:00:00Z', url: 'u' }]);
    expect(s.pulls?.[0]).toMatchObject({ number: 7, author: 'reva' });
    expect(s.ci).toMatchObject({ total: 36, runs: [{ conclusion: 'success' }] });
    expect(s.access).toBeNull();
    expect(s.unavailable.access).toMatch(/push access/);
    expect(s.rateLimitRemaining).toBe(4999);
    expect(calls.every(c => c.auth === 'Bearer tok')).toBe(true);
  });

  it('caches answers for a minute', async () => {
    const { calls, fn } = fakeFetch();
    const gh = new GitHubClient(['reva-code/subscription-engine'], undefined, fn);
    await gh.summary('reva-code/subscription-engine');
    await gh.summary('reva-code/subscription-engine');
    expect(calls).toHaveLength(6);
  });

  it('refuses repositories that are not configured, without calling GitHub', async () => {
    const { calls, fn } = fakeFetch();
    const gh = new GitHubClient(['reva-code/subscription-engine'], 'tok', fn);
    await expect(gh.summary('someone/else')).rejects.toThrow(/not one of the configured/);
    expect(calls).toHaveLength(0);
  });

  it('explains a missing private repository when there is no token', async () => {
    const { fn } = fakeFetch();
    const gh = new GitHubClient(['reva-code/change-intelligence'], undefined, fn);
    await expect(gh.summary('reva-code/change-intelligence')).rejects.toThrow(/no GitHub token/);
  });
});

describe('GET /github/repos/:owner/:repo', () => {
  async function app(github?: GitHubClient) {
    const router = await createRouter({
      httpAuth: mockServices.httpAuth({ defaultCredentials: mockCredentials.user('user:default/reviewer') }),
      logger: mockServices.logger.mock(),
      auditor: mockServices.auditor.mock(),
      client: { call: jest.fn() } as unknown as ChangeIntelClient,
      github,
    });
    const a = express().use(router);
    a.use(MiddlewareFactory.create({ config: mockServices.rootConfig(), logger: mockServices.logger.mock() }).error());
    return a;
  }

  it('serves a configured repository', async () => {
    const { fn } = fakeFetch();
    const res = await request(await app(new GitHubClient(['reva-code/subscription-engine'], 'tok', fn)))
      .get('/github/repos/reva-code/subscription-engine');
    expect(res.status).toBe(200);
    expect(res.body.repo.name).toBe('reva-code/subscription-engine');
  });

  it('answers 404 for other repositories and when GitHub is not configured', async () => {
    const { fn } = fakeFetch();
    expect((await request(await app(new GitHubClient(['reva-code/subscription-engine'], 'tok', fn)))
      .get('/github/repos/torvalds/linux')).status).toBe(404);
    expect((await request(await app()).get('/github/repos/reva-code/subscription-engine')).status).toBe(404);
  });

  it('rejects malformed names', async () => {
    const { fn } = fakeFetch();
    expect((await request(await app(new GitHubClient(['reva-code/subscription-engine'], 'tok', fn)))
      .get('/github/repos/reva-code/sub%20engine')).status).toBe(400);
  });
});
