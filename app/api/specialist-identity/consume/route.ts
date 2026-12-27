import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  if (process.env.VERCEL_ENV !== 'production' && process.env.MTH_SPECIALIST_IDENTITY_SYNTHETIC === 'local-test') {
    const { postSpecialistConsume } = await import('@/lib/save-my-move/specialist-identity-endpoint');
    const result = postSpecialistConsume(body, process.env);
    return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
  }
  const { productionLinkingStatus, redeemProductionSpecialistAssertion } = await import('@/lib/save-my-move/specialist-identity-production');
  const gate = productionLinkingStatus(process.env);
  if (!gate.ok) {
    return NextResponse.json({ ok: false, reason: gate.reason }, { status: gate.status, headers: NO_STORE });
  }
  try {
    const { productionConsumePorts } = await import('@/lib/save-my-move/specialist-revocation-admin');
    const result = await redeemProductionSpecialistAssertion(body, process.env, productionConsumePorts(), Date.now());
    return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
  } catch {
    return NextResponse.json({ ok: false, reason: 'identity_store_unavailable' }, { status: 503, headers: NO_STORE });
  }
}
