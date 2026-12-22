import { mockCredentials, mockServices } from '@backstage/backend-test-utils';
import { MiddlewareFactory } from '@backstage/backend-defaults/rootHttpRouter';
import express from 'express';
import request from 'supertest';
import { createRouter, EngineClient, githubLogin } from './router';

function engine(
  reply: (path: string, body: any) => any = () => ({ id: 'q1', answer: 'hi' }),
) {
  const calls: { method: string; path: string; body?: any }[] = [];
  const client = {
    call: jest.fn(async (method: string, path: string, body?: any) => {
      calls.push({ method, path, body });
      return reply(path, body);
    }),
  } as unknown as EngineClient;
  return { calls, client };
}

async function app(client: EngineClient, userRef = 'user:default/octocat') {
  const router = await createRouter({
    httpAuth: mockServices.httpAuth({
      defaultCredentials: mockCredentials.user(userRef),
    }),
    logger: mockServices.logger.mock(),
    auditor: mockServices.auditor.mock(),
    client,
  });
  const a = express().use(router);
  a.use(
    MiddlewareFactory.create({
      config: mockServices.rootConfig(),
      logger: mockServices.logger.mock(),
    }).error(),
  );
  return a;
}

describe('ai-assistant router', () => {
  it('asks the engine as the signed-in user, whatever the body says', async () => {
    const { calls, client } = engine();
    const res = await request(await app(client))
      .post('/ask')
      .send({
        question: '  where is pausing implemented? ',
        user: 'user:default/someone-else',
        conversation: 'c-1',
        history: [
          { role: 'user', content: 'hello' },
          { role: 'assistant', content: 'hi' },
        ],
      });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: 'q1', answer: 'hi' });
    expect(calls).toEqual([
      {
        method: 'POST',
        path: '/assistant/ask',
        body: {
          question: 'where is pausing implemented?',
          conversation: 'c-1',
          user: 'user:default/octocat',
          history: [
            { role: 'user', content: 'hello' },
            { role: 'assistant', content: 'hi' },
          ],
        },
      },
    ]);
  });

  it('refuses guests: only GitHub-signed-in people may ask', async () => {
    const { calls, client } = engine();
    const a = await app(client, 'user:development/guest');
    expect(
      (await request(a).post('/ask').send({ question: 'hi' })).status,
    ).toBe(403);
    expect((await request(a).get('/me')).body).toMatchObject({
      canAsk: false,
      githubLogin: null,
    });
    expect(calls).toEqual([]);
  });

  it('rejects bad input before calling the engine', async () => {
    const { calls, client } = engine();
    const a = await app(client);
    expect(
      (await request(a).post('/ask').send({ question: '   ' })).status,
    ).toBe(400);
    expect(
      (
        await request(a)
          .post('/ask')
          .send({ question: 'x'.repeat(2001) })
      ).status,
    ).toBe(400);
    expect(
      (
        await request(a)
          .post('/ask')
          .send({ question: 'q', history: [{ role: 'system', content: 'x' }] })
      ).status,
    ).toBe(400);
    expect(
      (
        await request(a)
          .post('/ask')
          .send({ question: 'q', conversation: '../x' })
      ).status,
    ).toBe(400);
    expect(calls).toEqual([]);
  });

  it('answers one question at a time per person', async () => {
    let release: () => void = () => {};
    const { client } = engine((_path, body) =>
      body.question === 'one'
        ? new Promise(r => {
            release = () => r({ id: 'q1' });
          })
        : { id: 'q2' },
    );
    const a = await app(client);
    const first = request(a)
      .post('/ask')
      .send({ question: 'one' })
      .then(r => r);
    await new Promise(r => setTimeout(r, 50));
    expect(
      (await request(a).post('/ask').send({ question: 'two' })).status,
    ).toBe(409);
    release();
    expect((await first).status).toBe(200);
    expect(
      (await request(a).post('/ask').send({ question: 'three' })).status,
    ).toBe(200);
  });

  it('shows who may ask', async () => {
    const { client } = engine();
    expect((await request(await app(client)).get('/me')).body).toEqual({
      user: 'user:default/octocat',
      githubLogin: 'octocat',
      canAsk: true,
      reason: 'Signed in with GitHub as octocat.',
    });
    expect(githubLogin('user:default/a-b')).toBe('a-b');
    expect(githubLogin('user:default/bad_name')).toBeNull();
  });

  it("lists, opens and deletes only the signed-in user's conversations", async () => {
    const { calls, client } = engine(() => []);
    const a = await app(client);
    await request(a)
      .get('/conversations?user=user:default/someone-else')
      .expect(200);
    await request(a)
      .get('/conversations/c-1?user=user:default/someone-else')
      .expect(200);
    await request(a).delete('/conversations/c-1').expect(200);
    expect(calls).toEqual([
      {
        method: 'GET',
        path: '/assistant/conversations?user=user%3Adefault%2Foctocat',
        body: undefined,
      },
      {
        method: 'GET',
        path: '/assistant/conversations/c-1?user=user%3Adefault%2Foctocat',
        body: undefined,
      },
      {
        method: 'DELETE',
        path: '/assistant/conversations/c-1?user=user%3Adefault%2Foctocat',
        body: undefined,
      },
    ]);
    expect((await request(a).get('/conversations/..%2Fx')).status).toBe(400);
  });

  it('guests have no history', async () => {
    const { calls, client } = engine(() => []);
    const a = await app(client, 'user:development/guest');
    expect((await request(a).get('/conversations')).body).toEqual([]);
    expect((await request(a).get('/conversations/c-1')).status).toBe(404);
    expect((await request(a).delete('/conversations/c-1')).status).toBe(404);
    expect(calls).toEqual([]);
  });
});
