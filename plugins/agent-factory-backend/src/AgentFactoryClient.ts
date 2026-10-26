import { ConflictError, InputError, NotFoundError, ServiceUnavailableError } from '@backstage/errors';

/**
 * Talks to the Agent Factory API (FastAPI, default http://localhost:8000).
 * Backstage only calls its existing endpoints; Agent Factory is not changed.
 */
export class AgentFactoryClient {
  constructor(private readonly baseUrl: string) {}

  listTasks(status?: string): Promise<any[]> {
    return this.call('GET', `/api/tasks${status ? `?status=${encodeURIComponent(status)}` : ''}`);
  }
  getTask(id: string): Promise<any> {
    return this.call('GET', `/api/tasks/${id}`);
  }
  getTrace(id: string): Promise<{ enabled: boolean; url: string | null }> {
    return this.call('GET', `/api/tasks/${id}/trace`);
  }
  createTask(requirement: string, requireApproval: boolean): Promise<any> {
    return this.call('POST', '/api/tasks', { requirement, require_approval: requireApproval });
  }
  taskAction(id: string, action: string, comment?: string): Promise<any> {
    return this.call('POST', `/api/tasks/${id}/${action}`, action === 'approve' || action === 'reject' ? { comment: comment ?? '' } : {});
  }
  listAgents(): Promise<any[]> {
    return this.call('GET', '/api/agents');
  }
  listSkills(): Promise<any[]> {
    return this.call('GET', '/api/skills');
  }
  getSettings(): Promise<any> {
    return this.call('GET', '/api/settings');
  }

  private async call(method: string, path: string, body?: unknown): Promise<any> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(20000),
      });
    } catch {
      throw new ServiceUnavailableError(
        `Agent Factory is not reachable at ${this.baseUrl}. Start it with: cd agent-factory/backend && uv run uvicorn app.main:app`,
      );
    }
    const data: any = await res.json().catch(() => ({}));
    if (res.ok) return data;
    const detail = typeof data?.detail === 'string' ? data.detail : JSON.stringify(data?.detail ?? data);
    const message = `Agent Factory: ${detail || `${method} ${path} failed with ${res.status}`}`;
    if (res.status === 404) throw new NotFoundError(message);
    if (res.status === 409) throw new ConflictError(message);
    if (res.status === 400 || res.status === 422) throw new InputError(message);
    throw new ServiceUnavailableError(message);
  }
}
