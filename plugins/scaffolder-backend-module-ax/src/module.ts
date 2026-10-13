import { coreServices, createBackendModule } from '@backstage/backend-plugin-api';
import { scaffolderActionsExtensionPoint } from '@backstage/plugin-scaffolder-node';
import { createRunAgentsAction } from './actions/runAgents';

/**
 * Registers the `ax:run-agents` action with the scaffolder.
 */
export const scaffolderModule = createBackendModule({
  moduleId: 'ax',
  pluginId: 'scaffolder',
  register({ registerInit }) {
    registerInit({
      deps: {
        scaffolderActions: scaffolderActionsExtensionPoint,
        discovery: coreServices.discovery,
        auth: coreServices.auth,
      },
      async init({ scaffolderActions, discovery, auth }) {
        scaffolderActions.addActions(createRunAgentsAction({ discovery, auth }));
      },
    });
  },
});
