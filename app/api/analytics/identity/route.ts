import { NextResponse } from 'next/server';
import { analyticsDistinctId } from '@/lib/analytics/posthog/privacy';
import { getAuthenticatedUser } from '@/lib/save-my-move/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const user = await getAuthenticatedUser();
    return NextResponse.json({ distinctId: analyticsDistinctId(user?.id) });
  } catch {
    return NextResponse.json({ distinctId: null });
  }
}
