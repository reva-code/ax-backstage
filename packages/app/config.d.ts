export interface Config {
  app?: {
    signIn?: {
      /**
       * Offer "Sign in with GitHub" next to guest. Set by app-config.github-auth.yaml, which also configures
       * auth.providers.github.
       * @visibility frontend
       */
      github?: boolean;
    };
  };
}
