export interface Config {
  changeIntel?: {
    /** Base URL of the Change Intelligence service (python -m changeintel serve). */
    serviceUrl?: string;
    /**
     * Shared token sent as x-ci-token; must match CI_SERVICE_TOKEN on the service.
     * @visibility secret
     */
    serviceToken?: string;
    /** GitHub repositories (owner/name) whose catalog page may show live GitHub data. */
    githubRepos?: string[];
    /**
     * Only people with write access to this GitHub repository (owner/name) may start runs, approve, implement or
     * open pull requests; others, guests included, can look. Must be in githubRepos. Unset: everyone may act.
     */
    accessRepo?: string;
  };
}
