import { createFrontendPlugin, PageBlueprint } from '@backstage/frontend-plugin-api';
import { EntityCardBlueprint, EntityContentBlueprint } from '@backstage/plugin-catalog-react/alpha';
import AccountTreeIcon from '@material-ui/icons/AccountTree';
import { Entity } from '@backstage/catalog-model';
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

/** Repository pages (kind Resource, type repository, with a GitHub slug): live GitHub data. */
const isRepository = (e: Entity) => e.kind.toLowerCase() === 'resource' && e.spec?.type === 'repository';
const hasAnnotation = (e: Entity, key: string) => !!e.metadata.annotations?.[key];

export const repoGitHubCard = EntityCardBlueprint.make({
  name: 'repo-github',
  params: {
    type: 'content',
    filter: e => isRepository(e) && hasAnnotation(e, 'github.com/project-slug'),
    loader: () => import('./components/RepoCards').then(m => <m.GitHubRepoCard />),
  },
});

/** Repository pages that Change Intelligence knows (annotation change-intel/role): graph, runs, engine status. */
export const repoChangeIntelCard = EntityCardBlueprint.make({
  name: 'repo-change-intel',
  params: {
    type: 'content',
    filter: e => isRepository(e) && hasAnnotation(e, 'change-intel/role'),
    loader: () => import('./components/RepoCards').then(m => <m.ChangeIntelRepoCard />),
  },
});

/** Repository pages: the components and other entities built from the repository (they dependsOn it). */
export const repoBuiltFromCard = EntityCardBlueprint.make({
  name: 'repo-built-from',
  params: {
    type: 'content',
    filter: isRepository,
    loader: () => import('./components/RepoCards').then(m => <m.BuiltFromRepoCard />),
  },
});

export const changeIntelPlugin = createFrontendPlugin({
  pluginId: 'change-intel',
  extensions: [page, entityContent, repoGitHubCard, repoChangeIntelCard, repoBuiltFromCard],
  routes: { root: rootRouteRef },
});
