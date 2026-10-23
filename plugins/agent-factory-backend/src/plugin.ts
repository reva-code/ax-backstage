import { coreServices, createBackendPlugin } from '@backstage/backend-plugin-api';
import { createRouter } from './router';
import { AgentFactoryClient } from './AgentFactoryClient';

/**
 * Backend for the Agent Factory plugin. Requires a signed-in user, records an
 * audit event for every task submitted, approved, rejected or cancelled, and
 * forwards requests to the Agent Factory API (agentFactory.baseUrl).
 *
 * @public
 */
export const agentFactoryPlugin = createBackendPlugin({
  pluginId: 'agent-factory',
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
        const baseUrl = config.getOptionalString('agentFactory.baseUrl') ?? 'http://localhost:8000';
        logger.info(`Agent Factory: using API at ${baseUrl}`);
        httpRouter.use(
          await createRouter({
            httpAuth,
            logger,
            auditor,
            client: new AgentFactoryClient(baseUrl.replace(/\/$/, '')),
          }),
        );
        httpRouter.addAuthPolicy({ path: '/health', allow: 'unauthenticated' });
      },
    });
  },
});
