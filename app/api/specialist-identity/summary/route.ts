import { NextResponse } from 'next/server';

import { createSummaryRateLimiter, handleSummaryRequest, NO_STORE_HEADERS } from '@/lib/save-my-move/network-summary';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const rateLimit = createSummaryRateLimiter();

/**
 * MTH-FINAL-004A: counts-only summary for My TrustHub (mth-network-summary/1).
 * Default off: MOVE_NETWORK_SUMMARY_ENABLED must be exactly "true" and the
 * existing Ask verify key must be configured, otherwise 404.
 */
export async function POST(request: Request) {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || request.headers.get('x-real-ip') || 'unknown';
  const result = await handleSummaryRequest({
    env: process.env,
    contentType: request.headers.get('content-type'),
    contentLength: request.headers.get('content-length'),
    readBody: () => request.text(),
    ip,
    nowMs: Date.now(),
    ports: async () => (await import('@/lib/save-my-move/network-summary-admin')).productionSummaryPorts(),
    rateLimit,
  });
  return NextResponse.json(result.body, { status: result.status, headers: NO_STORE_HEADERS });
}
