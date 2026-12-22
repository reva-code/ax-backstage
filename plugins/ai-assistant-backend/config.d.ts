export interface Config {
  /** The AI Assistant page: questions are answered by the Change Intelligence engine (POST /assistant/ask). */
  aiAssistant?: {
    /** The engine. Defaults to changeIntel.serviceUrl, then http://localhost:8790. */
    serviceUrl?: string;
    /**
     * The engine's service token (CI_SERVICE_TOKEN). Defaults to changeIntel.serviceToken.
     * @visibility secret
     */
    serviceToken?: string;
  };
}
