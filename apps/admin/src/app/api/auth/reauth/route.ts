import { NextResponse } from 'next/server';
import { getSession, setReauth } from '@/lib/auth';
import { authenticateStaff, revokeAccessToken } from '@/lib/staff-api';

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const input: unknown = await request.json();
    const password =
      typeof input === 'object' && input !== null
        ? (input as Record<string, unknown>)['password']
        : undefined;
    if (typeof password !== 'string' || password.length === 0 || password.length > 1024) {
      return NextResponse.json({ error: 'Password required' }, { status: 400 });
    }

    const authentication = await authenticateStaff(session.email, password);
    if (!authentication || authentication.user.id !== session.id) {
      if (authentication) await revokeAccessToken(authentication.accessToken);
      return NextResponse.json({ error: 'Invalid password' }, { status: 403 });
    }

    await setReauth(authentication.accessToken, authentication.expiresIn);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  }
}
