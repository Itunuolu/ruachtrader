import { NextResponse } from 'next/server';

// Explicitly public: minimal liveness only.
export function GET(): NextResponse<{ status: 'live' }> {
  return NextResponse.json(
    { status: 'live' },
    { headers: { 'cache-control': 'no-store' }, status: 200 },
  );
}
