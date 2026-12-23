import {
  type AuthEnv,
  getSessionUser,
  handleGoogleAuthCallback,
  handleGoogleAuthStart,
  handleLogout,
} from './auth';
import { sha256Hex } from './crypto';
import { PUZZLE_SECRETS } from './puzzles-secret';
import {
  consumeAnswerQuota,
  consumePuzzleQuota,
  FREE_QUOTA_ANON,
  FREE_QUOTA_AUTH,
  getJstYearMonth,
  type QuotaEnv,
} from './quota';
import { handleCreateCheckout, handleStripeWebhook, type StripeEnv } from './stripe';
import type { Env as BaseEnv, HistoryItem, Verdict } from './types';

export interface Env extends BaseEnv, AuthEnv, QuotaEnv, StripeEnv {}

// KV 未設定時のインメモリ・フォールバック（Isolate 単位の簡易保護）
const memoryRate = new Map<string, { count: number; resetAt: number }>();
const memoryDaily = new Map<string, number>();

function corsHeaders(env: Env, origin: string | null): HeadersInit {
  // 本番は設定された GitHub Pages Origin のみ許可
  const allow = origin && origin === env.ALLOWED_ORIGIN ? origin : env.ALLOWED_ORIGIN;
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Credentials': 'true',
    'Vary': 'Origin',
  };
}

function jsonResponse(
  body: unknown,
  status: number,
  env: Env,
  origin: string | null,
  extraHeaders?: HeadersInit
): Response {
  const headers = new Headers(corsHeaders(env, origin));
  headers.set('Content-Type', 'application/json; charset=utf-8');
  if (extraHeaders) {
    const extra = new Headers(extraHeaders);
    extra.forEach((v, k) => headers.set(k, v));
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function errorResponse(
  code: string,
  message: string,
  status: number,
  env: Env,
  origin: string | null,
  extra?: Record<string, unknown>
): Response {
  return jsonResponse({ error: { code, message }, ...extra }, status, env, origin);
}

async function resolveQuotaContext(
  request: Request,
  env: Env,
  user: Awaited<ReturnType<typeof getSessionUser>>
): Promise<{
  yearMonth: string;
  principalKey: string;
  monthlyLimit: number;
}> {
  const yearMonth = getJstYearMonth();
  const clientIp = request.headers.get('CF-Connecting-IP') ?? '0.0.0.0';
  const principalKey = user
    ? `user:${user.id}`
    : `anon:${await sha256Hex(`${yearMonth}:${env.ANON_SALT}:${clientIp}`)}`;
  const monthlyLimit = user ? FREE_QUOTA_AUTH : FREE_QUOTA_ANON;
  return { yearMonth, principalKey, monthlyLimit };
}

/** 1分あたりの IP/セッション レート制限 */
async function checkRateLimit(env: Env, key: string, limit: number): Promise<boolean> {
  const now = Date.now();
  const minuteBucket = Math.floor(now / 60_000);
  const kvKey = `rl:${key}:${minuteBucket}`;

  if (env.USAGE_KV) {
    const raw = await env.USAGE_KV.get(kvKey);
    const current = raw ? Number(raw) : 0;
    if (current >= limit) return false;
    await env.USAGE_KV.put(kvKey, String(current + 1), { expirationTtl: 120 });
    return true;
  }

  const entry = memoryRate.get(key);
  if (!entry || entry.resetAt <= now) {
    memoryRate.set(key, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= limit) return false;
  entry.count += 1;
  return true;
}

const ANSWER_THRESHOLD = 0.78;

async function evaluateAnswerSimilarity(
  env: Env,
  truth: string,
  answer: string
): Promise<{ similarity: number; feedback: string }> {
  const endpoint = 'https://generativelanguage.googleapis.com/v1beta/decisions';
  const input = [
    '以下の【真相】とプレイヤーの【解答】を比較し、核心となる理由や因果関係が一致している度合いを評価してください。',
    `【真相】\n${truth}`,
    `【解答】\n${answer}`,
  ].join('\n\n');

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': env.GEMINI_API_KEY,
    },
    body: JSON.stringify({
      model: 'gemini-decision-2',
      input,
      questions: {
        match: {
          type: 'noul',
          instructions: 'プレイヤーの解答は真相の核心と一致していますか？（一致するほど高い値）',
        },
      },
    }),
  });

  const bodyText = await res.text();
  if (!res.ok) {
    throw new Error(`Decisions API error: ${res.status} ${bodyText}`);
  }

  const data = JSON.parse(bodyText) as {
    answers?: Record<
      string,
      { noul?: number; probability?: number; confidence?: number; score?: number }
    >;
  };

  const match = data.answers?.match;
  const rawScore =
    match?.noul ?? match?.probability ?? match?.confidence ?? match?.score ?? 0;
  const similarity = Number(Math.max(0, Math.min(1, rawScore)).toFixed(2));

  return {
    similarity,
    feedback:
      similarity >= ANSWER_THRESHOLD
        ? '核心を捉えています。'
        : '核心の要素がまだ不足しています。',
  };
}

/** 日次サーキットブレーカ（月$10枠を超過しないための日次上限） */
async function checkDailyCircuit(env: Env, limit: number): Promise<boolean> {
  const day = new Date().toISOString().slice(0, 10);
  const kvKey = `daily:${day}`;

  if (env.USAGE_KV) {
    const raw = await env.USAGE_KV.get(kvKey);
    const current = raw ? Number(raw) : 0;
    if (current >= limit) return false;
    await env.USAGE_KV.put(kvKey, String(current + 1), { expirationTtl: 60 * 60 * 30 });
    return true;
  }

  const current = memoryDaily.get(day) ?? 0;
  if (current >= limit) return false;
  memoryDaily.set(day, current + 1);
  return true;
}

/** 関連度で足切りしたのち yes スコアを5段階にマッピング */
function mapScoresToVerdict(
  relevant: number,
  yes: number,
  relevanceThreshold: number
): { verdict: Verdict; confidence: number } {
  if (relevant < relevanceThreshold) {
    return { verdict: '関係ない', confidence: Number((1 - relevant).toFixed(2)) };
  }
  if (yes >= 0.8) return { verdict: 'はい', confidence: Number(yes.toFixed(2)) };
  if (yes >= 0.6) return { verdict: 'おそらくはい', confidence: Number(yes.toFixed(2)) };
  if (yes > 0.4) return { verdict: 'わからない', confidence: Number((1 - Math.abs(yes - 0.5) * 2).toFixed(2)) };
  if (yes > 0.2) return { verdict: 'おそらくいいえ', confidence: Number((1 - yes).toFixed(2)) };
  return { verdict: 'いいえ', confidence: Number((1 - yes).toFixed(2)) };
}

/**
 * Gemini Decisions API (`gemini-decision-2`) を1リクエストだけ呼び出し、
 * 関連度(relevant)と真偽(yes)の確率を取得する。
 */
async function callGeminiDecision(
  env: Env,
  puzzleStatement: string,
  puzzleTruth: string,
  history: HistoryItem[],
  question: string
): Promise<{ relevant: number; yes: number }> {
  const recentHistory = history
    .slice(-12)
    .map((h) => `Q${h.turn}: ${h.question} -> ${h.verdict}`)
    .join('\n');

  const contextText = [
    'あなたは水平思考クイズ（ウミガメのスープ）の厳密な判定器です。',
    '以下の【出題文】と【真相】だけに基づき、プレイヤーの【質問】を判定してください。',
    `【出題文】\n${puzzleStatement}`,
    `【真相】\n${puzzleTruth}`,
    recentHistory ? `【直近の履歴】\n${recentHistory}` : '',
    `【質問】\n${question}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const endpoint = 'https://generativelanguage.googleapis.com/v1beta/decisions';

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': env.GEMINI_API_KEY,
    },
    body: JSON.stringify({
      model: 'gemini-decision-2',
      input: contextText,
      questions: {
        relevant: {
          type: 'noul',
          instructions: 'この質問は真相の解明に関係がありますか？（無関係・メタ質問・前提と無関係なら false）',
        },
        yes: {
          type: 'noul',
          instructions: 'この質問に対する答えは真相に基づき「はい」ですか？',
        },
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gemini Decisions API error: ${res.status} ${errText.slice(0, 200)}`);
  }

  const data = (await res.json()) as {
    answers?: Record<string, { noul?: number; confidence?: number }>;
  };

  const relevant = data.answers?.relevant?.noul ?? data.answers?.relevant?.confidence ?? 0.5;
  const yes = data.answers?.yes?.noul ?? data.answers?.yes?.confidence ?? 0.5;

  return {
    relevant: Math.max(0, Math.min(1, relevant)),
    yes: Math.max(0, Math.min(1, yes)),
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');

    // CORS プリフライト
    if (request.method === 'OPTIONS') {
      if (origin && origin !== env.ALLOWED_ORIGIN) {
        return new Response(null, { status: 403 });
      }
      return new Response(null, { status: 204, headers: corsHeaders(env, origin) });
    }

    // Stripe Webhook は Origin なし・署名検証で認証
    if (request.method === 'POST' && url.pathname === '/api/stripe/webhook') {
      return handleStripeWebhook(request, env);
    }

    // 本番 Origin 検証（Origin が付与されるブラウザ通信を厳密に制限）
    if (origin && origin !== env.ALLOWED_ORIGIN) {
      return errorResponse('INVALID_INPUT', '許可されていない Origin です。', 403, env, origin);
    }

    // Google OAuth ルート
    if (request.method === 'GET' && url.pathname === '/api/auth/google') {
      return handleGoogleAuthStart(request, env);
    }
    if (request.method === 'GET' && url.pathname === '/api/auth/google/callback') {
      return handleGoogleAuthCallback(request, env);
    }
    if (request.method === 'POST' && url.pathname === '/api/auth/logout') {
      const logoutRes = await handleLogout(request, env);
      const headers = new Headers(corsHeaders(env, origin));
      headers.set('Content-Type', 'application/json; charset=utf-8');
      const setCookie = logoutRes.headers.get('Set-Cookie');
      if (setCookie) headers.set('Set-Cookie', setCookie);
      return new Response(logoutRes.body, { status: logoutRes.status, headers });
    }

    const user = await getSessionUser(request, env);

    // 現在のログイン状態と残枠
    if (request.method === 'GET' && url.pathname === '/api/quota') {
      const { yearMonth, principalKey, monthlyLimit } = await resolveQuotaContext(request, env, user);

      const row = await env.DB
        .prepare('SELECT free_used FROM monthly_usage WHERE principal_key = ? AND year_month = ?')
        .bind(principalKey, yearMonth)
        .first<{ free_used: number }>();

      const freeUsed = row?.free_used ?? 0;
      return jsonResponse(
        {
          authenticated: Boolean(user),
          email: user?.email ?? null,
          yearMonth,
          freeUsed,
          freeLimit: monthlyLimit,
          remainingFree: Math.max(0, monthlyLimit - freeUsed),
          extraCredits: user?.extraCredits ?? 0,
        },
        200,
        env,
        origin
      );
    }

    // 150円/500枚 Checkout 開始
    if (request.method === 'POST' && url.pathname === '/api/billing/checkout') {
      const checkoutRes = await handleCreateCheckout(request, env, user);
      const bodyText = await checkoutRes.text();
      return new Response(bodyText, {
        status: checkoutRes.status,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          ...corsHeaders(env, origin),
        },
      });
    }

    if (request.method !== 'POST') {
      return errorResponse('NOT_FOUND', 'POST のみ対応しています。', 405, env, origin);
    }

    // 真相開示エンドポイント
    if (url.pathname === '/api/reveal') {
      const body = (await request.json().catch(() => null)) as { puzzleId?: string } | null;
      const puzzle = body?.puzzleId ? PUZZLE_SECRETS[body.puzzleId] : undefined;
      if (!puzzle) {
        return errorResponse('NOT_FOUND', '指定された問題が見つかりません。', 404, env, origin);
      }
      return jsonResponse({ puzzleId: puzzle.id, truth: puzzle.truth }, 200, env, origin);
    }

    // 解答判定エンドポイント（同一 principal_key × puzzle_id の初回のみ無料）
    if (url.pathname === '/api/answer') {
      const maxChars = Number(env.MAX_QUESTION_CHARS || '120');
      const rateLimit = Number(env.RATE_LIMIT_PER_MIN || '20');
      const dailyLimit = Number(env.DAILY_REQUEST_LIMIT || '4000');

      let payload: {
        gameId?: string;
        puzzleId?: string;
        answer?: string;
        history?: HistoryItem[];
      };
      try {
        payload = await request.json();
      } catch {
        return errorResponse('INVALID_INPUT', 'JSON の形式が不正です。', 400, env, origin);
      }

      const gameId = typeof payload.gameId === 'string' ? payload.gameId.trim() : '';
      const puzzleId = typeof payload.puzzleId === 'string' ? payload.puzzleId.trim() : '';
      const answer = typeof payload.answer === 'string' ? payload.answer.trim() : '';
      const history = Array.isArray(payload.history) ? payload.history : [];

      if (!gameId || !puzzleId || !answer) {
        return errorResponse('INVALID_INPUT', '必須パラメータが不足しています。', 400, env, origin);
      }
      if (answer.length > maxChars) {
        return errorResponse(
          'INVALID_INPUT',
          `解答は ${maxChars} 文字以内で入力してください。`,
          400,
          env,
          origin
        );
      }

      const puzzle = PUZZLE_SECRETS[puzzleId];
      if (!puzzle) {
        return errorResponse('NOT_FOUND', '指定された問題が見つかりません。', 404, env, origin);
      }

      const clientIp = request.headers.get('CF-Connecting-IP') ?? 'unknown';
      const rateOk = await checkRateLimit(env, `${clientIp}:${gameId}`, rateLimit);
      if (!rateOk) {
        return errorResponse(
          'RATE_LIMITED',
          'リクエストが多すぎます。1分ほど待ってから再試行してください。',
          429,
          env,
          origin
        );
      }

      const { yearMonth, principalKey, monthlyLimit } = await resolveQuotaContext(request, env, user);
      const quota = await consumeAnswerQuota(env, {
        principalKey,
        userId: user?.id ?? null,
        gameId,
        puzzleId,
        yearMonth,
        monthlyLimit,
      });
      if (!quota.ok) {
        const status = quota.reason === 'LOGIN_REQUIRED' ? 401 : 402;
        return errorResponse(quota.reason, '利用枠の上限に達しました。', status, env, origin, {
          remainingFree: quota.remainingFree,
          extraCredits: quota.extraCredits,
        });
      }

      const dailyOk = await checkDailyCircuit(env, dailyLimit);
      if (!dailyOk) {
        return errorResponse(
          'CIRCUIT_OPEN',
          '本日のAPI利用上限に達しました。明日以降にお試しください。',
          503,
          env,
          origin
        );
      }

      try {
        const { similarity, feedback } = await evaluateAnswerSimilarity(
          env,
          puzzle.truth,
          answer
        );
        const correct = similarity >= ANSWER_THRESHOLD;
        const turn = history.length + 1;

        return jsonResponse(
          { correct, similarity, feedback, turn, quota },
          200,
          env,
          origin
        );
      } catch (err) {
        console.error('ANSWER_EVAL_ERROR:', err instanceof Error ? err.stack ?? err.message : String(err));
        return errorResponse(
          'UPSTREAM_ERROR',
          '判定APIとの通信に失敗しました。時間をおいて再試行してください。',
          502,
          env,
          origin
        );
      }
    }

    // 判定エンドポイント（質問は毎回クォータ消費）
    if (url.pathname !== '/api/judge') {
      return errorResponse('NOT_FOUND', 'エンドポイントが存在しません。', 404, env, origin);
    }

    const maxChars = Number(env.MAX_QUESTION_CHARS || '120');
    const rateLimit = Number(env.RATE_LIMIT_PER_MIN || '20');
    const dailyLimit = Number(env.DAILY_REQUEST_LIMIT || '4000');
    const relevanceThreshold = Number(env.RELEVANCE_THRESHOLD || '0.35');

    let payload: {
      gameId?: string;
      puzzleId?: string;
      question?: string;
      history?: HistoryItem[];
    };
    try {
      payload = await request.json();
    } catch {
      return errorResponse('INVALID_INPUT', 'JSON の形式が不正です。', 400, env, origin);
    }

    const gameId = typeof payload.gameId === 'string' ? payload.gameId.trim() : '';
    const puzzleId = typeof payload.puzzleId === 'string' ? payload.puzzleId.trim() : '';
    const question = typeof payload.question === 'string' ? payload.question.trim() : '';
    const history = Array.isArray(payload.history) ? payload.history : [];

    if (!gameId || !puzzleId || !question) {
      return errorResponse('INVALID_INPUT', '必須パラメータが不足しています。', 400, env, origin);
    }
    if (question.length > maxChars) {
      return errorResponse(
        'INVALID_INPUT',
        `質問は ${maxChars} 文字以内で入力してください。`,
        400,
        env,
        origin
      );
    }

    const puzzle = PUZZLE_SECRETS[puzzleId];
    if (!puzzle) {
      return errorResponse('NOT_FOUND', '指定された問題が見つかりません。', 404, env, origin);
    }

    // IP / セッション単位レート制限
    const clientIp = request.headers.get('CF-Connecting-IP') ?? 'unknown';
    const rateOk = await checkRateLimit(env, `${clientIp}:${gameId}`, rateLimit);
    if (!rateOk) {
      return errorResponse(
        'RATE_LIMITED',
        'リクエストが多すぎます。1分ほど待ってから再試行してください。',
        429,
        env,
        origin
      );
    }

    const { yearMonth, principalKey, monthlyLimit } = await resolveQuotaContext(request, env, user);
    const quota = await consumePuzzleQuota(env, {
      principalKey,
      userId: user?.id ?? null,
      gameId,
      puzzleId,
      yearMonth,
      monthlyLimit,
    });
    if (!quota.ok) {
      const status = quota.reason === 'LOGIN_REQUIRED' ? 401 : 402;
      return errorResponse(quota.reason, '利用枠の上限に達しました。', status, env, origin, {
        remainingFree: quota.remainingFree,
        extraCredits: quota.extraCredits,
      });
    }

    // 日次サーキットブレーカ
    const dailyOk = await checkDailyCircuit(env, dailyLimit);
    if (!dailyOk) {
      return errorResponse(
        'CIRCUIT_OPEN',
        '本日のAPI利用上限に達しました。明日以降にお試しください。',
        503,
        env,
        origin
      );
    }

    try {
      const { relevant, yes } = await callGeminiDecision(
        env,
        puzzle.statement,
        puzzle.truth,
        history,
        question
      );
      const { verdict, confidence } = mapScoresToVerdict(relevant, yes, relevanceThreshold);
      const turn = history.length + 1;
      return jsonResponse(
        { verdict, confidence, turn, quota },
        200,
        env,
        origin
      );
    } catch {
      return errorResponse(
        'UPSTREAM_ERROR',
        '判定APIとの通信に失敗しました。時間をおいて再試行してください。',
        502,
        env,
        origin
      );
    }
  },
};