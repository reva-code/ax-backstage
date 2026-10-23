export interface Config {
  agentFactory?: {
    /**
     * Where Agent Factory's own web UI is served, for "Open in Agent Factory" links.
     * @visibility frontend
     */
    uiUrl?: string;
  };
}
