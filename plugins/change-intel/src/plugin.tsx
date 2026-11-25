import { createFrontendPlugin, PageBlueprint } from '@backstage/frontend-plugin-api';
import { EntityContentBlueprint } from '@backstage/plugin-catalog-react/alpha';
import AccountTreeIcon from '@material-ui/icons/AccountTree';
import { rootRouteRef } from './routes';

export const CHANGE_INTEL_MODULE_ANNOTATION = 'change-intel/module';

/** Change Intelligence: repository graph, ticket impact analysis, plans, tests and approvals. */
export const page = PageBlueprint.make({
  params: {
    path: '/change-intel',
    title: 'Change Intelligence',
    icon: <AccountTreeIcon />,
    routeRef: rootRouteRef,
    loader: () => import('./components/ChangeIntelPage').then(m => <m.ChangeIntelPage />),
  },
});

/** "Change Intelligence" tab on catalog components that map to a repository module. */
export const entityContent = EntityContentBlueprint.make({
  params: {
    path: 'change-intel',
    title: 'Change Intelligence',
    filter: entity => !!entity.metadata.annotations?.[CHANGE_INTEL_MODULE_ANNOTATION],
    loader: () => import('./components/EntityContent').then(m => <m.EntityChangeIntelContent />),
  },
});

export const changeIntelPlugin = createFrontendPlugin({
  pluginId: 'change-intel',
  extensions: [page, entityContent],
  routes: { root: rootRouteRef },
});
