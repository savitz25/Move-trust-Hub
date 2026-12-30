import { NextResponse } from 'next/server';

import { supabaseAuthCookieNames } from '@/lib/supabase/auth-cookies';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };

function json(body: Record<string, unknown>, status: number) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

function applyCookie(
  response: NextResponse,
  name: string,
  value: string,
  options?: Record<string, unknown>,
) {
  const sameSiteRaw = options?.sameSite;
  const sameSite =
    sameSiteRaw === true
      ? 'strict'
      : sameSiteRaw === false
        ? undefined
        : ((sameSiteRaw as 'lax' | 'strict' | 'none' | undefined) ?? 'lax');
  response.cookies.set({
    name,
    value,
    path: typeof options?.path === 'string' ? options.path : '/',
    sameSite,
    secure: typeof options?.secure === 'boolean' ? options.secure : true,
    httpOnly: typeof options?.httpOnly === 'boolean' ? options.httpOnly : true,
    maxAge: typeof options?.maxAge === 'number' ? options.maxAge : undefined,
    expires: options?.expires instanceof Date ? options.expires : undefined,
  });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  if (process.env.VERCEL_ENV !== 'production' && process.env.MTH_SPECIALIST_IDENTITY_SYNTHETIC === 'local-test') {
    const { postSpecialistConsume } = await import('@/lib/save-my-move/specialist-identity-endpoint');
    const result = postSpecialistConsume(body, process.env);
    return json(result.body, result.status);
  }
  const { productionLinkingStatus, redeemProductionSpecialistAssertion } = await import('@/lib/save-my-move/specialist-identity-production');
  const gate = productionLinkingStatus(process.env);
  if (!gate.ok) {
    return json({ ok: false, reason: gate.reason }, gate.status);
  }
  try {
    const { productionConsumePorts, productionSessionIssuePorts } = await import('@/lib/save-my-move/specialist-revocation-admin');
    const result = await redeemProductionSpecialistAssertion(body, process.env, productionConsumePorts(), Date.now());
    if (result.status !== 200) {
      return json(result.body, result.status);
    }
    const { issueConsumeSession } = await import('@/lib/save-my-move/specialist-identity-session');
    const issued = await issueConsumeSession(result, productionSessionIssuePorts());
    if (!issued.issued) {
      return json({ ok: false, reason: 'session_unavailable' }, 503);
    }
    const response = json(result.body, 200);
    for (const name of supabaseAuthCookieNames(issued.cookies.map((cookie) => cookie.name))) {
      const cookie = issued.cookies.find((item) => item.name === name);
      if (cookie) applyCookie(response, cookie.name, cookie.value, cookie.options);
    }
    return response;
  } catch {
    return json({ ok: false, reason: 'identity_store_unavailable' }, 503);
  }
}
