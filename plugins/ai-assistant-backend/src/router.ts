import {
  AuditorService,
  BackstageCredentials,
  HttpAuthService,
  LoggerService,
} from '@backstage/backend-plugin-api';
import {
  ConflictError,
  InputError,
  NotAllowedError,
  NotFoundError,
  ServiceUnavailableError,
} from '@backstage/errors';
import { z } from 'zod/v3';
import express from 'express';
import Router from 'express-promise-router';

/** Thin client for the engine; errors keep the engine's message. */
export class EngineClient {
  constructor(
    private readonly baseUrl: string,
    private readonly token?: string,
  ) {}

  async call<T = unknown>(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    body?: unknown,
  ): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(this.token ? { 'x-ci-token': this.token } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(200_000),
      });
    } catch (e) {
      throw new ServiceUnavailableError(
        `The Change Intelligence engine is not reachable at ${this.baseUrl}: ${
          (e as Error).message
        }`,
      );
    }
    const text = await res.text();
    let data: any = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { detail: text.slice(0, 300) };
    }
    if (!res.ok) {
      const msg =
        typeof data?.detail === 'string'
          ? data.detail
          : JSON.stringify(data?.detail ?? data);
      if (res.status === 400 || res.status === 422) throw new InputError(msg);
      if (res.status === 404) throw new NotFoundError(msg);
      if (res.status === 503) throw new ServiceUnavailableError(msg);
      throw new Error(
        `AI Assistant ${method} ${path} failed (${res.status}): ${msg}`,
      );
    }
    return data as T;
  }
}

const askSchema = z.object({
  question: z.string().trim().min(1).max(2000),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(8000),
      }),
    )
    .max(20)
    .default([]),
  conversation: z
    .string()
    .regex(/^[a-z0-9-]{1,40}$/)
    .optional(),
});

/** GitHub sign-in makes the user `user:default/<github login>`; guests are `user:development/guest`. */
export function githubLogin(userRef: string): string | null {
  const m = /^user:default\/([A-Za-z0-9-]{1,39})$/i.exec(userRef);
  return m ? m[1] : null;
}

export function userOf(credentials: BackstageCredentials): string {
  const p = credentials.principal as any;
  return p.userEntityRef ?? p.subject ?? 'unknown';
}

export async function createRouter({
  httpAuth,
  logger,
  auditor,
  client,
}: {
  httpAuth: HttpAuthService;
  logger: LoggerService;
  auditor: AuditorService;
  client: EngineClient;
}): Promise<express.Router> {
  const router = Router();
  router.use(express.json({ limit: '200kb' }));
  const busy = new Set<string>(); // one question at a time per person

  const user = async (req: express.Request) =>
    userOf(await httpAuth.credentials(req, { allow: ['user'] }));
  const who = (u: string) => {
    const login = githubLogin(u);
    return login
      ? {
          user: u,
          githubLogin: login,
          canAsk: true,
          reason: `Signed in with GitHub as ${login}.`,
        }
      : {
          user: u,
          githubLogin: null,
          canAsk: false,
          reason:
            'Sign in with GitHub to ask the AI Assistant (guests can not ask).',
        };
  };

  router.get('/me', async (req, res) => {
    res.json(who(await user(req)));
  });

  // History: always the signed-in user's own conversations (the user is never taken from the request)
  const CONV_ID = /^[a-z0-9-]{1,40}$/;
  const convId = (v: string) => {
    if (!CONV_ID.test(v)) throw new InputError('invalid conversation id');
    return v;
  };
  const forUser = (u: string) => `user=${encodeURIComponent(u)}`;

  router.get('/conversations', async (req, res) => {
    const u = await user(req);
    res.json(
      who(u).canAsk
        ? await client.call('GET', `/assistant/conversations?${forUser(u)}`)
        : [],
    );
  });

  router.get('/conversations/:id', async (req, res) => {
    const u = await user(req);
    if (!who(u).canAsk) throw new NotFoundError('no such conversation');
    res.json(
      await client.call(
        'GET',
        `/assistant/conversations/${convId(req.params.id)}?${forUser(u)}`,
      ),
    );
  });

  router.delete('/conversations/:id', async (req, res) => {
    const u = await user(req);
    if (!who(u).canAsk) throw new NotFoundError('no such conversation');
    const id = convId(req.params.id);
    const event = await auditor.createEvent({
      eventId: 'ai-assistant-delete-conversation',
      request: req,
      severityLevel: 'low',
      meta: { id },
    });
    try {
      res.json(
        await client.call(
          'DELETE',
          `/assistant/conversations/${id}?${forUser(u)}`,
        ),
      );
      await event.success();
    } catch (e) {
      await event.fail({ error: e as Error });
      throw e;
    }
  });

  router.get('/status', async (req, res) => {
    await user(req);
    res.json(await client.call('GET', '/semantic/status'));
  });

  router.post('/ask', async (req, res) => {
    const u = await user(req);
    const me = who(u);
    if (!me.canAsk) {
      logger.warn(`${u} ai-assistant-ask refused: not signed in with GitHub`);
      throw new NotAllowedError(me.reason);
    }
    const parsed = askSchema.safeParse(req.body);
    if (!parsed.success)
      throw new InputError(
        parsed.error.issues
          .map(i => `${i.path.join('.')}: ${i.message}`)
          .join('; '),
      );
    if (busy.has(u))
      throw new ConflictError(
        'Your previous question is still being answered.',
      );
    const event = await auditor.createEvent({
      eventId: 'ai-assistant-ask',
      request: req,
      severityLevel: 'low',
      meta: {
        question: parsed.data.question.slice(0, 200),
        followUp: parsed.data.history.length > 0,
      },
    });
    busy.add(u);
    try {
      const out = await client.call<{ id?: string; error?: string | null }>(
        'POST',
        '/assistant/ask',
        {
          question: parsed.data.question,
          history: parsed.data.history,
          conversation: parsed.data.conversation,
          user: u,
        },
      );
      await event.success({ meta: { id: out.id, error: out.error ?? null } });
      res.json(out);
    } catch (e) {
      await event.fail({ error: e as Error });
      throw e;
    } finally {
      busy.delete(u);
    }
  });

  return router;
}
