export interface Config {
  changeIntel?: {
    /** Base URL of the Change Intelligence service (python -m changeintel serve). */
    serviceUrl?: string;
    /**
     * Shared token sent as x-ci-token; must match CI_SERVICE_TOKEN on the service.
     * @visibility secret
     */
    serviceToken?: string;
  };
}
