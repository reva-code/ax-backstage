import { AuditorService, BackstageCredentials, HttpAuthService, LoggerService } from '@backstage/backend-plugin-api';
import { InputError, NotFoundError } from '@backstage/errors';
import { z } from 'zod/v3';
import express from 'express';
import Router from 'express-promise-router';
import { ChangeIntelClient } from './client';
import { GitHubClient } from './github';
import { RepoAccess } from './access';

const RUN_ID = /^[a-f0-9]{6,32}$/;
const NODE_ID = /^[\w:./#(),<>\-$ {}*@[\]]{1,400}$/;
const GH_NAME = /^[A-Za-z0-9_.-]{1,100}$/;
const MODULE = /^[a-z0-9][a-z0-9-]{0,80}$/;
const CHANGES = ['modify', 'behavior', 'signature', 'add', 'remove', 'schema'] as const;

const impactSchema = z.object({
  seeds: z.array(z.object({ node_id: z.string().regex(NODE_ID), change: z.enum(CHANGES).default('modify') })).min(1).max(20),
});
const decisionSchema = z.object({
  gate: z.enum(['analysis', 'implementation']).default('analysis'),
  decision: z.enum(['approved', 'rejected']),
  comment: z.string().max(2000).optional(),
  postToTicket: z.boolean().default(false),
});
const baselineSchema = z.object({ modules: z.array(z.string().regex(MODULE)).min(1).max(12) });
const indexSchema = z.object({ forceFull: z.boolean().default(false) });

export function userOf(credentials: BackstageCredentials): string {
  const p = credentials.principal as any;
  return p.userEntityRef ?? p.subject ?? 'unknown';
}

function q(params: Record<string, unknown>): string {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') s.set(k, String(v));
  const out = s.toString();
  return out ? `?${out}` : '';
}

export async function createRouter({
  httpAuth,
  logger,
  auditor,
  client,
  github,
  access,
}: {
  httpAuth: HttpAuthService;
  logger: LoggerService;
  auditor: AuditorService;
  client: ChangeIntelClient;
  github?: GitHubClient;
  access?: RepoAccess;
}): Promise<express.Router> {
  const router = Router();
  router.use(express.json({ limit: '256kb' }));

  const user = async (req: express.Request) => userOf(await httpAuth.credentials(req, { allow: ['user'] }));

  async function audited<T>(req: express.Request, eventId: string, target: string, fn: (actor: string) => Promise<T>, meta = {}) {
    const actor = await user(req);
    // only people with write access to the repository the changes go to (when changeIntel.accessRepo is set)
    if (access) {
      try {
        await access.require(actor);
      } catch (e) {
        logger.warn(`${actor} ${eventId} ${target} refused: ${(e as Error).message}`);
        throw e;
      }
    }
    const event = await auditor.createEvent({ eventId, request: req, severityLevel: 'medium', meta: { target, ...meta } });
    try {
      const out = await fn(actor);
      await event.success();
      logger.info(`${actor} ${eventId} ${target} ok`);
      return out;
    } catch (e) {
      await event.fail({ error: e as Error });
      logger.warn(`${actor} ${eventId} ${target} failed: ${(e as Error).message}`);
      throw e;
    }
  }

  const param = (v: string, re: RegExp, name: string) => {
    if (!re.test(v)) throw new InputError(`invalid ${name}`);
    return encodeURIComponent(v);
  };

  router.get('/health', async (_req, res) => {
    try {
      res.json({ status: 'ok', service: await client.call('GET', '/health') });
    } catch (e) {
      res.json({ status: 'degraded', error: (e as Error).message });
    }
  });

  // who the signed-in user is and whether they may act (start runs, approve, implement, open pull requests)
  router.get('/me', async (req, res) => {
    const actor = await user(req);
    res.json(access ? await access.of(actor) : {
      user: actor, githubLogin: RepoAccess.githubLogin(actor), repo: null, permission: null, canAct: true, enforced: false,
      reason: 'Access is not restricted (changeIntel.accessRepo is not set).',
    });
  });

  // ── reads ───────────────────────────────────────────────────────────
  router.get('/repo', async (req, res) => { await user(req); res.json(await client.call('GET', '/repo')); });
  router.get('/graph/search', async (req, res) => {
    await user(req);
    const qs = String(req.query.q ?? '').slice(0, 200);
    if (!qs) throw new InputError('q is required');
    res.json(await client.call('GET', `/graph/search${q({ q: qs, kinds: req.query.kinds, limit: req.query.limit })}`));
  });
  router.get('/graph/node', async (req, res) => {
    await user(req);
    const id = String(req.query.id ?? '');
    if (!NODE_ID.test(id)) throw new InputError('invalid node id');
    res.json(await client.call('GET', `/graph/node${q({ id })}`));
  });
  router.get('/graph/neighborhood', async (req, res) => {
    await user(req);
    const id = String(req.query.id ?? '');
    if (!NODE_ID.test(id)) throw new InputError('invalid node id');
    res.json(await client.call('GET', `/graph/neighborhood${q({ id })}`));
  });
  router.get('/tickets', async (req, res) => { await user(req); res.json(await client.call('GET', '/tickets')); });
  router.get('/tickets/:id', async (req, res) => {
    await user(req);
    res.json(await client.call('GET', `/tickets/${param(req.params.id, /^\d{1,9}$/, 'ticket id')}`));
  });
  router.get('/runs', async (req, res) => { await user(req); res.json(await client.call('GET', '/runs')); });
  router.get('/runs/:id', async (req, res) => {
    await user(req);
    res.json(await client.call('GET', `/runs/${param(req.params.id, RUN_ID, 'run id')}`));
  });
  router.get('/runs/:id/graph', async (req, res) => {
    await user(req);
    res.json(await client.call('GET', `/runs/${param(req.params.id, RUN_ID, 'run id')}/graph`));
  });
  router.get('/runs/:id/events', async (req, res) => {
    await user(req);
    const after = Number(req.query.after ?? 0) || 0;
    res.json(await client.call('GET', `/runs/${param(req.params.id, RUN_ID, 'run id')}/events${q({ after })}`));
  });
  router.get('/tests/baselines', async (req, res) => { await user(req); res.json(await client.call('GET', '/tests/baselines')); });
  // cost and traces come from Langfuse (it does the adding up); the engine only relays them
  router.get('/langfuse/overview', async (req, res) => { await user(req); res.json(await client.call('GET', '/langfuse/overview')); });
  router.get('/langfuse/tickets/:id', async (req, res) => {
    await user(req);
    const run = req.query.run ? param(String(req.query.run), RUN_ID, 'run id') : undefined;
    res.json(await client.call('GET', `/langfuse/sessions/${param(req.params.id, /^\d{1,9}$/, 'ticket id')}${q({ run_id: run })}`));
  });
  router.get('/insights', async (req, res) => {
    await user(req);
    const tickets = param(String(req.query.tickets ?? '14,15'), /^\d{1,9}(,\d{1,9}){0,9}$/, 'tickets');
    res.json(await client.call('GET', `/insights?tickets=${tickets}`));  // param() validated and encoded it
  });
  // models and per-run budgets are set in the LiteLLM Admin UI; the engine relays what LiteLLM says
  router.get('/llm-gateway', async (req, res) => { await user(req); res.json(await client.call('GET', '/llm-gateway')); });
  // where the Grafana dashboards are (links only; Grafana reads the engine and LiteLLM itself)
  router.get('/dashboards', async (req, res) => { await user(req); res.json(await client.call('GET', '/dashboards')); });
  // the read-only MCP server for developers' Claude Code: its tools, how to connect, and its usage (from Langfuse)
  router.get('/mcp', async (req, res) => { await user(req); res.json(await client.call('GET', '/mcp')); });
  router.get('/runs/:id/budget', async (req, res) => {
    await user(req);
    res.json(await client.call('GET', `/runs/${param(req.params.id, RUN_ID, 'run id')}/budget`));
  });
  router.get('/langfuse/traces/:id', async (req, res) => {
    await user(req);
    res.json(await client.call('GET', `/langfuse/traces/${param(req.params.id, /^[0-9a-f]{32}$/, 'trace id')}`));
  });

  // live GitHub facts for a repository's catalog page; only the repositories in changeIntel.githubRepos
  router.get('/github/repos/:owner/:repo', async (req, res) => {
    await user(req);
    if (!github) throw new NotFoundError('GitHub is not configured');
    const slug = `${param(req.params.owner, GH_NAME, 'owner')}/${param(req.params.repo, GH_NAME, 'repository')}`;
    res.json(await github.summary(slug));
  });

  // ── queries & actions ───────────────────────────────────────────────
  router.post('/impact', async (req, res) => {
    await user(req);
    const parsed = impactSchema.safeParse(req.body);
    if (!parsed.success) throw new InputError(parsed.error.toString());
    res.json(await client.call('POST', '/impact', parsed.data));
  });
  router.post('/tickets/:id/runs', async (req, res) => {
    const id = param(req.params.id, /^\d{1,9}$/, 'ticket id');
    const fresh = req.body?.fresh === true;
    // what this run may spend in LiteLLM; the engine checks it against its maximum (CI_MAX_RUN_BUDGET_USD)
    const budget = req.body?.budget_usd;
    if (budget !== undefined && (typeof budget !== 'number' || !Number.isFinite(budget) || budget <= 0)) {
      throw new InputError('budget_usd must be a positive number');
    }
    res.status(202).json(await audited(req, 'change-intel-analyze', `work item ${id}`,
      () => client.call('POST', `/tickets/${id}/runs${q({ fresh: fresh ? 'true' : undefined, budget_usd: budget })}`),
      { fresh, budget_usd: budget ?? null }));
  });
  router.post('/runs/:id/decision', async (req, res) => {
    const id = param(req.params.id, RUN_ID, 'run id');
    const parsed = decisionSchema.safeParse(req.body);
    if (!parsed.success) throw new InputError(parsed.error.toString());
    const { gate, decision, comment, postToTicket } = parsed.data;
    res.json(
      await audited(
        req,
        'change-intel-decision',
        `run ${id} ${gate}`,
        actor => client.call('POST', `/runs/${id}/decision`, { gate, decision, comment, actor, post_to_ticket: postToTicket }),
        { decision, postToTicket },
      ),
    );
  });
  // Phase 2: start implementing an approved plan. Attributed to the signed-in user.
  router.post('/runs/:id/implement', async (req, res) => {
    const id = param(req.params.id, RUN_ID, 'run id');
    res.status(202).json(await audited(req, 'change-intel-implement', `run ${id}`,
      actor => client.call('POST', `/runs/${id}/implement`, { actor })));
  });

  const continueSchema = z.object({ instructions: z.string().trim().min(1).max(2000) });
  router.post('/runs/:id/continue', async (req, res) => {
    const id = param(req.params.id, RUN_ID, 'run id');
    const parsed = continueSchema.safeParse(req.body);
    if (!parsed.success) throw new InputError(parsed.error.toString());
    res.status(202).json(await audited(req, 'change-intel-follow-up', `run ${id}`,
      actor => client.call('POST', `/runs/${id}/continue`, { actor, instructions: parsed.data.instructions })));
  });

  const answersSchema = z.object({ answers: z.record(z.string().regex(/^[A-Za-z0-9_-]{1,20}$/), z.string().trim().min(1).max(1000)) });
  router.post('/runs/:id/answers', async (req, res) => {
    const id = param(req.params.id, RUN_ID, 'run id');
    const parsed = answersSchema.safeParse(req.body);
    if (!parsed.success) throw new InputError(parsed.error.toString());
    res.status(202).json(await audited(req, 'change-intel-answers', `run ${id}`,
      actor => client.call('POST', `/runs/${id}/answers`, { answers: parsed.data.answers, actor })));
  });

  router.post('/runs/:id/resume', async (req, res) => {
    const id = param(req.params.id, RUN_ID, 'run id');
    res.status(202).json(await audited(req, 'change-intel-resume', `run ${id}`,
      actor => client.call('POST', `/runs/${id}/resume`, { actor })));
  });

  router.post('/runs/:id/recheck', async (req, res) => {
    const id = param(req.params.id, RUN_ID, 'run id');
    res.json(await audited(req, 'change-intel-recheck', `run ${id}`,
      actor => client.call('POST', `/runs/${id}/recheck`, { actor })));
  });

  router.post('/runs/:id/pull-request', async (req, res) => {
    const id = param(req.params.id, RUN_ID, 'run id');
    res.status(201).json(await audited(req, 'change-intel-pull-request', `run ${id}`,
      actor => client.call('POST', `/runs/${id}/pull-request`, { actor })));
  });

  router.post('/index', async (req, res) => {
    const parsed = indexSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new InputError(parsed.error.toString());
    res.json(await audited(req, 'change-intel-index', 'repository', () =>
      client.call('POST', '/index', { force_full: parsed.data.forceFull, sync: true })));
  });
  router.post('/tests/baselines', async (req, res) => {
    const parsed = baselineSchema.safeParse(req.body);
    if (!parsed.success) throw new InputError(parsed.error.toString());
    res.status(202).json(await audited(req, 'change-intel-baseline', parsed.data.modules.join(','), () =>
      client.call('POST', '/tests/baselines', parsed.data)));
  });

  return router;
}
