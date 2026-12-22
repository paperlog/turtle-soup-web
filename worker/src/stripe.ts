import type { SessionUser } from './auth';
import { hmacSha256Hex, timingSafeEqualHex } from './crypto';

export interface StripeEnv {
  DB: D1Database;
  STRIPE_SECRET_KEY: string;
  STRIPE_WEBHOOK_SECRET: string;
  ALLOWED_ORIGIN: string;
}

const PACK_AMOUNT_JPY = 300;
const PACK_CREDITS = 500;
const SIGNATURE_TOLERANCE_SEC = 300;

interface StripeCustomerResponse {
  id: string;
}

interface StripeCheckoutSessionResponse {
  id: string;
  url: string | null;
}

interface StripeEventPayload {
  id: string;
  type: string;
  data: {
    object: {
      id: string;
      mode?: string;
      payment_status?: string;
      amount_total?: number | null;
      currency?: string | null;
      metadata?: Record<string, string | undefined> | null;
    };
  };
}

async function ensureStripeCustomer(env: StripeEnv, user: SessionUser): Promise<string> {
  if (user.stripeCustomerId) {
    return user.stripeCustomerId;
  }

  const params = new URLSearchParams({
    metadata: '',
  });
  params.delete('metadata');
  params.append('metadata[user_id]', user.id);
  if (user.email) {
    params.append('email', user.email);
  }

  const res = await fetch('https://api.stripe.com/v1/customers', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: params,
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Stripe customer creation failed: ${res.status} ${errText}`);
  }

  const customer = (await res.json()) as StripeCustomerResponse;
  const nowIso = new Date().toISOString();

  await env.DB
    .prepare('UPDATE users SET stripe_customer_id = ?, updated_at = ? WHERE id = ?')
    .bind(customer.id, nowIso, user.id)
    .run();

  return customer.id;
}

export async function handleCreateCheckout(
  request: Request,
  env: StripeEnv,
  user: SessionUser | null
): Promise<Response> {
  if (!user) {
    return new Response(
      JSON.stringify({ error: 'LOGIN_REQUIRED', message: '課金するにはGoogleログインが必要です。' }),
      { status: 401, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
    );
  }

  let returnUrl = env.ALLOWED_ORIGIN;
  try {
    const body = (await request.json()) as { returnUrl?: string };
    if (body?.returnUrl) {
      const target = new URL(body.returnUrl);
      const allowed = new URL(env.ALLOWED_ORIGIN);
      if (target.origin === allowed.origin) {
        returnUrl = target.toString();
      }
    }
  } catch {
    // ボディが空でも既定の returnUrl を使用
  }

  const customerId = await ensureStripeCustomer(env, user);

  const separator = returnUrl.includes('?') ? '&' : '?';
  const successUrl = `${returnUrl}${separator}checkout=success`;
  const cancelUrl = `${returnUrl}${separator}checkout=cancel`;

  const form = new URLSearchParams();
  form.append('mode', 'payment');
  form.append('customer', customerId);
  form.append('success_url', successUrl);
  form.append('cancel_url', cancelUrl);
  form.append('client_reference_id', user.id);
  form.append('metadata[user_id]', user.id);
  form.append('metadata[credits]', String(PACK_CREDITS));
  form.append('line_items[0][price_data][currency]', 'jpy');
  form.append('line_items[0][price_data][unit_amount]', String(PACK_AMOUNT_JPY));
  form.append('line_items[0][price_data][product_data][name]', '500枚パック（買い切り）');
  form.append('line_items[0][quantity]', '1');

  const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form,
  });

  if (!res.ok) {
    const errText = await res.text();
    return new Response(
      JSON.stringify({ error: 'CHECKOUT_FAILED', detail: errText }),
      { status: 502, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
    );
  }

  const session = (await res.json()) as StripeCheckoutSessionResponse;
  return new Response(JSON.stringify({ url: session.url, sessionId: session.id }), {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

async function verifyStripeSignature(
  rawBody: string,
  signatureHeader: string | null,
  webhookSecret: string
): Promise<boolean> {
  if (!signatureHeader) return false;

  let timestamp = '';
  const v1Signatures: string[] = [];

  for (const part of signatureHeader.split(',')) {
    const [k, v] = part.trim().split('=');
    if (k === 't' && v) timestamp = v;
    if (k === 'v1' && v) v1Signatures.push(v);
  }

  const tsNum = Number(timestamp);
  if (!timestamp || !Number.isFinite(tsNum) || v1Signatures.length === 0) {
    return false;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - tsNum) > SIGNATURE_TOLERANCE_SEC) {
    return false;
  }

  const signedPayload = `${timestamp}.${rawBody}`;
  const expectedHex = await hmacSha256Hex(webhookSecret, signedPayload);

  return v1Signatures.some((sig) => timingSafeEqualHex(sig.toLowerCase(), expectedHex.toLowerCase()));
}

export async function handleStripeWebhook(request: Request, env: StripeEnv): Promise<Response> {
  const rawBody = await request.text();
  const sigHeader = request.headers.get('Stripe-Signature');

  const valid = await verifyStripeSignature(rawBody, sigHeader, env.STRIPE_WEBHOOK_SECRET);
  if (!valid) {
    return new Response('Invalid signature', { status: 400 });
  }

  let event: StripeEventPayload;
  try {
    event = JSON.parse(rawBody) as StripeEventPayload;
  } catch {
    return new Response('Invalid JSON', { status: 400 });
  }

  const nowIso = new Date().toISOString();

  // 冪等性チェック（すでに処理済みの event_id は 200 で返して再送を止める）
  const inserted = await env.DB
    .prepare(
      `INSERT OR IGNORE INTO stripe_events (event_id, event_type, processed_at)
       VALUES (?, ?, ?)`
    )
    .bind(event.id, event.type, nowIso)
    .run();

  if ((inserted.meta.changes ?? 0) === 0) {
    return new Response(JSON.stringify({ received: true, duplicate: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object;
    const userId = session.metadata?.user_id;
    const isPaid = session.payment_status === 'paid' || session.payment_status === undefined;

    if (
      userId &&
      session.mode === 'payment' &&
      isPaid &&
      session.currency === 'jpy' &&
      session.amount_total === PACK_AMOUNT_JPY
    ) {
      await env.DB.batch([
        env.DB
          .prepare(
            `INSERT OR IGNORE INTO credit_orders
             (id, user_id, stripe_checkout_session_id, amount_jpy, credits_granted, created_at)
             VALUES (?, ?, ?, ?, ?, ?)`
          )
          .bind(crypto.randomUUID(), userId, session.id, PACK_AMOUNT_JPY, PACK_CREDITS, nowIso),
        env.DB
          .prepare(
            `UPDATE users
             SET extra_credits = extra_credits + ?, updated_at = ?
             WHERE id = ?`
          )
          .bind(PACK_CREDITS, nowIso, userId),
      ]);
    }
  }

  return new Response(JSON.stringify({ received: true }), {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}