import { ServiceUnavailableError, NotFoundError, ConflictError, InputError } from '@backstage/errors';

/**
 * Talks to the AX Agent Control server (ui/server.py), which owns the
 * scheduler and drives AX and Agent Substrate. Backstage never changes that
 * server; it only calls its existing JSON API.
 */
export class AxControlClient {
  constructor(private readonly baseUrl: string) {}

  getState(): Promise<any> {
    return this.call('GET', '/api/state');
  }

  getTasks(): Promise<any> {
    return this.call('GET', '/api/tasks');
  }

  runBatch(body: {
    tasks: { prompt: string; role: string }[];
    simulate: boolean;
    push?: boolean;
  }): Promise<{ created: string[] }> {
    return this.call('POST', '/api/batch', body);
  }

  agentAction(name: string, action: string, node?: string): Promise<any> {
    return this.call('POST', `/api/agents/${name}/${action}`, node ? { node } : {});
  }

  approveAll(): Promise<{ approved: number }> {
    return this.call('POST', '/api/approve-all', {});
  }

  clearFinished(): Promise<{ removed: number }> {
    return this.call('POST', '/api/clear', {});
  }

  private async call(method: string, path: string, body?: unknown): Promise<any> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
      });
    } catch (e) {
      throw new ServiceUnavailableError(
        `AX Agent Control server is not reachable at ${this.baseUrl}. Start it with: python3 ui/server.py`,
      );
    }
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      return data;
    }
    const message = data?.error ?? `${method} ${path} failed with ${res.status}`;
    if (res.status === 404) throw new NotFoundError(message);
    if (res.status === 409) throw new ConflictError(message);
    if (res.status === 400) throw new InputError(message);
    throw new ServiceUnavailableError(message);
  }
}
