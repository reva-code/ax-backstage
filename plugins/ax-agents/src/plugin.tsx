import {
  createFrontendPlugin,
  PageBlueprint,
} from '@backstage/frontend-plugin-api';
import { EntityContentBlueprint } from '@backstage/plugin-catalog-react/alpha';
import SmartToyIcon from '@material-ui/icons/Memory';

import { rootRouteRef } from './routes';

const AX_REPO_ANNOTATION = 'ax-agents/repo';

/** The AI Agents page: cluster, agents, results and audit trail. */
export const page = PageBlueprint.make({
  params: {
    path: '/ax-agents',
    title: 'AI Agents',
    icon: <SmartToyIcon />,
    routeRef: rootRouteRef,
    loader: () => import('./components/AgentsPage').then(m => <m.AgentsPage />),
  },
});

/** An "AI Agents" tab on catalog entities that carry the ax-agents/repo annotation. */
export const entityContent = EntityContentBlueprint.make({
  params: {
    path: 'ai-agents',
    title: 'AI Agents',
    filter: entity => !!entity.metadata.annotations?.[AX_REPO_ANNOTATION],
    loader: () =>
      import('./components/EntityAgentsContent').then(m => <m.EntityAgentsContent />),
  },
});

export const axAgentsPlugin = createFrontendPlugin({
  pluginId: 'ax-agents',
  extensions: [page, entityContent],
  routes: {
    root: rootRouteRef,
  },
});
