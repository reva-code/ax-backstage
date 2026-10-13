export interface Config {
  axAgents?: {
    /**
     * Where the AX Agent Control live dashboard is served, linked from the AI Agents page.
     * @visibility frontend
     */
    dashboardUrl?: string;
  };
}
