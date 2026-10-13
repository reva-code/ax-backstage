import {
  coreServices,
  createBackendPlugin,
} from '@backstage/backend-plugin-api';
import { createRouter } from './router';
import { AxControlClient } from './AxControlClient';

/**
 * Backend for the AI Agents plugin. It signs every request to a Backstage
 * user, records an audit event for each action, and forwards the request to
 * the AX Agent Control server (axAgents.serverUrl, default localhost:8787).
 *
 * @public
 */
export const axAgentsPlugin = createBackendPlugin({
  pluginId: 'ax-agents',
  register(env) {
    env.registerInit({
      deps: {
        httpAuth: coreServices.httpAuth,
        httpRouter: coreServices.httpRouter,
        logger: coreServices.logger,
        auditor: coreServices.auditor,
        config: coreServices.rootConfig,
      },
      async init({ httpAuth, httpRouter, logger, auditor, config }) {
        const serverUrl =
          config.getOptionalString('axAgents.serverUrl') ?? 'http://localhost:8787';
        logger.info(`AI Agents: using AX Agent Control server at ${serverUrl}`);
        httpRouter.use(
          await createRouter({
            httpAuth,
            logger,
            auditor,
            client: new AxControlClient(serverUrl.replace(/\/$/, '')),
          }),
        );
        httpRouter.addAuthPolicy({ path: '/health', allow: 'unauthenticated' });
      },
    });
  },
});
