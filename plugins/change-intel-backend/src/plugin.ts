import { coreServices, createBackendPlugin } from '@backstage/backend-plugin-api';
import { createRouter } from './router';
import { ChangeIntelClient } from './client';
import { GitHubClient } from './github';
import { RepoAccess } from './access';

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
        // repositories whose catalog page shows live GitHub data; read with the GitHub integration's token
        const repos = config.getOptionalStringArray('changeIntel.githubRepos') ?? [];
        const ghToken = (config.getOptionalConfigArray('integrations.github') ?? [])
          .find(c => (c.getOptionalString('host') ?? 'github.com') === 'github.com')
          ?.getOptionalString('token');
        if (repos.length && !ghToken) logger.warn('Change Intelligence: no GitHub token (GITHUB_TOKEN); private repositories will not show');
        const github = repos.length ? new GitHubClient(repos, ghToken) : undefined;
        // who may act: people with write access to this repository on GitHub (unset: every signed-in user)
        const accessRepo = config.getOptionalString('changeIntel.accessRepo');
        if (accessRepo && !github?.isAllowed(accessRepo)) {
          throw new Error(`changeIntel.accessRepo ${accessRepo} must also be listed in changeIntel.githubRepos`);
        }
        if (accessRepo) logger.info(`Change Intelligence: actions need write access to ${accessRepo}`);
        httpRouter.use(
          await createRouter({
            httpAuth, logger, auditor,
            client: new ChangeIntelClient(url.replace(/\/$/, ''), token),
            github,
            access: accessRepo ? new RepoAccess(github, accessRepo) : undefined,
          }),
        );
        httpRouter.addAuthPolicy({ path: '/health', allow: 'unauthenticated' });
      },
    });
  },
});
