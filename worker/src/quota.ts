import { sha256Hex } from './crypto';

export interface QuotaEnv {
  DB: D1Database;
  ANON_SALT: string;
}

const FREE_QUOTA_ANON = 15;
const FREE_QUOTA_AUTH = 30;

export type ConsumeResult =
  | { ok: true; source: 'free' | 'credit' | 'already_consumed'; remainingFree: number; extraCredits: number }
  | { ok: false; reason: 'LOGIN_REQUIRED' | 'QUOTA_EXCEEDED'; remainingFree: number; extraCredits: number };

export function getJstYearMonth(now = new Date()): string {
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const y = jst.getUTCFullYear();
  const m = String(jst.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export async function consumePuzzleQuota(
  env: QuotaEnv,
  params: {
    principalKey: string;
    userId: string | null;
    gameId: string;
    puzzleId: string;
    yearMonth: string;
    monthlyLimit: number;
    turn: number; // 1回目=1, 2回目以降=2以上
  }
): Promise<ConsumeResult> {
  const now = new Date().toISOString();

  // 1回目は無料枠・追加回答券ともに消費しない
  if (params.turn <= 1) {
    const row = await env.DB
      .prepare('SELECT free_used FROM monthly_usage WHERE principal_key = ? AND year_month = ?')
      .bind(params.principalKey, params.yearMonth)
      .first<{ free_used: number }>();
    const freeUsed = row?.free_used ?? 0;
    const extraCredits = params.userId ? await getUserExtraCredits(env, params.userId) : 0;
    return {
      ok: true,
      source: 'already_consumed',
      remainingFree: Math.max(0, params.monthlyLimit - freeUsed),
      extraCredits,
    };
  }

  // 2回目以降：月間無料枠を優先消費
  await env.DB
    .prepare(
      `INSERT INTO monthly_usage (principal_key, year_month, free_used, updated_at)
       VALUES (?, ?, 0, ?)
       ON CONFLICT(principal_key, year_month) DO NOTHING`
    )
    .bind(params.principalKey, params.yearMonth, now)
    .run();

  const freeUpdated = await env.DB
    .prepare(
      `UPDATE monthly_usage
       SET free_used = free_used + 1, updated_at = ?
       WHERE principal_key = ? AND year_month = ? AND free_used < ?`
    )
    .bind(now, params.principalKey, params.yearMonth, params.monthlyLimit)
    .run();

  if ((freeUpdated.meta?.changes ?? 0) > 0) {
    const row = await env.DB
      .prepare('SELECT free_used FROM monthly_usage WHERE principal_key = ? AND year_month = ?')
      .bind(params.principalKey, params.yearMonth)
      .first<{ free_used: number }>();
    const extraCredits = params.userId ? await getUserExtraCredits(env, params.userId) : 0;
    return {
      ok: true,
      source: 'free',
      remainingFree: Math.max(0, params.monthlyLimit - (row?.free_used ?? 0)),
      extraCredits,
    };
  }

  // 無料枠上限後はログインユーザーの追加回答券を1消費
  if (params.userId) {
    const creditUpdated = await env.DB
      .prepare(
        `UPDATE users
         SET extra_credits = extra_credits - 1, updated_at = ?
         WHERE id = ? AND extra_credits > 0`
      )
      .bind(now, params.userId)
      .run();

    if ((creditUpdated.meta?.changes ?? 0) > 0) {
      const row = await env.DB
        .prepare('SELECT free_used FROM monthly_usage WHERE principal_key = ? AND year_month = ?')
        .bind(params.principalKey, params.yearMonth)
        .first<{ free_used: number }>();
      const extraCredits = await getUserExtraCredits(env, params.userId);
      return {
        ok: true,
        source: 'credit',
        remainingFree: Math.max(0, params.monthlyLimit - (row?.free_used ?? params.monthlyLimit)),
        extraCredits,
      };
    }
  }

  const row = await env.DB
    .prepare('SELECT free_used FROM monthly_usage WHERE principal_key = ? AND year_month = ?')
    .bind(params.principalKey, params.yearMonth)
    .first<{ free_used: number }>();
  const extraCredits = params.userId ? await getUserExtraCredits(env, params.userId) : 0;
  return {
    ok: false,
    code: params.userId ? 'CREDITS_EXHAUSTED' : 'LOGIN_REQUIRED',
    remainingFree: Math.max(0, params.monthlyLimit - (row?.free_used ?? 0)),
    extraCredits,
  };
}

async function getExtraCredits(db: D1Database, userId: string): Promise<number> {
  const row = await db
    .prepare('SELECT extra_credits FROM users WHERE id = ?')
    .bind(userId)
    .first<{ extra_credits: number }>();
  return row?.extra_credits ?? 0;
}