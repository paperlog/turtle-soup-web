import type { HistoryItem } from './types';

export const API_BASE = 'https://turtle-soup-judge-proxy.yuu625581.workers.dev';

export interface QuotaInfo {
  authenticated: boolean;
  email: string | null;
  yearMonth: string;
  freeUsed: number;
  freeLimit: number;
  remainingFree: number;
  extraCredits: number;
}

export class QuotaError extends Error {
  code: 'LOGIN_REQUIRED' | 'QUOTA_EXCEEDED';
  remainingFree: number;
  extraCredits: number;

  constructor(
    code: 'LOGIN_REQUIRED' | 'QUOTA_EXCEEDED',
    message: string,
    remainingFree: number,
    extraCredits: number
  ) {
    super(message);
    this.code = code;
    this.remainingFree = remainingFree;
    this.extraCredits = extraCredits;
  }
}

export function getGoogleLoginUrl(returnTo = window.location.href): string {
  const params = new URLSearchParams({ return_to: returnTo });
  return `${API_BASE}/api/auth/google?${params.toString()}`;
}

export async function fetchQuota(): Promise<QuotaInfo> {
  const res = await fetch(`${API_BASE}/api/quota`, {
    method: 'GET',
    credentials: 'include',
  });
  if (!res.ok) {
    throw new Error(`QUOTA_FETCH_FAILED:${res.status}`);
  }
  return (await res.json()) as QuotaInfo;
}

export async function logout(): Promise<void> {
  await fetch(`${API_BASE}/api/auth/logout`, {
    method: 'POST',
    credentials: 'include',
  });
}

export async function startCheckout(returnUrl = window.location.href): Promise<string> {
  const res = await fetch(`${API_BASE}/api/billing/checkout`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ returnUrl }),
  });
  const data = (await res.json()) as { url?: string; error?: string; message?: string };
  if (res.status === 401) {
    throw new QuotaError('LOGIN_REQUIRED', data.message ?? 'Googleログインが必要です。', 0, 0);
  }
  if (!res.ok || !data.url) {
    throw new Error(data.error ?? `CHECKOUT_FAILED:${res.status}`);
  }
  return data.url;
}

async function postGameApi<T>(path: '/api/judge' | '/api/answer', payload: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const data = (await res.json().catch(() => ({}))) as {
    error?: { code?: string; message?: string };
    remainingFree?: number;
    extraCredits?: number;
  };

  if (res.status === 401 || res.status === 402) {
    const code = res.status === 401 ? 'LOGIN_REQUIRED' : 'QUOTA_EXCEEDED';
    throw new QuotaError(
      code,
      data.error?.message ?? '利用枠の上限に達しました。',
      data.remainingFree ?? 0,
      data.extraCredits ?? 0
    );
  }

  if (!res.ok) {
    throw new Error(data.error?.message ?? `API_ERROR:${res.status}`);
  }

  return data as T;
}

export function judgeQuestion(params: {
  gameId: string;
  puzzleId: string;
  question: string;
  history: HistoryItem[];
}) {
  return postGameApi<{
    verdict: string;
    confidence: number;
    remainingQuestions: number;
    turn: number;
    quota?: { source: string; remainingFree: number; extraCredits: number };
  }>('/api/judge', params);
}

export function submitAnswer(params: {
  gameId: string;
  puzzleId: string;
  answer: string;
  history: HistoryItem[];
}) {
  return postGameApi<{
    correct: boolean;
    similarity: number;
    feedback: string;
    turn: number;
    quota?: { source: string; remainingFree: number; extraCredits: number };
  }>('/api/answer', params);
}