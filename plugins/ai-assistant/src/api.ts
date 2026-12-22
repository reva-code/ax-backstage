import { useCallback } from 'react';
import { fetchApiRef, useApi } from '@backstage/frontend-plugin-api';

const BASE = 'plugin://ai-assistant';

export type Citation = { n: number; ref: string; title: string; url: string; source: string };
export type Step = { tool: string; input: Record<string, unknown>; status: 'ok' | 'denied' | 'error'; ms: number; error?: string };
export type Hit = { ref: string; source: string; kind: string; title: string; url: string | null; score: number };
export type Answer = {
  id: string; session: string; answer: string; citations: Citation[]; steps: Step[]; search: Hit[];
  model: string; cost_usd: number; seconds: number; error: string | null; budget_exceeded: boolean;
};
export type Me = { user: string; githubLogin: string | null; canAsk: boolean; reason: string };
export type Status = { model: string; docs: number; by_source: Record<string, number>; built_at: number | null;
  skipped: Record<string, string>; error: string | null };

export type ConversationSummary = { id: string; title: string; created_at: number; updated_at: number;
  questions: number; expires_at: number };

export type Turn =
  | { role: 'user'; content: string; at: number }
  | { role: 'assistant'; content: string; at: number; answer?: Answer; failed?: string };

export function useAssistantFetch() {
  const { fetch } = useApi(fetchApiRef);
  return useCallback(
    async <T,>(path: string, init?: RequestInit): Promise<T> => {
      const res = await fetch(`${BASE}${path}`, {
        ...init,
        headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
      });
      const text = await res.text();
      let data: any = {};
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        data = { error: { message: text.slice(0, 300) } };
      }
      if (!res.ok) throw new Error(data?.error?.message ?? data?.detail ?? `${res.status} ${res.statusText}`);
      return data as T;
    },
    [fetch],
  );
}

/** What the next question sends along: the conversation so far, newest last, answers without their link targets. */
export function historyOf(turns: Turn[], max = 10): { role: 'user' | 'assistant'; content: string }[] {
  return turns
    .filter(t => t.content && !(t.role === 'assistant' && t.failed))
    .slice(-max)
    .map(t => ({ role: t.role, content: t.content.replace(/\]\([^)]+\)/g, ']').slice(0, 4000) }));
}

/** The conversation lives in this browser tab only (sessionStorage): nothing is kept on a server. */
const KEY = 'ai-assistant:conversation';
export function loadConversation(): { id: string; turns: Turn[] } {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
    if (v && typeof v.id === 'string' && Array.isArray(v.turns)) return v;
  } catch {
    /* a fresh conversation */
  }
  return { id: newConversationId(), turns: [] };
}
export function saveConversation(c: { id: string; turns: Turn[] }) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ id: c.id, turns: c.turns.slice(-40) }));
  } catch {
    /* storage full or blocked: the conversation still works, it is just not kept on reload */
  }
}
export function newConversationId(): string {
  return `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
