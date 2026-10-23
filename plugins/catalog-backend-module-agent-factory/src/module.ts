import { coreServices, createBackendModule } from '@backstage/backend-plugin-api';
import { catalogProcessingExtensionPoint } from '@backstage/plugin-catalog-node';
import { AgentFactoryEntityProvider } from './AgentFactoryEntityProvider';

/**
 * Adds Agent Factory's agents and skills to the catalog, refreshed every minute.
 */
export const catalogModuleAgentFactory = createBackendModule({
  pluginId: 'catalog',
  moduleId: 'agent-factory',
  register(reg) {
    reg.registerInit({
      deps: {
        catalog: catalogProcessingExtensionPoint,
        config: coreServices.rootConfig,
        logger: coreServices.logger,
        scheduler: coreServices.scheduler,
      },
      async init({ catalog, config, logger, scheduler }) {
        const baseUrl = (config.getOptionalString('agentFactory.baseUrl') ?? 'http://localhost:8000').replace(/\/$/, '');
        const uiUrl = (config.getOptionalString('agentFactory.uiUrl') ?? 'http://localhost:5173').replace(/\/$/, '');
        const provider = new AgentFactoryEntityProvider(baseUrl, uiUrl, logger);
        catalog.addEntityProvider(provider);
        await scheduler.scheduleTask({
          id: 'agent-factory-catalog-refresh',
          frequency: { minutes: 1 },
          timeout: { minutes: 1 },
          initialDelay: { seconds: 10 },
          fn: () => provider.refresh(),
        });
      },
    });
  },
});
