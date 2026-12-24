import { sha256Hex } from './crypto';

export interface QuotaEnv {
  DB: D1Database;
  ANON_SALT: string;
}

export const FREE_QUOTA_ANON = 10;
export const FREE_QUOTA_AUTH = 20;

export type ConsumeSource = 'free' | 'credit' | 'first_answer_free';

export type ConsumeResult =
  | { ok: true; source: ConsumeSource; remainingFree: number; extraCredits: number }
  | { ok: false; reason: 'LOGIN_REQUIRED' | 'QUOTA_EXCEEDED'; remainingFree: number; extraCredits: number };

export function getJstYearMonth(now = new Date()): string {
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const y = jst.getUTCFullYear();
  const m = String(jst.getUTCMonth() + 1).padStart(2, '0');
  const d = String(jst.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

async function getFreeUsed(db: D1Database, principalKey: string, yearMonth: string): Promise<number> {
  const row = await db
    .prepare('SELECT free_used FROM monthly_usage WHERE principal_key = ? AND year_month = ?')
    .bind(principalKey, yearMonth)
    .first<{ free_used: number }>();
  return row?.free_used ?? 0;
}

async function getExtraCredits(db: D1Database, userId: string): Promise<number> {
  const row = await db
    .prepare('SELECT extra_credits FROM users WHERE id = ?')
    .bind(userId)
    .first<{ extra_credits: number }>();
  return row?.extra_credits ?? 0;
}

async function consumeMonthlyOrCredit(
  env: QuotaEnv,
  params: {
    principalKey: string;
    userId: string | null;
    yearMonth: string;
    monthlyLimit: number;
  }
): Promise<ConsumeResult> {
  const now = new Date().toISOString();
  const initialCredits = params.userId ? await getExtraCredits(env.DB, params.userId) : 0;

  // 月間無料枠行を確保
  await env.DB
    .prepare(
      `INSERT INTO monthly_usage (principal_key, year_month, free_used, updated_at)
       VALUES (?, ?, 0, ?)
       ON CONFLICT(principal_key, year_month) DO NOTHING`
    )
    .bind(params.principalKey, params.yearMonth, now)
    .run();

  // 1. 月間無料枠を優先消費
  const freeUpdated = await env.DB
    .prepare(
      `UPDATE monthly_usage
       SET free_used = free_used + 1, updated_at = ?
       WHERE principal_key = ? AND year_month = ? AND free_used < ?`
    )
    .bind(now, params.principalKey, params.yearMonth, params.monthlyLimit)
    .run();

  if ((freeUpdated.meta?.changes ?? 0) > 0) {
    const freeUsed = await getFreeUsed(env.DB, params.principalKey, params.yearMonth);
    return {
      ok: true,
      source: 'free',
      remainingFree: Math.max(0, params.monthlyLimit - freeUsed),
      extraCredits: initialCredits,
    };
  }

  // 2. 無料枠上限後はログインユーザーの追加回答券を1消費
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
      const freeUsed = await getFreeUsed(env.DB, params.principalKey, params.yearMonth);
      const nextCredits = await getExtraCredits(env.DB, params.userId);
      return {
        ok: true,
        source: 'credit',
        remainingFree: Math.max(0, params.monthlyLimit - freeUsed),
        extraCredits: nextCredits,
      };
    }
  }

  const freeUsed = await getFreeUsed(env.DB, params.principalKey, params.yearMonth);
  return {
    ok: false,
    reason: params.userId ? 'QUOTA_EXCEEDED' : 'LOGIN_REQUIRED',
    remainingFree: Math.max(0, params.monthlyLimit - freeUsed),
    extraCredits: initialCredits,
  };
}

/** 質問（/api/judge）用：毎回クォータを消費する */
export async function consumePuzzleQuota(
  env: QuotaEnv,
  params: {
    principalKey: string;
    userId: string | null;
    gameId: string;
    puzzleId: string;
    yearMonth: string;
    monthlyLimit: number;
  }
): Promise<ConsumeResult> {
  return consumeMonthlyOrCredit(env, params);
}

/** 解答（/api/answer）用：(principal_key, puzzle_id) ごとに初回のみ無料、2回目以降は消費する */
export async function consumeAnswerQuota(
  env: QuotaEnv,
  params: {
    principalKey: string;
    userId: string | null;
    gameId: string;
    puzzleId: string;
    yearMonth: string;
    monthlyLimit: number;
  }
): Promise<ConsumeResult> {
  const now = new Date().toISOString();

  const inserted = await env.DB
    .prepare(
      `INSERT OR IGNORE INTO puzzle_first_free (principal_key, puzzle_id, used_at)
       VALUES (?, ?, ?)`
    )
    .bind(params.principalKey, params.puzzleId, now)
    .run();

  if ((inserted.meta?.changes ?? 0) > 0) {
    const freeUsed = await getFreeUsed(env.DB, params.principalKey, params.yearMonth);
    const extraCredits = params.userId ? await getExtraCredits(env.DB, params.userId) : 0;
    return {
      ok: true,
      source: 'first_answer_free',
      remainingFree: Math.max(0, params.monthlyLimit - freeUsed),
      extraCredits,
    };
  }

  return consumeMonthlyOrCredit(env, params);
}