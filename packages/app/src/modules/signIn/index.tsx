import { SignInPage } from '@backstage/core-components';
import { configApiRef, createFrontendModule, githubAuthApiRef, useApi } from '@backstage/frontend-plugin-api';
import { SignInPageBlueprint, SignInPageProps } from '@backstage/plugin-app-react';

const github = {
  id: 'github-auth-provider',
  title: 'GitHub',
  message: 'Sign in with your GitHub account. People with write access to subscription-engine can start runs and approve.',
  apiRef: githubAuthApiRef,
};

/** Guest, plus GitHub when app.signIn.github is true (set by app-config.github-auth.yaml). */
function AppSignInPage(props: SignInPageProps) {
  const config = useApi(configApiRef);
  const withGitHub = config.getOptionalBoolean('app.signIn.github') ?? false;
  return <SignInPage {...props} providers={withGitHub ? [github, 'guest'] : ['guest']} />;
}

const signInPage = SignInPageBlueprint.make({
  params: { loader: async () => AppSignInPage },
});

export const signInModule = createFrontendModule({
  pluginId: 'app',
  extensions: [signInPage],
});
