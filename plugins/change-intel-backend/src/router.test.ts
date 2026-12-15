import { mockCredentials, mockServices } from '@backstage/backend-test-utils';
import { MiddlewareFactory } from '@backstage/backend-defaults/rootHttpRouter';
import express from 'express';
import request from 'supertest';
import { createRouter } from './router';
import { ChangeIntelClient } from './client';

function setup() {
  const calls: { method: string; path: string; body?: any }[] = [];
  const client = {
    call: jest.fn(async (method: string, path: string, body?: any) => {
      calls.push({ method, path, body });
      return { ok: true, path };
    }),
  } as unknown as ChangeIntelClient;
  return { calls, client };
}

async function app(client: ChangeIntelClient) {
  const router = await createRouter({
    httpAuth: mockServices.httpAuth({ defaultCredentials: mockCredentials.user('user:default/reviewer') }),
    logger: mockServices.logger.mock(),
    auditor: mockServices.auditor.mock(),
    client,
  });
  const a = express().use(router);
  a.use(MiddlewareFactory.create({ config: mockServices.rootConfig(), logger: mockServices.logger.mock() }).error());
  return a;
}

describe('change-intel router', () => {
  it('attributes approval decisions to the signed-in user, not the request body', async () => {
    const { calls, client } = setup();
    const res = await request(await app(client))
      .post('/runs/abc123def0/decision')
      .send({ decision: 'approved', actor: 'user:default/someone-else', postToTicket: true });
    expect(res.status).toBe(200);
    expect(calls[0]).toEqual({
      method: 'POST',
      path: '/runs/abc123def0/decision',
      body: { gate: 'analysis', decision: 'approved', comment: undefined, actor: 'user:default/reviewer', post_to_ticket: true },
    });
  });

  it('starts implementation as the signed-in user', async () => {
    const { calls, client } = setup();
    await request(await app(client)).post('/runs/abc123def0/implement').send({ actor: 'user:default/mallory' }).expect(202);
    expect(calls[0]).toEqual({ method: 'POST', path: '/runs/abc123def0/implement', body: { actor: 'user:default/reviewer' } });
  });

  it('sends answers as the signed-in user', async () => {
    const { calls, client } = setup();
    await request(await app(client)).post('/runs/abc123def0/answers').send({ answers: { Q1: 'rolling' }, actor: 'x' }).expect(202);
    expect(calls[0]).toEqual({ method: 'POST', path: '/runs/abc123def0/answers', body: { answers: { Q1: 'rolling' }, actor: 'user:default/reviewer' } });
  });

  it('rejects invalid input before calling the service', async () => {
    const { calls, client } = setup();
    const a = await app(client);
    expect((await request(a).post('/runs/abc123def0/decision').send({ decision: 'maybe' })).status).toBe(400);
    expect((await request(a).get('/runs/../../etc')).status).toBe(404);
    expect((await request(a).get('/runs/NOT-HEX/graph')).status).toBe(400);
    expect((await request(a).post('/tickets/12x/runs')).status).toBe(400);
    expect((await request(a).post('/impact').send({ seeds: [{ node_id: 'x', change: 'explode' }] })).status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it('relays the Langfuse cost routes and validates ids', async () => {
    const { calls, client } = setup();
    const a = await app(client);
    await request(a).get('/langfuse/overview').expect(200);
    await request(a).get('/langfuse/tickets/14').expect(200);
    await request(a).get('/langfuse/tickets/14').query({ run: 'abc123def0' }).expect(200);
    await request(a).get(`/langfuse/traces/${'a'.repeat(32)}`).expect(200);
    expect((await request(a).get('/langfuse/tickets/14x')).status).toBe(400);
    expect((await request(a).get('/langfuse/tickets/14').query({ run: '../x' })).status).toBe(400);
    expect((await request(a).get('/langfuse/traces/xyz')).status).toBe(400);
    expect(calls.map(c => `${c.method} ${c.path}`)).toEqual([
      'GET /langfuse/overview', 'GET /langfuse/sessions/14', 'GET /langfuse/sessions/14?run_id=abc123def0',
      `GET /langfuse/traces/${'a'.repeat(32)}`,
    ]);
  });

  it('relays the LiteLLM gateway status and a run budget, validating the run id', async () => {
    const { calls, client } = setup();
    const a = await app(client);
    await request(a).get('/llm-gateway').expect(200);
    await request(a).get('/runs/abc123def0/budget').expect(200);
    expect((await request(a).get('/runs/NOT-HEX/budget')).status).toBe(400);
    expect(calls.map(c => `${c.method} ${c.path}`)).toEqual(['GET /llm-gateway', 'GET /runs/abc123def0/budget']);
  });

  it('relays where the Grafana dashboards are', async () => {
    const { calls, client } = setup();
    const a = await app(client);
    await request(a).get('/dashboards').expect(200);
    expect(calls.map(c => `${c.method} ${c.path}`)).toEqual(['GET /dashboards']);
  });

  it('relays the MCP server description (read only)', async () => {
    const { calls, client } = setup();
    const a = await app(client);
    await request(a).get('/mcp').expect(200);
    expect((await request(a).post('/mcp')).status).toBe(404);
    expect(calls.map(c => `${c.method} ${c.path}`)).toEqual(['GET /mcp']);
  });

  it('relays the insights comparison and validates the ticket list', async () => {
    const { calls, client } = setup();
    const a = await app(client);
    await request(a).get('/insights').query({ tickets: '14,15' }).expect(200);
    expect((await request(a).get('/insights').query({ tickets: '14;rm' })).status).toBe(400);
    expect((await request(a).post('/insights/suggestions/coder:reads_a_lot').send({ decision: 'approved' })).status).toBe(404);
    expect(calls.map(c => `${c.method} ${c.path}`)).toEqual(['GET /insights?tickets=14%2C15']);
  });

  it('passes validated queries through', async () => {
    const { calls, client } = setup();
    const a = await app(client);
    await request(a).get('/graph/node').query({ id: 'method:inv/x.A#b(String,List)' }).expect(200);
    await request(a).post('/tickets/42/runs').expect(202);
    await request(a).post('/tickets/42/runs').send({ fresh: true }).expect(202);
    await request(a).post('/tickets/42/runs').send({ budget_usd: 5 }).expect(202);
    for (const bad of [0, -1, '5', 'NaN', null]) {
      expect((await request(a).post('/tickets/42/runs').send({ budget_usd: bad })).status).toBe(400);
    }
    await request(a).post('/tests/baselines').send({ modules: ['product-inventory-service'] }).expect(202);
    expect(calls.map(c => c.path)).toEqual([
      '/graph/node?id=method%3Ainv%2Fx.A%23b%28String%2CList%29',
      '/tickets/42/runs',
      '/tickets/42/runs?fresh=true',
      '/tickets/42/runs?budget_usd=5',
      '/tests/baselines',
    ]);
  });

  it('requires a user for reads', async () => {
    const { client } = setup();
    const router = await createRouter({
      httpAuth: mockServices.httpAuth({ defaultCredentials: mockCredentials.none() }),
      logger: mockServices.logger.mock(),
      auditor: mockServices.auditor.mock(),
      client,
    });
    const a = express().use(router);
    a.use(MiddlewareFactory.create({ config: mockServices.rootConfig(), logger: mockServices.logger.mock() }).error());
    expect((await request(a).get('/repo')).status).toBe(401);
  });
});
