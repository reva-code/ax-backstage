import { coreServices, createBackendModule } from '@backstage/backend-plugin-api';
import { scaffolderActionsExtensionPoint } from '@backstage/plugin-scaffolder-node';
import { createRunTaskAction } from './actions/runTask';

/**
 * Registers the `agent-factory:run-task` action with the scaffolder.
 */
export const scaffolderModule = createBackendModule({
  moduleId: 'agent-factory',
  pluginId: 'scaffolder',
  register({ registerInit }) {
    registerInit({
      deps: {
        scaffolderActions: scaffolderActionsExtensionPoint,
        discovery: coreServices.discovery,
        auth: coreServices.auth,
      },
      async init({ scaffolderActions, discovery, auth }) {
        scaffolderActions.addActions(createRunTaskAction({ discovery, auth }));
      },
    });
  },
});
