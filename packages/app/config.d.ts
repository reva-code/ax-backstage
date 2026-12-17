export interface Config {
  /**
   * Sign in by sending the whole page to the provider and back, instead of a pop-up window that browsers (Safari
   * by default on localhost) block. Set by app-config.github-auth.yaml.
   * @visibility frontend
   */
  enableExperimentalRedirectFlow?: boolean;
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
