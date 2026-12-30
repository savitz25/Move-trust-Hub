import { NextResponse } from 'next/server';
import { BBB_INGESTION_DISABLED_MESSAGE } from '@/lib/verification/bbb-ingestion';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DISABLED = {
  ok: false,
  disabled: true,
  status: 'disabled',
  error: BBB_INGESTION_DISABLED_MESSAGE,
} as const;

export async function GET() {
  return NextResponse.json(DISABLED, { status: 410 });
}

export async function POST() {
  return NextResponse.json(DISABLED, { status: 410 });
}
