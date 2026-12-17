import { useCallback, useEffect, useRef, useState } from 'react';
import { alertApiRef, fetchApiRef, useApi } from '@backstage/frontend-plugin-api';

const BASE = 'plugin://change-intel';

export type Level = 'HIGH' | 'MEDIUM' | 'LOW';

export type GraphNode = {
  id: string; kind: string; name: string; module: string | null; file: string | null;
  line_start: number | null; line_end: number | null; attrs: Record<string, any>; url?: string | null;
};

export type VizNode = {
  id: string; label: string; kind: string; module: string | null; file: string | null; line: number | null;
  stereotype: string | null; status: 'ticket' | 'modified' | 'new' | 'impacted' | 'test' | 'considered' | 'context';
  stage: string; level: Level | null; score: number | null; untested: number; untested_methods?: string[];
  url: string | null; parent?: string | null; explanation?: string; change?: string; seed_reasons?: string[];
  signature?: string; test_action?: 'update' | 'rerun';
};
export type VizEdge = {
  id: string; source: string; target: string; kind: string; stage: string; count: number;
  derivation?: string; on_path?: boolean; planned?: boolean;
};
export type VizGraph = { nodes: VizNode[]; edges: VizEdge[] };

export type RunEvent = { id: number; run_id: string; ts: number; stage: string; type: string; message: string; data: any };

export type Component = {
  id: string; kind: string; name: string; module: string; file: string | null; stereotype: string | null;
  score: number; level: Level; members: string[]; explanation: string; is_seed: boolean;
};
export type Impact = {
  seeds: { node_id: string; change: string; reason: string }[];
  components: Component[];
  services: { id: string; module: string; level: Level; score: number; impacted_nodes: number; cross_service: boolean }[];
  endpoints: { id: string; name: string; level: Level; explanation: string }[];
  tables: { id: string; name: string; level: Level; explanation: string }[];
  events: { id: string; name: string; level: Level; explanation: string }[];
  externals: { id: string; name: string; level: Level; explanation: string }[];
  files: string[];
  tests: {
    update: TestRef[]; rerun: TestRef[]; missing: Missing[];
    missing_groups?: { class: string; name: string; file: string; priority: Priority; methods: { id: string; name: string; priority: Priority; coverage: string }[]; mocked_in: string[] }[];
  };
  contract_warnings: { src: string; dst: string; path: string[]; config_key: string[] }[];
  new_dependencies?: { addition: string; from_module: string; target: string; to_module: string; kind: string }[];
  boundary_violations?: { addition: string; from_module: string; target: string; to_module: string; kind: string; why: string }[];
  counts: Record<string, number>;
};
export type TestRef = { id: string; name: string; file: string; line: number; why: string; test_type: string | null; test_class: string };
export type Priority = 'P1' | 'P2' | 'P3';
export type Missing = { id: string; name: string; file: string; line: number; level: Level; coverage: string; mocked_in: string[]; priority?: Priority; why?: string };

export type Run = {
  id: string; ticket_id: string; title: string | null; run_no?: number | null;
  state: 'running' | 'awaiting_answers' | 'paused_limit' | 'awaiting_approval' | 'approved' | 'rejected' | 'failed' | 'implementing' | 'testing' | 'repairing' | 'needs_review'
    | 'ready_for_pr' | 'publishing' | 'pr_created';
  stage: string; created_at: number; snapshot: { id: number; commit: string } | null;
  stages: Record<string, { status: string; started?: number; finished?: number; meta?: any; dropped?: string[]; error?: string }>;
  gates: { gate: string; status: string; decided_by?: string; comment?: string; decided_at?: number }[];
  ticket?: Ticket;
  requirements?: {
    summary: string; change_type: string;
    requirements: { id: string; text: string; kind: string; source: string }[];
    domain_mapping: { ticket_term: string; code_term: string; rationale: string }[];
    search_terms: string[]; assumptions: string[]; open_questions: string[];
  };
  candidates?: { id: string; kind: string; name: string; module: string; score: number; matched: string[] }[];
  scope?: {
    seeds: { node_id: string; change: string; reason: string; requirement_ids: string[]; source?: string }[];
    additions: { id: string; kind: string; name: string; parent_node_id: string; signature: string; reason: string; requirement_ids: string[]; uses_node_ids: string[] }[];
    excluded: { node_id: string; reason: string }[];
  };
  impact?: Impact;
  plan?: {
    approach: string;
    steps: { n: number; title: string; description: string; node_ids: string[]; files: string[]; new_files: string[]; new_endpoints: string[]; requirement_ids: string[]; depends_on: number[]; verification: string; revised?: boolean }[];
    risks: { risk: string; severity: string; mitigation: string; node_ids: string[] }[];
    out_of_scope: string[]; questions_for_reviewer: string[];
  };
  plan_warnings?: { step: number; file: string; warning: string }[];
  plan_review?: { steps_updated: number[]; questions_before: string[]; questions_after: string[]; risks_added: number; mentioned?: string[]; confirmed?: string[] };
  test_plan?: {
    strategy: string;
    cases: { id: string; level: string; title: string; target: string; test_class: string; test_class_exists: boolean; follows_pattern_of: string; given: string; when: string; then: string; requirement_ids: string[]; edge_case: boolean; redirected_from?: string }[];
    redirected?: { case: string; from: string; to: string }[];
    rerun: string[]; not_covered: { what: string; why: string }[];
  };
  test_intel?: { baseline: Record<string, any>; baseline_failures: Record<string, string[]>; test_classes: any[] };
  risk?: { score: number; level: Level; reasons: string[]; factors: { name: string; points: number; max: number; detail: string; evidence: string[] }[] };
  error?: { stage: string; message: string };
  implementation?: Implementation;
  engine?: string;
  validation?: { verdict: string; questions: { id: string; question: string; blocking: boolean }[]; assumptions: string[] };
  pause_for_answers?: string[];
  limit_message?: string;
  limit_kind?: 'usage' | 'budget';             // budget: the run's LiteLLM budget is used up
  llm_gateway?: { key_alias: string; budget_id: string; team: string; created_at: number; closed_at?: number };
  clarifications?: Record<string, { question?: string; answer: string; by: string }>;
  artifacts?: Record<string, { name: string; title: string; content: string; status: string;
    reviews: { round: number; verdict: string; issues: string[] }[] }>;
  agent_session?: { session_id: string; subtype: string; turns: number; cost_usd: number; summary: string };
  approvals?: { gate: string; decision: string; actor: string; comment: string; ts: number }[];
};

export type TestCounts = Record<'passed' | 'fixed' | 'preexisting' | 'regression' | 'new_test' | 'inherited' | 'changed' | 'environment' | 'skipped', number>;
export type Implementation = {
  started_by?: string; branch?: string; worktree?: string; base_commit?: string; commit?: string; stopped_at?: string;
  cost_usd?: number;
  baseline?: { commit: string; build_drift: string[]; modules: Record<string, { summary: any; results: any[] }> };
  slice?: { module: string; steps: number[]; deferred_steps: number[]; deferred: { n: number; title: string; modules: string[] }[]; planned_files: string[] };
  agent?: { result: { summary: string; steps_done: number[]; steps_not_done: { n: number; why: string }[]; tests_added: string[]; notes: string[] }; meta: any };
  scope_audit?: { files: string[]; findings: { path: string; decision: 'allow' | 'flag' | 'block'; reasons: string[] }[] };
  test_rounds?: { label: string; compile: boolean; compile_errors?: string[]; targeted?: string[]; counts?: TestCounts; blocking?: number;
    failures?: { kind: string; class: string; name: string; message: string }[]; fixed?: string[]; environment?: string[];
    inherited?: { class: string; name: string; message: string }[] }[];
  repairs?: { attempt: number; trigger: { reason: string }; result: { summary: string }; meta: any }[];
  verdict?: { ok: boolean; reason: string };
  actual?: { files: string[]; classes_added: string[]; classes_modified: string[]; endpoints_added: string[]; tests_added: string[] };
  planned_vs_actual?: { expected: { files: number; classes: number; tests: number }; actual: { files: number; classes: number; tests: number };
    unexpected: { file: string; explanation: string; review: boolean }[]; not_done: { file?: string; step?: number; explanation: string }[] };
  pr?: { url: string; number: number; created_by: string };
  code_reviews?: { round: number; verdict: string; issues: { contract_id?: string; file?: string; issue: string }[] }[];
  error?: { stage: string; message: string };
};

/** The run's LiteLLM virtual key: LiteLLM tracks what it spent and refuses calls beyond its limit. */
export type RunBudget = {
  run_id: string; ui?: string;
  budget: { key_alias: string; spend: number; max_budget: number | null; remaining: number | null; blocked: boolean;
    budget_id: string | null } | null;
};

/** Where the Grafana dashboards are (the engine's /dashboards). */
export type Dashboards = {
  url: string;
  dashboards: { uid: string; title: string; about: string; url: string }[];
  run_url_template: string;     // contains {run_id}
};

/** The LiteLLM gateway (the engine's /llm-gateway): the default per-run budget and the amounts a run may be started with. */
export type LlmGateway = {
  enabled: boolean; url: string; ui: string; team: string; budget_id: string; error?: string;
  per_run_budget_usd?: number | null; budget_choices?: number[]; max_run_budget_usd?: number;
};

/** The read-only MCP server (the engine's /mcp): its tools, how to connect, and how it is used (from Langfuse). */
export type McpInput = { name: string; type: string; required: boolean; default: unknown; options: string[] | null };
export type McpTool = { name: string; description: string; example: string | null; read_only: boolean; inputs: McpInput[] };
export type McpUsage = {
  url: string; environment: string; calls: number; sessions: number; users: number; errors: number;
  tools: { name: string; calls: number; errors: number; avg_ms: number; p95_ms: number }[];
  recent: { tool: string; at: string; user: string | null; session: string | null; ms: number; ok: boolean; error: string | null;
    input: unknown; url: string | null }[];
};
export type McpInfo = {
  name: string; server: string; transport: string; instructions: string; read_only: boolean; engine: string;
  tools: McpTool[]; connect: string; check: string; tracing: { environment: string; off_switch: string };
  usage: McpUsage | null; usage_error: string | null;
};

/** Numbers below come from Langfuse: it adds up cost per session (ticket), per trace and per agent. */
export type LfStatus = 'completed' | 'failed' | 'paused' | 'running' | 'waiting';
export type LfOverview = {
  source: 'langfuse'; url: string; total_usd: number; tokens: number; traces: number; cost_basis: string;
  by_model: Record<string, number>;
  sessions: { ticket_id: string; session_id: string; cost_usd: number; tokens: number; traces: number; by_model: Record<string, number>; url: string }[];
};
export type LfTraceRow = {
  trace_id: string; name: string; agent: string; kind: 'agent-session' | 'timeline' | 'cli-call' | string; phase: string;
  run_id: string; run_no?: number | null; status: LfStatus; reason?: string | null; start: number | null; end: number | null; duration_s: number | null;
  cost_usd: number; tokens: number; observations: number; model_calls: number; tool_calls: number; subagents: number; url: string;
};
export type LfSession = {
  source: 'langfuse'; ticket_id: string; session_id: string; title?: string; total_usd: number; tokens: number; trace_count: number;
  by_model: Record<string, number>; traces: LfTraceRow[]; url: string; cost_basis: string;
  run_total: { run_id: string; cost_usd: number; tokens: number; traces: number } | null;
};
export type LfTrace = {
  source: 'langfuse'; trace_id: string; url: string;
  agents: { agent: string; model?: string; cost_usd: number; input_tokens: number; output_tokens: number; model_calls: number }[];
  steps: { id: string; type: string; name: string; level?: string; root: boolean; start: number | null; end: number | null;
    duration_s: number | null; cost_usd: number; model_calls: number; tool_calls: number; human: boolean; stage?: string }[];
};
export type Ticket = {
  id: number; type: string; title: string; state: string; description: string; acceptance_criteria: string;
  priority: number | null; tags: string[]; url: string | null; related_ids: number[]; comments: { author: string; text: string; date: string }[];
  runs?: { id: string; state: string; stage: string; created_at: number; run_no?: number }[];
};

export type RepoOverview = {
  repository: GraphNode; slug: string; url: string;
  snapshot: { id: number; commit_sha: string; kind: string; created_at: number; stats: any };
  modules: (GraphNode & { coverage: Record<string, number>; baseline: any; url: string })[];
  module_edges: { src: string; dst: string; kind: string; derivation: string; confidence: number; attrs: any }[];
  ci: GraphNode[]; externals: GraphNode[];
  recent_commits: GraphNode[];
  contract_warnings: { src: string; src_name: string; dst: string; dst_name: string; path: string[]; config_key: string[]; url: string }[];
  stats: { nodes: number; edges: number; node_kinds: Record<string, number>; edge_kinds: Record<string, number> };
  snapshots: { id: number; commit_sha: string; kind: string; created_at: number; stats: any }[];
};

export type NodeDetail = {
  node: GraphNode; url: string | null;
  outgoing: Record<string, { id: string; name: string; kind: string; derivation: string; confidence: number }[]>;
  incoming: Record<string, { id: string; name: string; kind: string; derivation: string; confidence: number }[]>;
  children: { id: string; name: string; kind: string; line: number; coverage: string | null }[];
  ancestors: { id: string; name: string; kind: string }[];
  coverage: { status: string; tests: string[] } | null;
  commits: { id: string; name: string; date: string; url: string }[];
};

export function useCiFetch() {
  const { fetch } = useApi(fetchApiRef);
  return useCallback(
    async <T,>(path: string, init?: RequestInit): Promise<T> => {
      const res = await fetch(`${BASE}${path}`, {
        ...init,
        headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
      });
      const text = await res.text();
      const data = text ? JSON.parse(text) : {};
      if (!res.ok) throw new Error(data?.error?.message ?? data?.detail ?? `${res.status} ${res.statusText}`);
      return data as T;
    },
    [fetch],
  );
}

/** GET a resource, with optional polling while `poll` returns true. */
export function useResource<T>(path: string | null, opts: { pollMs?: number; poll?: (v: T) => boolean } = {}) {
  const ciFetch = useCiFetch();
  const [value, setValue] = useState<T | undefined>();
  const [error, setError] = useState<Error | undefined>();
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);   // bumped by reload(): restarts polling after an action
  const pollRef = useRef(opts.poll);
  pollRef.current = opts.poll;
  const load = useCallback(async () => {
    if (!path) return;
    try {
      const v = await ciFetch<T>(path);
      setValue(v);
      setError(undefined);
      return v;
    } catch (e) {
      setError(e as Error);
      return undefined;
    } finally {
      setLoading(false);
    }
  }, [ciFetch, path]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const tick = async () => {
      const v = await load();
      if (!stopped && opts.pollMs && (v === undefined || !pollRef.current || pollRef.current(v))) {
        timer = setTimeout(tick, opts.pollMs);
      }
    };
    setLoading(true);
    tick();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [load, opts.pollMs, version]);
  const reload = useCallback(async () => {
    setVersion(v => v + 1);
    return load();
  }, [load]);
  return { value, error, loading, reload };
}

/** Incrementally fetch run events while the run is active. */
export function useRunEvents(runId: string, active: boolean) {
  const ciFetch = useCiFetch();
  const [events, setEvents] = useState<RunEvent[]>([]);
  const last = useRef(0);
  useEffect(() => {
    last.current = 0;
    setEvents([]);
  }, [runId]);
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const evs = await ciFetch<RunEvent[]>(`/runs/${runId}/events?after=${last.current}`);
        if (evs.length) {
          last.current = evs[evs.length - 1].id;
          setEvents(prev => [...prev, ...evs]);
        }
      } catch {
        /* surfaced by the run resource */
      }
      if (!stop && active) timer = setTimeout(tick, 1000);
    };
    tick();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [ciFetch, runId, active]);
  return events;
}

/** Who the signed-in user is and whether they may act (GET /me). Asked once per page load. */
export type Access = {
  user: string; githubLogin: string | null; repo: string | null; permission: string | null;
  canAct: boolean; enforced: boolean; reason: string;
};
let accessPromise: Promise<Access> | undefined;

export function useAccess(): Access | undefined {
  const ciFetch = useCiFetch();
  const [access, setAccess] = useState<Access | undefined>();
  useEffect(() => {
    let live = true;
    accessPromise ??= ciFetch<Access>('/me').catch(e => {
      accessPromise = undefined;   // ask again next time
      throw e;
    });
    accessPromise.then(a => live && setAccess(a), () => {});
    return () => { live = false; };
  }, [ciFetch]);
  return access;
}

/** Runs a state-changing action. `busy` is also true when the user may not act, which disables the action
 * buttons for people without write access (the backend refuses them either way). */
export function useAction() {
  const ciFetch = useCiFetch();
  const alertApi = useApi(alertApiRef);
  const access = useAccess();
  const [running, setBusy] = useState(false);
  const busy = running || access?.canAct === false;
  const run = useCallback(
    async <T,>(path: string, body: unknown, okMessage?: string): Promise<T | undefined> => {
      setBusy(true);
      try {
        const r = await ciFetch<T>(path, { method: 'POST', body: JSON.stringify(body ?? {}) });
        if (okMessage) alertApi.post({ message: okMessage, severity: 'success', display: 'transient' });
        return r;
      } catch (e) {
        alertApi.post({ message: (e as Error).message, severity: 'error' });
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [ciFetch, alertApi],
  );
  return { run, busy };
}

export const fmtTime = (ts: number) => new Date(ts * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
export const shortId = (id: string) => id.replace(/^(class|method|endpoint|table|event|module|config|external|file):/, '').replace(/^[\w-]+\//, '');

export type InsightColumn = {
  key: string; ticket: string; run_id: string; run_no?: number; config: string; models?: Record<string, string> | null;
  cost_usd: number; start: number | null; url: string;
  tests: { label: string; compiled: boolean; passed: number; new_failures: number; preexisting: number; rounds: number } | null;
};
export type InsightAgent = {
  agent: string; models: string[]; cells: Record<string, { cost_usd: number; input_tokens: number; output_tokens: number; calls: number }>;
  avg_cost_usd: number; share: number; input_tokens_per_call: number; output_tokens_per_ticket: number; calls_per_ticket: number;
  flags: string[]; reasons: string[]; consistently_high: boolean;
};
export type Suggestion = {
  id: string; agent: string; reason: string; title: string; why: string; change: string; files: string[]; effect: string;
  check: string; status: 'proposed' | 'approved' | 'applied' | 'rejected' | 'kept'; consistently_high: boolean;
  avg_cost_usd: number; share: number; decided_by?: string | null; decided_at?: number | null;
};
export type Insights = {
  source: 'langfuse'; tickets: string[]; columns: InsightColumn[]; totals: Record<string, number>; agents: InsightAgent[];
  waste: Record<string, number>; baseline_columns: string[]; rules: Record<string, string>; suggestions: Suggestion[];
  current_config: string | null;
  setups: { config: string; columns: string[]; current: boolean; avg_run_usd: number; models: Record<string, string> | null; agents: Record<string, number> }[];
  current_models: Record<string, string | null>; url: string; cost_basis: string;
};
