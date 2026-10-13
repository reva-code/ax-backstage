import {
  AuditorService,
  BackstageCredentials,
  HttpAuthService,
  LoggerService,
} from '@backstage/backend-plugin-api';
import { InputError } from '@backstage/errors';
import { z } from 'zod/v3';
import express from 'express';
import Router from 'express-promise-router';
import { AxControlClient } from './AxControlClient';

const ROLES = ['coder', 'tester', 'docs'] as const;
const ACTIONS = ['pause', 'suspend', 'resume', 'dismiss', 'approve'] as const;
const NAME = /^[a-z0-9-]{1,80}$/;

/** One entry in the "who did what" trail shown on the AI Agents page. */
export type AuditEntry = {
  at: string;
  user: string;
  action: string;
  target: string;
  ok: boolean;
  detail?: string;
};

const runSchema = z.object({
  tasks: z
    .array(
      z.object({
        prompt: z.string().trim().min(1).max(2000),
        role: z.enum(ROLES).default('coder'),
      }),
    )
    .min(1)
    .max(60),
  simulate: z.boolean().default(true),
  push: z.boolean().optional(),
});

const actionSchema = z.object({
  node: z.string().regex(NAME).optional(),
});

function userOf(credentials: BackstageCredentials): string {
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
  client: AxControlClient;
}): Promise<express.Router> {
  const router = Router();
  router.use(express.json());

  const trail: AuditEntry[] = [];

  /** Run `fn` as `user`, recording it in Backstage's auditor and the page's trail. */
  async function audited<T>(
    req: express.Request,
    eventId: string,
    target: string,
    fn: () => Promise<T>,
    meta: Record<string, any> = {},
  ): Promise<T> {
    const credentials = await httpAuth.credentials(req, { allow: ['user'] });
    const user = userOf(credentials);
    const event = await auditor.createEvent({
      eventId,
      request: req,
      severityLevel: 'medium',
      meta: { target, ...meta },
    });
    const entry: AuditEntry = { at: new Date().toISOString(), user, action: eventId, target, ok: true };
    try {
      const result = await fn();
      await event.success();
      return result;
    } catch (error) {
      entry.ok = false;
      entry.detail = (error as Error).message;
      await event.fail({ error: error as Error });
      throw error;
    } finally {
      trail.push(entry);
      trail.splice(0, Math.max(0, trail.length - 200));
      logger.info(`${user} ${eventId} ${target} ${entry.ok ? 'ok' : `failed: ${entry.detail}`}`);
    }
  }

  router.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  // Live view: nodes, pods, agents, events and utilization, as the scheduler sees them.
  router.get('/state', async (req, res) => {
    await httpAuth.credentials(req, { allow: ['user'] });
    res.json(await client.getState());
  });

  // The preloaded task list, per role.
  router.get('/tasks', async (req, res) => {
    await httpAuth.credentials(req, { allow: ['user', 'service'] });
    res.json(await client.getTasks());
  });

  // Who did what through Backstage, newest first.
  router.get('/audit', async (req, res) => {
    await httpAuth.credentials(req, { allow: ['user'] });
    res.json({ entries: [...trail].reverse() });
  });

  // Start one agent per task. Used by the page and by the ax:run-agents
  // scaffolder action (which calls on behalf of the user who ran the template).
  router.post('/runs', async (req, res) => {
    const parsed = runSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new InputError(parsed.error.toString());
    }
    const { tasks, simulate, push } = parsed.data;
    const result = await audited(
      req,
      'run-agents',
      `${tasks.length} task(s)`,
      () => client.runBatch({ tasks, simulate, ...(push === undefined ? {} : { push }) }),
      { simulate, push: push ?? null, roles: tasks.map(t => t.role) },
    );
    res.status(202).json(result);
  });

  router.post('/agents/:name/:action', async (req, res) => {
    const { name, action } = req.params;
    if (!NAME.test(name) || !(ACTIONS as readonly string[]).includes(action)) {
      throw new InputError('unknown agent or action');
    }
    const parsed = actionSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      throw new InputError(parsed.error.toString());
    }
    const node = parsed.data.node;
    const result = await audited(
      req,
      `agent-${action}`,
      node ? `${name} → ${node}` : name,
      () => client.agentAction(name, action, node),
    );
    res.status(action === 'approve' ? 200 : 202).json(result);
  });

  router.post('/approve-all', async (req, res) => {
    res.json(await audited(req, 'approve-all', 'all waiting agents', () => client.approveAll()));
  });

  router.post('/clear', async (req, res) => {
    res.json(await audited(req, 'clear-finished', 'finished agents', () => client.clearFinished()));
  });

  return router;
}
