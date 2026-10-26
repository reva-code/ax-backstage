import { useCallback, useEffect, useRef, useState } from 'react';
import { alertApiRef, fetchApiRef, useApi } from '@backstage/frontend-plugin-api';

export type AfTaskSummary = {
  id: string;
  requirement: string;
  status: string;
  tokens_in: number;
  tokens_out: number;
  cost_usd: number;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  agent_ids: string[];
};

export type AfDecision = {
  subtask_id: string;
  action: 'reuse' | 'create' | string;
  agent_id: string;
  agent_name: string;
  score: number | null;
  threshold: number;
  reasoning: string;
  candidates?: { agent_id: string; name: string; similarity: number; score: number }[];
};

export type AfStep = {
  step_id: string;
  agent_id: string;
  instruction: string;
  depends_on: string[];
  parent_step_id: string | null;
  depth: number;
  status: string;
  error: string | null;
  cost_usd: number;
};

export type AfTask = AfTaskSummary & {
  require_approval: boolean;
  approval: { kind: string; payload: { plan: any; new_agents: any[] } } | null;
  analysis: any;
  plan: { strategy?: string; mode?: string; steps: any[]; reasoning?: string } | null;
  decisions: AfDecision[];
  output: string | null;
  error: string | null;
  steps: AfStep[];
  agents: Record<string, { name: string; created_by: string; version: number; deleted?: boolean }>;
};

export type AfAgent = {
  id: string;
  name: string;
  role: string;
  model: string | null;
  skills: { skill_id: string; name: string; version: number }[];
  tags: string[];
  created_by: string;
  usage_count: number;
  success_rate: number | null;
  created_at: string;
};

export type AuditEntry = { at: string; user: string; action: string; target: string; ok: boolean; detail?: string };

const BASE = 'plugin://agent-factory';

async function json(res: Response) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message ?? `${res.status} ${res.statusText}`);
  return data;
}

/** Poll `paths` every `intervalMs`; returns their latest values. */
function usePoll<T extends unknown[]>(paths: (string | null)[], intervalMs: number) {
  const { fetch } = useApi(fetchApiRef);
  const [data, setData] = useState<T>();
  const [error, setError] = useState<Error>();
  const alive = useRef(true);
  const key = paths.join('|');
  const refresh = useCallback(async () => {
    try {
      const values = await Promise.all(paths.map(p => (p ? fetch(`${BASE}${p}`).then(json) : Promise.resolve(null))));
      if (alive.current) {
        setData(values as T);
        setError(undefined);
      }
    } catch (e) {
      if (alive.current) setError(e as Error);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetch, key]);
  useEffect(() => {
    alive.current = true;
    refresh();
    const id = setInterval(refresh, intervalMs);
    return () => {
      alive.current = false;
      clearInterval(id);
    };
  }, [refresh, intervalMs]);
  return { data, error, refresh };
}

/** Tasks, agents, settings and the audit trail. */
export function useOverview() {
  const { data, error, refresh } = usePoll<[AfTaskSummary[], AfAgent[], any, { entries: AuditEntry[] }]>(
    ['/tasks', '/agents', '/settings', '/audit'],
    3000,
  );
  return {
    tasks: data?.[0],
    agents: data?.[1],
    settings: data?.[2],
    audit: data?.[3]?.entries ?? [],
    error,
    refresh,
  };
}

/** One task in full, refreshed every 2 s. */
export function useTask(id: string | null) {
  const { data, error, refresh } = usePoll<[AfTask | null]>([id ? `/tasks/${id}` : null], 2000);
  return { task: data?.[0] ?? undefined, error, refresh };
}

/** An agent's AX sandbox (Agent Factory's AX mode), as the AX dashboard reports it. */
export type AfSandbox = {
  actor: string;
  agent_id: string;
  label: string;
  role: string;
  state: string | null;
  node: string | null;
  activity: { what: string } | null;
};

/** Live sandbox state of Agent Factory's agents, read from the AI Agents plugin, every 2 s while `enabled`. */
export function useSandboxes(enabled: boolean) {
  const { fetch } = useApi(fetchApiRef);
  const [sandboxes, setSandboxes] = useState<Record<string, AfSandbox>>({});
  useEffect(() => {
    if (!enabled) return undefined;
    let alive = true;
    const load = async () => {
      try {
        const s = await fetch('plugin://ax-agents/state').then(json);
        const rows: AfSandbox[] = s?.agentFactory?.actors ?? [];
        if (alive) setSandboxes(Object.fromEntries(rows.map(r => [r.agent_id, r])));
      } catch {
        // The AX dashboard may be down; the task view works without sandbox details.
      }
    };
    load();
    const id = setInterval(load, 2000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [enabled, fetch]);
  return sandboxes;
}

/** The task's Langfuse trace URL, or null when Agent Factory has no tracing configured. */
export function useTraceUrl(taskId: string) {
  const { fetch } = useApi(fetchApiRef);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    fetch(`${BASE}/tasks/${taskId}/trace`)
      .then(json)
      .then(r => alive && setUrl(r.enabled ? r.url : null))
      .catch(() => alive && setUrl(null));
    return () => {
      alive = false;
    };
  }, [fetch, taskId]);
  return url;
}

/** Short label for a sandbox: what it is doing and where. */
export function sandboxLabel(b?: AfSandbox): string {
  if (!b || !b.state) return '–';
  const where = b.node ? ` · ${b.node}` : '';
  if (b.state === 'SUSPENDED' || b.state === 'SUSPENDING') return 'asleep · in storage';
  if (b.state === 'RESUMING' || b.state === 'CREATING') return `waking${where}`;
  return `${b.activity ? 'working' : 'awake · idle'}${where}`;
}

export function useTaskActions(onDone?: () => void) {
  const { fetch } = useApi(fetchApiRef);
  const alertApi = useApi(alertApiRef);
  const post = useCallback(
    async (path: string, body: unknown, success?: string) => {
      try {
        const result = await fetch(`${BASE}${path}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body ?? {}),
        }).then(json);
        if (success) alertApi.post({ message: success, severity: 'success', display: 'transient' });
        return result;
      } catch (e) {
        alertApi.post({ message: (e as Error).message, severity: 'error', display: 'transient' });
        return undefined;
      } finally {
        onDone?.();
      }
    },
    [fetch, alertApi, onDone],
  );
  return {
    submit: (requirement: string, requireApproval: boolean) =>
      post('/tasks', { requirement, requireApproval }, 'Sent to the Super Agent'),
    act: (id: string, action: 'approve' | 'reject' | 'cancel' | 'rerun') =>
      post(`/tasks/${id}/${action}`, {}, { approve: 'Plan approved', reject: 'Plan rejected', cancel: 'Task cancelled', rerun: 'Task re-run' }[action]),
  };
}

/** The catalog entity name the catalog module gives an Agent Factory agent. */
export const agentEntityName = (agentId: string) =>
  `af-${agentId}`.replace(/[^a-zA-Z0-9\-_.]/g, '-').slice(0, 63).replace(/[-_.]+$/, '');
export const agentCatalogPath = (agentId: string) => `/catalog/default/component/${agentEntityName(agentId)}`;

export const ACTIVE = ['pending', 'analyzing', 'matching', 'awaiting_approval', 'planning', 'running'];

export const STATUS_LABEL: Record<string, string> = {
  pending: 'Queued',
  analyzing: 'Analyzing',
  matching: 'Picking agents',
  awaiting_approval: 'Waiting for your approval',
  planning: 'Planning',
  running: 'Running',
  completed: 'Completed',
  failed: 'Failed',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
  blocked: 'Blocked by a guard',
};

export const ago = (iso: string) => {
  const s = Math.max(0, (Date.now() - new Date(iso.endsWith('Z') || iso.includes('+') ? iso : `${iso}Z`).getTime()) / 1000);
  if (s < 60) return `${Math.round(s)}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
};
