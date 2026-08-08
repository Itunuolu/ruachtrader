import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';

export async function POST(): Promise<NextResponse> {
  try {
    await requireAuth();
    return NextResponse.json(
      { error: 'Audit mutations must be performed by the authoritative API' },
      { status: 501 },
    );
  } catch {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
}
