import { createFrontendPlugin, PageBlueprint } from '@backstage/frontend-plugin-api';
import { EntityContentBlueprint } from '@backstage/plugin-catalog-react/alpha';
import FactoryIcon from '@material-ui/icons/AccountTree';

import { rootRouteRef } from './routes';

/** The Agent Factory page: ask the Super Agent, approve plans, see decisions and answers. */
export const page = PageBlueprint.make({
  params: {
    path: '/agent-factory',
    title: 'Agent Factory',
    icon: <FactoryIcon />,
    routeRef: rootRouteRef,
    loader: () => import('./components/AgentFactoryPage').then(m => <m.AgentFactoryPage />),
  },
});

/** An "Agent Factory" tab on catalog entries for Agent Factory agents. */
export const entityContent = EntityContentBlueprint.make({
  params: {
    path: 'agent-factory',
    title: 'Agent Factory',
    filter: entity => !!entity.metadata.annotations?.['agent-factory/agent-id'],
    loader: () => import('./components/EntityAgentContent').then(m => <m.EntityAgentContent />),
  },
});

export const agentFactoryPlugin = createFrontendPlugin({
  pluginId: 'agent-factory',
  extensions: [page, entityContent],
  routes: { root: rootRouteRef },
});
