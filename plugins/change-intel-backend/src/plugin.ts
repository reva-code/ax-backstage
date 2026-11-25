import { coreServices, createBackendPlugin } from '@backstage/backend-plugin-api';
import { createRouter } from './router';
import { ChangeIntelClient } from './client';

/**
 * Backend for Change Intelligence. Requires a signed-in Backstage user, validates input, records
 * every state-changing action with the auditor (approvals are attributed to the signed-in user),
 * then calls the Change Intelligence service.
 *
 * @public
 */
export const changeIntelPlugin = createBackendPlugin({
  pluginId: 'change-intel',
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
        const url = config.getOptionalString('changeIntel.serviceUrl') ?? 'http://localhost:8790';
        const token = config.getOptionalString('changeIntel.serviceToken');
        logger.info(`Change Intelligence: using service at ${url}`);
        httpRouter.use(
          await createRouter({ httpAuth, logger, auditor, client: new ChangeIntelClient(url.replace(/\/$/, ''), token) }),
        );
        httpRouter.addAuthPolicy({ path: '/health', allow: 'unauthenticated' });
      },
    });
  },
});
