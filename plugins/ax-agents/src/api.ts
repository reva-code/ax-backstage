import { useCallback, useEffect, useRef, useState } from 'react';
import { alertApiRef, fetchApiRef, useApi } from '@backstage/frontend-plugin-api';

/** An agent as reported by the AX Agent Control server. */
export type Agent = {
  name: string;
  prompt: string;
  role: string;
  kind: string;
  batch: boolean;
  phase: string;
  state: string;
  pending: string | null;
  hold: boolean;
  worker: { pod: string; node: string } | null;
  history: { pod: string; node: string; via: string }[];
  steps: string[];
  step: number;
  activity: string;
  done: boolean;
  failed: string | null;
  result: string | null;
  verdict: string | null;
  reviewing: boolean;
  approved: boolean;
  reviewSince: number | null;
  waitFor: { kind: string; label: string; since: number; released: boolean } | null;
  waits: { label: string; seconds: number; asleep: number }[];
  pushed: { sha: string; branch: string } | null;
  snapshot: { kind: string; where: string } | null;
  diff: string[];
  activeMs: number;
  stateSinceMs: number;
};

export type ClusterState = {
  nodes: { name: string; workers: string[] }[];
  agents: Agent[];
  events: { id: number; t: number; agent: string; msg: string; kind: string }[];
  stats: { completed: number; lastResumeMs: number | null; error: string | null };
  usage: {
    totalMemMi: number;
    peakMemMi: number;
    perAgentMemMi: number | null;
    peakAwake: number;
    booked?: Record<string, { capMemMi: number; bookedMemMi: number; actors: number }>;
  };
  repoUrl: string;
  agentFactory?: {
    available: boolean;
    axMode: boolean;
    appUrl?: string;
    actors: AfActor[];
  };
};

/** An Agent Factory agent's long-lived AX sandbox (AX mode), as the dashboard reports it. */
export type AfActor = {
  actor: string;
  agent_id: string;
  label: string;
  role: string;
  description?: string;
  created_by?: string;
  state: string | null;
  pod: string | null;
  node: string | null;
  activity: { what: string; instruction?: string; task_id?: string; step_id?: string } | null;
};

/** Agent Factory sandboxes that are awake; sleeping ones aren't running anything, so they aren't shown. */
export function awakeAfActors(state: ClusterState): AfActor[] {
  const af = state.agentFactory;
  return af && af.available ? (af.actors ?? []).filter(a => a.state && a.state !== 'SUSPENDED') : [];
}

/** One status for an Agent Factory sandbox, used by the panel, the board and the numbers. */
export function afStatus(a: AfActor): { label: string; tone: Tone; doing: string; working: boolean } {
  if (a.state === 'SUSPENDED' || a.state === 'SUSPENDING')
    return { label: 'SUSPENDED', tone: 'sleep', doing: 'idle · no CPU or RAM · woken automatically on its next job', working: false };
  if (a.state === 'RESUMING' || a.state === 'CREATING')
    return { label: 'WAKING', tone: 'wake', doing: 'waking up for a job…', working: false };
  if (a.state === 'PAUSED') return { label: 'PAUSED', tone: 'pause', doing: 'paused', working: false };
  if (a.activity) {
    const what = a.activity.what === 'step' ? a.activity.instruction || 'working on a step' : `Super Agent: ${a.activity.what}`;
    return { label: 'WORKING', tone: 'run', doing: `▶ ${what}`, working: true };
  }
  return { label: 'AWAKE · IDLE', tone: 'wake', doing: 'job done · going back to sleep (suspended within a few seconds)', working: false };
}

export type AuditEntry = {
  at: string;
  user: string;
  action: string;
  target: string;
  ok: boolean;
  detail?: string;
};

const BASE = 'plugin://ax-agents';

async function json(res: Response) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message ?? `${res.status} ${res.statusText}`);
  }
  return data;
}

/** Poll the cluster state (and the audit trail) every `intervalMs`. */
export function useClusterState(intervalMs = 2000) {
  const { fetch } = useApi(fetchApiRef);
  const [state, setState] = useState<ClusterState>();
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [error, setError] = useState<Error>();
  const alive = useRef(true);

  const refresh = useCallback(async () => {
    try {
      const [s, a] = await Promise.all([
        fetch(`${BASE}/state`).then(json),
        fetch(`${BASE}/audit`).then(json),
      ]);
      if (!alive.current) return;
      setState(s);
      setAudit(a.entries ?? []);
      setError(undefined);
    } catch (e) {
      if (alive.current) setError(e as Error);
    }
  }, [fetch]);

  useEffect(() => {
    alive.current = true;
    refresh();
    const id = setInterval(refresh, intervalMs);
    return () => {
      alive.current = false;
      clearInterval(id);
    };
  }, [refresh, intervalMs]);

  return { state, audit, error, refresh };
}

/** Send actions to the backend plugin; failures are shown as alerts. */
export function useAgentActions(onDone?: () => void) {
  const { fetch } = useApi(fetchApiRef);
  const alertApi = useApi(alertApiRef);

  const post = useCallback(
    async (path: string, body: unknown, success?: string) => {
      try {
        await fetch(`${BASE}${path}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body ?? {}),
        }).then(json);
        if (success) alertApi.post({ message: success, severity: 'success', display: 'transient' });
      } catch (e) {
        alertApi.post({ message: (e as Error).message, severity: 'error', display: 'transient' });
      } finally {
        onDone?.();
      }
    },
    [fetch, alertApi, onDone],
  );

  return {
    act: (name: string, action: string, node?: string) =>
      post(`/agents/${name}/${action}`, node ? { node } : {}),
    approveAll: () => post('/approve-all', {}, 'Approved every agent waiting for review'),
    clearFinished: () => post('/clear', {}, 'Cleared finished agents'),
  };
}

// ---------- shared view helpers (mirror the main dashboard's rules) ----------

export const isFinished = (a: Agent) =>
  a.done || !!a.failed || a.phase === 'failed' || a.phase === 'archived';

/** What a sleeping agent is waiting for, or null. */
export function waitKind(a: Agent): string | null {
  if (a.done || a.failed) return null;
  if (a.reviewing && !a.approved) return 'review';
  return a.waitFor && !a.waitFor.released ? a.waitFor.kind : null;
}

export const isAsleepWaiting = (a: Agent) => !!waitKind(a) && a.state !== 'RUNNING';

const WAIT_LABEL: Record<string, string> = {
  review: 'WAITING FOR REVIEW',
  ratelimit: 'RATE-LIMITED',
  agent: 'WAITING FOR AGENT',
};

export type Tone = 'run' | 'sleep' | 'pause' | 'wake' | 'done' | 'error';

/** The badge an agent shows, matching the main dashboard. */
export function statusOf(a: Agent): { label: string; tone: Tone } {
  if (a.phase === 'failed' || a.failed) return { label: 'FAILED', tone: 'error' };
  if (a.done) return { label: 'DONE', tone: 'done' };
  if (a.pending) {
    const p: Record<string, string> = {
      pause: 'PAUSING', suspend: 'SUSPENDING', resume: 'RESUMING', start: 'STARTING',
      archive: 'CLEANING UP', approve: 'APPROVED', wake: 'WAKING', dismiss: 'REMOVING',
    };
    return { label: p[a.pending] ?? a.pending.toUpperCase(), tone: /PAUS/.test(p[a.pending] ?? '') ? 'pause' : 'wake' };
  }
  if (a.phase === 'starting') return { label: 'STARTING', tone: 'wake' };
  if (isAsleepWaiting(a)) {
    const kind = waitKind(a)!;
    // A wait type this page doesn't know yet still shows what it's waiting for.
    const label = WAIT_LABEL[kind] ?? `WAITING: ${a.waitFor?.label ?? kind}`.toUpperCase();
    return { label, tone: 'sleep' };
  }
  if (a.waitFor?.released && a.state !== 'RUNNING') return { label: 'WAKING', tone: 'wake' };
  if (a.approved) return { label: 'APPROVED', tone: 'wake' };
  if (a.phase === 'queued') return { label: 'QUEUED', tone: 'sleep' };
  if (a.state === 'PAUSED') return { label: 'PAUSED', tone: 'pause' };
  if (a.state === 'SUSPENDED') return { label: 'SUSPENDED', tone: 'sleep' };
  if (a.state === 'RUNNING') return { label: 'WORKING', tone: 'run' };
  return { label: a.state || 'STARTING', tone: 'wake' };
}

/** Which buttons an agent offers, matching the main dashboard. */
export function actionsOf(a: Agent, nodeCount: number) {
  const finished = isFinished(a);
  const working = !finished && a.phase === 'live';
  const pickNode =
    a.phase === 'live' && a.state === 'SUSPENDED' && nodeCount > 1 && !a.reviewing && (a.hold || !a.batch);
  return {
    approve: a.reviewing && !a.approved && !finished && a.state !== 'RUNNING',
    pause: working && a.state === 'RUNNING' && !a.reviewing,
    suspend: working && (a.state === 'RUNNING' || a.state === 'PAUSED') && !(a.reviewing && !a.approved),
    resume:
      a.phase === 'live' && !a.reviewing &&
      (a.state === 'PAUSED' || (a.state === 'SUSPENDED' && !pickNode && (a.hold || !a.batch))),
    resumeOn: pickNode,
    dismiss: a.phase !== 'deleting',
  };
}

export const ROLE_LABEL: Record<string, string> = {
  coder: 'Coder', tester: 'Test writer', docs: 'Docs writer', sim: 'Simulated',
};

export const fmtDuration = (seconds: number) => {
  const s = Math.max(0, Math.round(seconds));
  return s >= 60 ? `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s` : `${s}s`;
};

export const mb = (mi: number) => (mi >= 1024 ? `${(mi / 1024).toFixed(1)} GB` : `${Math.round(mi)} MB`);
