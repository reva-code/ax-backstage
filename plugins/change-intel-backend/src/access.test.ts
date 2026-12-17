import { mockCredentials, mockServices } from '@backstage/backend-test-utils';
import { MiddlewareFactory } from '@backstage/backend-defaults/rootHttpRouter';
import express from 'express';
import request from 'supertest';
import { RepoAccess } from './access';
import { GitHubClient } from './github';
import { createRouter } from './router';
import { ChangeIntelClient } from './client';

const REPO = 'reva-code/subscription-engine';

/** GitHub answers for /collaborators/<login>/permission. */
function github(permissions: Record<string, string | number>) {
  const calls: string[] = [];
  const fn = jest.fn(async (url: string) => {
    calls.push(url);
    const login = /collaborators\/([^/]+)\/permission/.exec(url)?.[1] ?? '';
    const p = permissions[login];
    if (typeof p === 'number') return new Response(JSON.stringify({ message: 'boom' }), { status: p });
    if (p === undefined) return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
    return new Response(JSON.stringify({ permission: p === 'maintain' ? 'write' : p, role_name: p }), { status: 200 });
  });
  return { calls, client: new GitHubClient([REPO], 'tok', fn as unknown as typeof fetch) };
}

describe('RepoAccess', () => {
  it('reads the GitHub login from a GitHub-signed-in user, not from guests', () => {
    expect(RepoAccess.githubLogin('user:default/reva-code')).toBe('reva-code');
    expect(RepoAccess.githubLogin('user:development/guest')).toBeNull();
    expect(RepoAccess.githubLogin('user:default/not a login')).toBeNull();
  });

  it('lets people with write, maintain or admin act, and nobody else', async () => {
    const { client } = github({ alice: 'write', bob: 'read', carol: 'maintain', dave: 'admin', erin: 'triage' });
    const access = new RepoAccess(client, REPO);
    const can = async (u: string) => (await access.of(`user:default/${u}`)).canAct;
    expect(await can('alice')).toBe(true);
    expect(await can('carol')).toBe(true);
    expect(await can('dave')).toBe(true);
    expect(await can('bob')).toBe(false);
    expect(await can('erin')).toBe(false);
    expect(await can('stranger')).toBe(false);   // 404: not a collaborator
    expect((await access.of('user:default/bob')).reason).toMatch(/read access.*write access is needed/);
  });

  it('guests can look but not act', async () => {
    const { calls, client } = github({});
    const a = await new RepoAccess(client, REPO).of('user:development/guest');
    expect(a).toMatchObject({ canAct: false, enforced: true, githubLogin: null });
    expect(a.reason).toMatch(/Sign in with GitHub/);
    expect(calls).toHaveLength(0);
  });

  it('refuses when GitHub cannot be asked, and caches answers', async () => {
    const { calls, client } = github({ alice: 'write', mallory: 500 });
    const access = new RepoAccess(client, REPO);
    expect((await access.of('user:default/mallory')).canAct).toBe(false);
    await access.of('user:default/alice');
    await access.of('user:default/alice');
    expect(calls.filter(c => c.includes('/alice/'))).toHaveLength(1);
  });

  it('is open to every signed-in user when no repository is set', async () => {
    expect((await new RepoAccess(undefined, undefined).of('user:development/guest')).canAct).toBe(true);
  });
});

describe('change-intel router with access', () => {
  async function app(user: string, access?: RepoAccess) {
    const calls: string[] = [];
    const client = { call: jest.fn(async (_m: string, path: string) => { calls.push(path); return { ok: true }; }) } as unknown as ChangeIntelClient;
    const router = await createRouter({
      httpAuth: mockServices.httpAuth({ defaultCredentials: mockCredentials.user(user) }),
      logger: mockServices.logger.mock(),
      auditor: mockServices.auditor.mock(),
      client,
      access,
    });
    const a = express().use(router);
    a.use(MiddlewareFactory.create({ config: mockServices.rootConfig(), logger: mockServices.logger.mock() }).error());
    return { a, calls };
  }

  it('refuses actions without write access, before calling the service', async () => {
    const { client } = github({ bob: 'read' });
    const { a, calls } = await app('user:default/bob', new RepoAccess(client, REPO));
    const res = await request(a).post('/runs/abc123def0/implement').send({});
    expect(res.status).toBe(403);
    expect(res.body.error.message).toMatch(/write access is needed/);
    expect(calls).toHaveLength(0);
  });

  it('allows actions with write access, and reads stay open to everyone', async () => {
    const { client } = github({ alice: 'write' });
    const access = new RepoAccess(client, REPO);
    const alice = await app('user:default/alice', access);
    expect((await request(alice.a).post('/runs/abc123def0/implement').send({})).status).toBe(202);
    const guest = await app('user:development/guest', access);
    expect((await request(guest.a).get('/runs')).status).toBe(200);
    expect((await request(guest.a).post('/impact').send({ seeds: [{ node_id: 'class:x' }] })).status).toBe(200);
  });

  it('tells the page who the user is and what they may do', async () => {
    const { client } = github({ alice: 'write' });
    const { a } = await app('user:default/alice', new RepoAccess(client, REPO));
    const me = (await request(a).get('/me')).body;
    expect(me).toMatchObject({ githubLogin: 'alice', permission: 'write', canAct: true, enforced: true, repo: REPO });
    const open = (await request((await app('user:development/guest')).a).get('/me')).body;
    expect(open).toMatchObject({ canAct: true, enforced: false });
  });
});
