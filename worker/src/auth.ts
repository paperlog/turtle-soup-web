import { randomTokenHex, sha256Hex } from './crypto';
import { getJstYearMonth } from './quota';

export interface AuthEnv {
  DB: D1Database;
  ANON_SALT: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  ALLOWED_ORIGIN: string;
}

export interface SessionUser {
  id: string;
  googleSub: string;
  email: string | null;
  stripeCustomerId: string | null;
  extraCredits: number;
}

export const WELCOME_BONUS_CREDITS = 50;

const SESSION_COOKIE_NAME = 'ts_session';
const OAUTH_STATE_COOKIE_NAME = 'ts_oauth_state';
const SESSION_TTL_SEC = 60 * 60 * 24 * 30; // 30日
const OAUTH_STATE_TTL_SEC = 60 * 10; // 10分

function parseCookies(cookieHeader: string | null): Record<string, string> {
  if (!cookieHeader) return {};
  const out: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    out[k] = decodeURIComponent(v);
  }
  return out;
}

function buildCookie(
  name: string,
  value: string,
  opts: { maxAge: number; httpOnly?: boolean; sameSite?: 'Lax' | 'None'; path?: string }
): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${opts.path ?? '/'}`,
    `Max-Age=${opts.maxAge}`,
    'Secure',
    `SameSite=${opts.sameSite ?? 'None'}`,
  ];
  if (opts.httpOnly !== false) parts.push('HttpOnly');
  return parts.join('; ');
}

function getCallbackUrl(request: Request): string {
  const url = new URL(request.url);
  return `${url.origin}/api/auth/google/callback`;
}

function safeReturnTo(raw: string | null, allowedOrigin: string): string {
  if (!raw) return allowedOrigin;
  try {
    const target = new URL(raw);
    const allowed = new URL(allowedOrigin);
    if (target.origin === allowed.origin) return target.toString();
  } catch {
    // 無効なURLはフォールバック
  }
  return allowedOrigin;
}

export async function handleGoogleAuthStart(request: Request, env: AuthEnv): Promise<Response> {
  const url = new URL(request.url);
  const returnTo = safeReturnTo(url.searchParams.get('return_to'), env.ALLOWED_ORIGIN);
  const state = randomTokenHex(16);
  const nonce = randomTokenHex(16);
  const statePayload = btoa(JSON.stringify({ state, nonce, returnTo }));

  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: getCallbackUrl(request),
    response_type: 'code',
    scope: 'openid email profile',
    state,
    nonce,
    prompt: 'select_account',
  });

  const headers = new Headers({
    Location: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
    'Set-Cookie': buildCookie(OAUTH_STATE_COOKIE_NAME, statePayload, {
      maxAge: OAUTH_STATE_TTL_SEC,
      path: '/api/auth',
      sameSite: 'None',
    }),
  });

  return new Response(null, { status: 302, headers });
}

interface GoogleTokenResponse {
  access_token?: string;
  id_token?: string;
  error?: string;
}

interface GoogleUserInfo {
  sub: string;
  email?: string;
  email_verified?: boolean;
}

export async function handleGoogleAuthCallback(request: Request, env: AuthEnv): Promise<Response> {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const returnedState = url.searchParams.get('state');
  const oauthError = url.searchParams.get('error');

  const cookies = parseCookies(request.headers.get('Cookie'));
  const rawStateCookie = cookies[OAUTH_STATE_COOKIE_NAME];

  const clearStateCookie = buildCookie(OAUTH_STATE_COOKIE_NAME, '', {
    maxAge: 0,
    path: '/api/auth',
    sameSite: 'None',
  });

  if (oauthError || !code || !returnedState || !rawStateCookie) {
    return new Response('Invalid OAuth callback parameters', {
      status: 400,
      headers: { 'Set-Cookie': clearStateCookie },
    });
  }

  let parsedState: { state?: string; returnTo?: string };
  try {
    parsedState = JSON.parse(atob(rawStateCookie));
  } catch {
    return new Response('Invalid OAuth state cookie', {
      status: 400,
      headers: { 'Set-Cookie': clearStateCookie },
    });
  }

  if (!parsedState.state || parsedState.state !== returnedState) {
    return new Response('OAuth state mismatch', {
      status: 400,
      headers: { 'Set-Cookie': clearStateCookie },
    });
  }

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: getCallbackUrl(request),
      grant_type: 'authorization_code',
    }),
  });

  if (!tokenRes.ok) {
    return new Response('Failed to exchange Google OAuth code', {
      status: 502,
      headers: { 'Set-Cookie': clearStateCookie },
    });
  }

  const tokenData = (await tokenRes.json()) as GoogleTokenResponse;
  if (!tokenData.access_token) {
    return new Response('Missing access token from Google', {
      status: 502,
      headers: { 'Set-Cookie': clearStateCookie },
    });
  }

  const userInfoRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });

  if (!userInfoRes.ok) {
    return new Response('Failed to fetch Google userinfo', {
      status: 502,
      headers: { 'Set-Cookie': clearStateCookie },
    });
  }

  const userInfo = (await userInfoRes.json()) as GoogleUserInfo;
  if (!userInfo.sub) {
    return new Response('Missing Google sub', {
      status: 502,
      headers: { 'Set-Cookie': clearStateCookie },
    });
  }

  const nowIso = new Date().toISOString();
  const existing = await env.DB
    .prepare('SELECT id FROM users WHERE google_sub = ?')
    .bind(userInfo.sub)
    .first<{ id: string }>();

  const userId = existing?.id ?? crypto.randomUUID();

  if (existing) {
    await env.DB
      .prepare('UPDATE users SET email = ?, updated_at = ? WHERE id = ?')
      .bind(userInfo.email ?? null, nowIso, userId)
      .run();
  } else {
    await env.DB
      .prepare(
        `INSERT INTO users (id, google_sub, email, stripe_customer_id, extra_credits, created_at, updated_at)
         VALUES (?, ?, ?, NULL, 0, ?, ?)`
      )
      .bind(userId, userInfo.sub, userInfo.email ?? null, nowIso, nowIso)
      .run();
  }

  const grantedBonus = await grantWelcomeBonusIfNeeded(env.DB, userId);

  // 任意: 同月・同IPの匿名利用があればログイン後枠へ引き継ぐ（最大値同期）
  const clientIp = request.headers.get('CF-Connecting-IP') ?? '0.0.0.0';
  const yearMonth = getJstYearMonth();
  const anonKey = `anon:${await sha256Hex(`${yearMonth}:${env.ANON_SALT}:${clientIp}`)}`;
  const userKey = `user:${userId}`;

  const anonUsage = await env.DB
    .prepare('SELECT free_used FROM monthly_usage WHERE principal_key = ? AND year_month = ?')
    .bind(anonKey, yearMonth)
    .first<{ free_used: number }>();

  if (anonUsage && anonUsage.free_used > 0) {
    await env.DB
      .prepare(
        `INSERT INTO monthly_usage (principal_key, year_month, free_used, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(principal_key, year_month) DO UPDATE
         SET free_used = MAX(monthly_usage.free_used, excluded.free_used),
             updated_at = excluded.updated_at`
      )
      .bind(userKey, yearMonth, anonUsage.free_used, nowIso)
      .run();
  }

  // セッション発行（DBには SHA-256 ハッシュのみ保存）
  const sessionToken = randomTokenHex(32);
  const tokenHash = await sha256Hex(sessionToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_SEC * 1000).toISOString();

  await env.DB
    .prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .bind(tokenHash, userId, expiresAt)
    .run();

  const sessionCookie = buildCookie(SESSION_COOKIE_NAME, sessionToken, {
    maxAge: SESSION_TTL_SEC,
    path: '/',
    sameSite: 'None',
  });

  const redirectTo = safeReturnTo(parsedState.returnTo ?? null, env.ALLOWED_ORIGIN);
  const headers = new Headers({ Location: redirectTo });
  headers.append('Set-Cookie', clearStateCookie);
  headers.append('Set-Cookie', sessionCookie);

  return new Response(null, { status: 302, headers });
}

export async function getSessionUser(request: Request, env: AuthEnv): Promise<SessionUser | null> {
  const cookies = parseCookies(request.headers.get('Cookie'));
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) return null;

  const tokenHash = await sha256Hex(token);
  const nowIso = new Date().toISOString();

  const row = await env.DB
    .prepare(
      `SELECT u.id, u.google_sub, u.email, u.stripe_customer_id, u.extra_credits
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`
    )
    .bind(tokenHash, nowIso)
    .first<{
      id: string;
      google_sub: string;
      email: string | null;
      stripe_customer_id: string | null;
      extra_credits: number;
    }>();

  if (!row) return null;

  return {
    id: row.id,
    googleSub: row.google_sub,
    email: row.email,
    stripeCustomerId: row.stripe_customer_id,
    extraCredits: row.extra_credits,
  };
}

export async function handleLogout(request: Request, env: AuthEnv): Promise<Response> {
  const cookies = parseCookies(request.headers.get('Cookie'));
  const token = cookies[SESSION_COOKIE_NAME];
  if (token) {
    const tokenHash = await sha256Hex(token);
    await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
  }

  const clearSessionCookie = buildCookie(SESSION_COOKIE_NAME, '', {
    maxAge: 0,
    path: '/',
    sameSite: 'None',
  });

  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Set-Cookie': clearSessionCookie,
    },
  });
}

/**
 * 初回ログイン特典（追加回答券50枚）を冪等に付与する。
 * 既に付与済みの場合は 0 を返す。
 */
export async function grantWelcomeBonusIfNeeded(
  db: D1Database,
  userId: string
): Promise<number> {
  // 1. 付与済みフラグをアトミックに 0 -> 1 へ更新できたか確認
  const updateResult = await db
    .prepare(
      `UPDATE users
       SET welcome_bonus_granted = 1
       WHERE id = ?1 AND welcome_bonus_granted = 0`
    )
    .bind(userId)
    .run();

  const changes = updateResult.meta?.changes ?? 0;
  if (changes === 0) {
    return 0;
  }

  // 2. 追加回答券を加算（users.extra_credits カラム構成に合わせて調整）
  await db
    .prepare(
      `UPDATE users
       SET extra_credits = COALESCE(extra_credits, 0) + ?2
       WHERE id = ?1`
    )
    .bind(userId, WELCOME_BONUS_CREDITS)
    .run();

  return WELCOME_BONUS_CREDITS;
}