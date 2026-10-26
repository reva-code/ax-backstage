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
import { AgentFactoryClient } from './AgentFactoryClient';

const TASK_ID = /^tsk_[a-zA-Z0-9]{1,40}$/;
const TASK_ACTIONS = ['approve', 'reject', 'cancel', 'rerun'] as const;
const STATUSES = [
  'pending', 'analyzing', 'matching', 'awaiting_approval', 'planning', 'running',
  'completed', 'failed', 'rejected', 'cancelled', 'blocked',
];

/** One entry in the "who did what" trail shown on the Agent Factory page. */
export type AuditEntry = {
  at: string;
  user: string;
  action: string;
  target: string;
  ok: boolean;
  detail?: string;
};

const taskSchema = z.object({
  requirement: z.string().trim().min(3).max(4000),
  requireApproval: z.boolean().default(true),
});
const actionSchema = z.object({ comment: z.string().max(1000).optional() });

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
  client: AgentFactoryClient;
}): Promise<express.Router> {
  const router = Router();
  router.use(express.json());
  const trail: AuditEntry[] = [];

  /** Run `fn` as the signed-in user, recording it in Backstage's auditor and the page's trail. */
  async function audited<T>(
    req: express.Request,
    eventId: string,
    target: string,
    fn: () => Promise<T>,
    meta: Record<string, any> = {},
  ): Promise<T> {
    const credentials = await httpAuth.credentials(req, { allow: ['user'] });
    const user = userOf(credentials);
    const event = await auditor.createEvent({ eventId, request: req, severityLevel: 'medium', meta: { target, ...meta } });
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

  // Recent tasks (newest first).
  router.get('/tasks', async (req, res) => {
    await httpAuth.credentials(req, { allow: ['user'] });
    const status = typeof req.query.status === 'string' && STATUSES.includes(req.query.status) ? req.query.status : undefined;
    res.json(await client.listTasks(status));
  });

  // One task: analysis, reuse/create decisions, plan, steps, messages, output.
  router.get('/tasks/:id', async (req, res) => {
    await httpAuth.credentials(req, { allow: ['user'] });
    if (!TASK_ID.test(req.params.id)) throw new InputError('invalid task id');
    res.json(await client.getTask(req.params.id));
  });

  // Where the task's Langfuse trace is (if Agent Factory has tracing on).
  router.get('/tasks/:id/trace', async (req, res) => {
    await httpAuth.credentials(req, { allow: ['user'] });
    if (!TASK_ID.test(req.params.id)) throw new InputError('invalid task id');
    res.json(await client.getTrace(req.params.id));
  });

  // Ask the Super Agent. Used by the page and by the af:run-task scaffolder
  // action (which calls on behalf of the user who ran the template).
  router.post('/tasks', async (req, res) => {
    const parsed = taskSchema.safeParse(req.body);
    if (!parsed.success) throw new InputError(parsed.error.toString());
    const { requirement, requireApproval } = parsed.data;
    const task = await audited(
      req,
      'submit-task',
      requirement.length > 60 ? `${requirement.slice(0, 57)}…` : requirement,
      () => client.createTask(requirement, requireApproval),
      { requireApproval },
    );
    res.status(202).json(task);
  });

  router.post('/tasks/:id/:action', async (req, res) => {
    const { id, action } = req.params;
    if (!TASK_ID.test(id) || !(TASK_ACTIONS as readonly string[]).includes(action)) {
      throw new InputError('unknown task or action');
    }
    const parsed = actionSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new InputError(parsed.error.toString());
    const eventId = action === 'approve' ? 'approve-plan' : action === 'reject' ? 'reject-plan' : `task-${action}`;
    res.json(await audited(req, eventId, id, () => client.taskAction(id, action, parsed.data.comment)));
  });

  // The agent registry and the settings that matter for display.
  router.get('/agents', async (req, res) => {
    await httpAuth.credentials(req, { allow: ['user', 'service'] });
    res.json(await client.listAgents());
  });
  router.get('/settings', async (req, res) => {
    await httpAuth.credentials(req, { allow: ['user'] });
    const s = await client.getSettings();
    res.json({
      defaultModel: s.default_model,
      orchestratorModel: s.orchestrator_model,
      matchThreshold: s.match_threshold,
      requireApprovalDefault: s.require_approval_default,
    });
  });

  router.get('/audit', async (req, res) => {
    await httpAuth.credentials(req, { allow: ['user'] });
    res.json({ entries: [...trail].reverse() });
  });

  return router;
}
