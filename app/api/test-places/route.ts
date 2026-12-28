import { NextRequest, NextResponse } from 'next/server';
import { GOOGLE_PLACES_INGESTION_DISABLED_REASON } from '@/lib/verification/third-party-content';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function verifyTestAuth(request: NextRequest): boolean {
  const adminSecret = process.env.ADMIN_SECRET?.trim();
  if (!adminSecret) return false;

  const headerSecret = request.headers.get('x-admin-secret')?.trim();
  const bearer = request.headers.get('authorization');
  const bearerSecret =
    bearer?.startsWith('Bearer ') ? bearer.slice(7).trim() : null;
  const querySecret = request.nextUrl.searchParams.get('secret')?.trim();

  return (
    headerSecret === adminSecret ||
    bearerSecret === adminSecret ||
    querySecret === adminSecret
  );
}

/**
 * Smoke-test Google Places API (New) from the Vercel server runtime.
 *
 * GET /api/test-places?secret=ADMIN_SECRET
 */
export async function GET(request: NextRequest) {
  if (!verifyTestAuth(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  return NextResponse.json(
    { ok: false, error: GOOGLE_PLACES_INGESTION_DISABLED_REASON },
    { status: 410 }
  );
}