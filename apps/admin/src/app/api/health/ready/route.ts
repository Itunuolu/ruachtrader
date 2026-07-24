import { NextResponse } from 'next/server';

// Explicitly public in M1: no dependency or environment detail.
export function GET(): NextResponse<{ status: 'ready' }> {
  return NextResponse.json(
    { status: 'ready' },
    { headers: { 'cache-control': 'no-store' }, status: 200 },
  );
}
