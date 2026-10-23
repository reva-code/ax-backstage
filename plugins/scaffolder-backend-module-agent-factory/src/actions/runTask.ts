import { AuthService, DiscoveryService } from '@backstage/backend-plugin-api';
import { createTemplateAction } from '@backstage/plugin-scaffolder-node';

/**
 * Creates the `agent-factory:run-task` action: hand a requirement to Agent
 * Factory's Super Agent, on behalf of the user who ran the template, so the
 * request is audited under their name.
 *
 * @public
 */
export function createRunTaskAction(options: { discovery: DiscoveryService; auth: AuthService }) {
  const { discovery, auth } = options;
  return createTemplateAction({
    id: 'agent-factory:run-task',
    description:
      "Gives a requirement to Agent Factory's Super Agent, which reuses or creates specialist agents, plans the work and runs them as a team.",
    schema: {
      input: {
        requirement: z => z.string().min(3).max(4000).describe('What you need done, in plain language'),
        requireApproval: z =>
          z.boolean().default(true).describe('Stop and wait for approval of the plan before any agent runs'),
      },
      output: {
        taskId: z => z.string().describe('Agent Factory task id'),
        status: z => z.string().describe('Task status right after submission'),
      },
    },
    async handler(ctx) {
      const { requirement, requireApproval } = ctx.input;
      ctx.logger.info(`Asking the Super Agent: ${requirement.slice(0, 120)}`);
      if (ctx.isDryRun) {
        ctx.output('taskId', 'dry-run');
        ctx.output('status', 'dry-run');
        return;
      }
      const baseUrl = await discovery.getBaseUrl('agent-factory');
      const { token } = await auth.getPluginRequestToken({
        onBehalfOf: await ctx.getInitiatorCredentials(),
        targetPluginId: 'agent-factory',
      });
      const res = await fetch(`${baseUrl}/tasks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ requirement, requireApproval }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(`Agent Factory refused the task (${res.status}): ${data?.error?.message ?? 'unknown error'}`);
      }
      ctx.logger.info(`Task ${data.id} started (${data.status})${requireApproval ? '; it will wait for plan approval' : ''}`);
      ctx.output('taskId', data.id);
      ctx.output('status', data.status);
    },
  });
}
