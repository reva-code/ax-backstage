import { NotFoundError, ConflictError, InputError, ServiceUnavailableError } from '@backstage/errors';

/** Thin HTTP client for the Change Intelligence service. */
export class ChangeIntelClient {
  constructor(private readonly baseUrl: string, private readonly token?: string) {}

  async call<T = unknown>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(this.token ? { 'x-ci-token': this.token } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (e) {
      throw new ServiceUnavailableError(`Change Intelligence service unreachable at ${this.baseUrl}: ${(e as Error).message}`);
    }
    const text = await res.text();
    const data = text ? JSON.parse(text) : {};
    if (!res.ok) {
      const msg = typeof data?.detail === 'string' ? data.detail : JSON.stringify(data?.detail ?? data);
      if (res.status === 404) throw new NotFoundError(msg);
      if (res.status === 409) throw new ConflictError(msg);
      if (res.status === 400 || res.status === 422) throw new InputError(msg);
      if (res.status === 503) throw new ServiceUnavailableError(msg);
      throw new Error(`Change Intelligence ${method} ${path} failed (${res.status}): ${msg}`);
    }
    return data as T;
  }
}
