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
    gameId: string;
    puzzleId: string;
    userId: string | null;
    clientIp: string;
  }
): Promise<ConsumeResult> {
  const db = env.DB;
  const yearMonth = getJstYearMonth();
  const nowIso = new Date().toISOString();

  const isAuthenticated = params.userId !== null;
  const principalKey = isAuthenticated
    ? `user:${params.userId}`
    : `anon:${await sha256Hex(`${yearMonth}:${env.ANON_SALT}:${params.clientIp}`)}`;
  const monthlyLimit = isAuthenticated ? FREE_QUOTA_AUTH : FREE_QUOTA_ANON;

  const existing = await db
    .prepare('SELECT source FROM puzzle_consumptions WHERE game_id = ?')
    .bind(params.gameId)
    .first<{ source: 'free' | 'credit' }>();

  if (existing) {
    const usage = await db
      .prepare('SELECT free_used FROM monthly_usage WHERE principal_key = ? AND year_month = ?')
      .bind(principalKey, yearMonth)
      .first<{ free_used: number }>();
    const extraCredits = isAuthenticated ? await getExtraCredits(db, params.userId!) : 0;
    return {
      ok: true,
      source: 'already_consumed',
      remainingFree: Math.max(0, monthlyLimit - (usage?.free_used ?? 0)),
      extraCredits,
    };
  }

  await db
    .prepare(
      `INSERT INTO monthly_usage (principal_key, year_month, free_used, updated_at)
       VALUES (?, ?, 0, ?)
       ON CONFLICT(principal_key, year_month) DO NOTHING`
    )
    .bind(principalKey, yearMonth, nowIso)
    .run();

  const freeInc = await db
    .prepare(
      `UPDATE monthly_usage
       SET free_used = free_used + 1, updated_at = ?
       WHERE principal_key = ? AND year_month = ? AND free_used < ?`
    )
    .bind(nowIso, principalKey, yearMonth, monthlyLimit)
    .run();

  if ((freeInc.meta.changes ?? 0) > 0) {
    await db
      .prepare(
        `INSERT OR IGNORE INTO puzzle_consumptions
         (game_id, principal_key, user_id, puzzle_id, source, year_month, created_at)
         VALUES (?, ?, ?, ?, 'free', ?, ?)`
      )
      .bind(params.gameId, principalKey, params.userId, params.puzzleId, yearMonth, nowIso)
      .run();

    const usage = await db
      .prepare('SELECT free_used FROM monthly_usage WHERE principal_key = ? AND year_month = ?')
      .bind(principalKey, yearMonth)
      .first<{ free_used: number }>();
    const extraCredits = isAuthenticated ? await getExtraCredits(db, params.userId!) : 0;

    return {
      ok: true,
      source: 'free',
      remainingFree: Math.max(0, monthlyLimit - (usage?.free_used ?? monthlyLimit)),
      extraCredits,
    };
  }

  if (!isAuthenticated) {
    return { ok: false, reason: 'LOGIN_REQUIRED', remainingFree: 0, extraCredits: 0 };
  }

  const creditDec = await db
    .prepare(
      `UPDATE users
       SET extra_credits = extra_credits - 1, updated_at = ?
       WHERE id = ? AND extra_credits > 0`
    )
    .bind(nowIso, params.userId)
    .run();

  if ((creditDec.meta.changes ?? 0) > 0) {
    await db
      .prepare(
        `INSERT OR IGNORE INTO puzzle_consumptions
         (game_id, principal_key, user_id, puzzle_id, source, year_month, created_at)
         VALUES (?, ?, ?, ?, 'credit', ?, ?)`
      )
      .bind(params.gameId, principalKey, params.userId, params.puzzleId, yearMonth, nowIso)
      .run();

    const extraCredits = await getExtraCredits(db, params.userId!);
    return { ok: true, source: 'credit', remainingFree: 0, extraCredits };
  }

  return { ok: false, reason: 'QUOTA_EXCEEDED', remainingFree: 0, extraCredits: 0 };
}

async function getExtraCredits(db: D1Database, userId: string): Promise<number> {
  const row = await db
    .prepare('SELECT extra_credits FROM users WHERE id = ?')
    .bind(userId)
    .first<{ extra_credits: number }>();
  return row?.extra_credits ?? 0;
}