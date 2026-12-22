import { createFrontendPlugin, PageBlueprint } from '@backstage/frontend-plugin-api';
import QuestionAnswerIcon from '@material-ui/icons/QuestionAnswer';
import { rootRouteRef } from './routes';

/** "AI Assistant" in the left panel: ask about the code, ticket runs, the catalog and TechDocs; answers link to their sources. */
export const page = PageBlueprint.make({
  params: {
    path: '/ai-assistant',
    title: 'AI Assistant',
    icon: <QuestionAnswerIcon />,
    routeRef: rootRouteRef,
    loader: () => import('./components/AiAssistantPage').then(m => <m.AiAssistantPage />),
  },
});

export const aiAssistantPlugin = createFrontendPlugin({
  pluginId: 'ai-assistant',
  extensions: [page],
  routes: { root: rootRouteRef },
});
