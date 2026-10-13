import { AuthService, DiscoveryService } from '@backstage/backend-plugin-api';
import { createTemplateAction } from '@backstage/plugin-scaffolder-node';

/**
 * Creates the `ax:run-agents` action: start one AI agent per task through the
 * AI Agents backend plugin, on behalf of the user who ran the template, so
 * the run is audited under their name.
 *
 * @public
 */
export function createRunAgentsAction(options: {
  discovery: DiscoveryService;
  auth: AuthService;
}) {
  const { discovery, auth } = options;
  return createTemplateAction({
    id: 'ax:run-agents',
    description:
      'Starts one AI agent per task on Google AX + Agent Substrate. Each agent works in its own sandbox, waits for human review while suspended, and pushes its own branch once approved.',
    schema: {
      input: {
        coderTasks: z =>
          z.array(z.string().min(1).max(2000)).default([]).describe('Tasks for coder agents'),
        testerTasks: z =>
          z.array(z.string().min(1).max(2000)).default([]).describe('Tasks for test-writer agents'),
        docsTasks: z =>
          z.array(z.string().min(1).max(2000)).default([]).describe('Tasks for docs-writer agents'),
        customTasks: z =>
          z
            .array(
              z.object({
                task: z.string().min(1).max(2000).describe('What the agent should do'),
                role: z.enum(['coder', 'tester', 'docs']).default('coder'),
              }),
            )
            .default([])
            .describe('Extra tasks typed in by the user'),
        simulate: z =>
          z
            .boolean()
            .default(true)
            .describe('Use simulated agents (no model, no network); the platform behaviour is real'),
        push: z =>
          z
            .boolean()
            .default(true)
            .describe('Push each approved change to its own branch (Claude agents only)'),
      },
      output: {
        agents: z => z.array(z.string()).describe('Names of the agents started'),
        count: z => z.number().describe('How many agents were started'),
      },
    },
    async handler(ctx) {
      const { simulate, push } = ctx.input;
      const tasks = [
        ...(ctx.input.coderTasks ?? []).map(task => ({ task, role: 'coder' as const })),
        ...(ctx.input.testerTasks ?? []).map(task => ({ task, role: 'tester' as const })),
        ...(ctx.input.docsTasks ?? []).map(task => ({ task, role: 'docs' as const })),
        ...(ctx.input.customTasks ?? []).filter(t => t.task?.trim()),
      ];
      if (!tasks.length) {
        throw new Error('Pick at least one task');
      }
      if (tasks.length > 60) {
        throw new Error('At most 60 tasks per run');
      }
      const baseUrl = await discovery.getBaseUrl('ax-agents');
      const { token } = await auth.getPluginRequestToken({
        onBehalfOf: await ctx.getInitiatorCredentials(),
        targetPluginId: 'ax-agents',
      });

      ctx.logger.info(
        `Starting ${tasks.length} ${simulate ? 'simulated' : 'Claude'} agent(s): ${tasks
          .map(t => t.role)
          .join(', ')}`,
      );
      if (ctx.isDryRun) {
        ctx.output('agents', []);
        ctx.output('count', 0);
        return;
      }

      const res = await fetch(`${baseUrl}/runs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          tasks: tasks.map(t => ({ prompt: t.task, role: t.role })),
          simulate,
          ...(simulate ? {} : { push }),
        }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          `Could not start agents (${res.status}): ${data?.error?.message ?? data?.error ?? 'unknown error'}`,
        );
      }
      const created: string[] = data.created ?? [];
      for (const name of created) {
        ctx.logger.info(`Started ${name}`);
      }
      ctx.output('agents', created);
      ctx.output('count', created.length);
    },
  });
}
