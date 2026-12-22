import { coreServices, createBackendPlugin } from '@backstage/backend-plugin-api';
import { createRouter, EngineClient } from './router';

/**
 * Backend for the AI Assistant page. Only people signed in with GitHub may ask (guests may not: every question
 * spends from the Claude subscription); each question is recorded with the auditor and answered by the Change
 * Intelligence engine, which searches by meaning, uses read-only tools and returns the answer with its sources.
 *
 * @public
 */
export const aiAssistantPlugin = createBackendPlugin({
  pluginId: 'ai-assistant',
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
        const url = config.getOptionalString('aiAssistant.serviceUrl')
          ?? config.getOptionalString('changeIntel.serviceUrl') ?? 'http://localhost:8790';
        const token = config.getOptionalString('aiAssistant.serviceToken')
          ?? config.getOptionalString('changeIntel.serviceToken');
        logger.info(`AI Assistant: answers from the Change Intelligence engine at ${url}`);
        httpRouter.use(await createRouter({ httpAuth, logger, auditor, client: new EngineClient(url.replace(/\/$/, ''), token) }));
      },
    });
  },
});
