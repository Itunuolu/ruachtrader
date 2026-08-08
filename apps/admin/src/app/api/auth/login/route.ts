import { NextResponse } from 'next/server';
import { createSession } from '@/lib/auth';
import { authenticateStaff } from '@/lib/staff-api';

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const input: unknown = await request.json();
    if (typeof input !== 'object' || input === null) {
      return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
    }
    const { email, password } = input as Record<string, unknown>;
    if (
      typeof email !== 'string' ||
      typeof password !== 'string' ||
      email.length > 254 ||
      password.length > 1024
    ) {
      return NextResponse.json({ error: 'Email and password are required' }, { status: 400 });
    }

    const authentication = await authenticateStaff(email, password);
    if (!authentication) {
      return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
    }

    await createSession(authentication.accessToken, authentication.expiresIn);
    return NextResponse.json({ user: authentication.user });
  } catch {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  }
}
