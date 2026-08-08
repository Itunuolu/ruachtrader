import type { AdminRole, AdminUser } from './types';

interface ApiTokenResponse {
  readonly accessToken: string;
  readonly expiresIn: number;
}

interface ApiProfileResponse {
  readonly id: string;
  readonly email: string;
  readonly displayName: string | null;
  readonly role: string;
  readonly status: string;
}

export interface StaffAuthentication {
  readonly accessToken: string;
  readonly expiresIn: number;
  readonly user: Omit<AdminUser, 'sessionExpiresAt'>;
}

export interface StaffProfile {
  readonly expiresAt: number;
  readonly user: Omit<AdminUser, 'sessionExpiresAt'>;
}

export function mapStaffRole(role: string): AdminRole | null {
  if (role === 'PLATFORM_ADMIN') return 'admin';
  if (role === 'SUPPORT_AGENT') return 'support';
  return null;
}

export function adminApiBaseUrl(source: Record<string, string | undefined> = process.env): string {
  const raw = source['NEXT_PUBLIC_API_BASE_URL'] ?? 'http://127.0.0.1:3001';
  const url = new URL(raw);
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error('Admin API URL must use HTTP or HTTPS');
  }
  if (source['NODE_ENV'] === 'production' && url.protocol !== 'https:') {
    throw new Error('Admin API URL must use HTTPS in production');
  }
  return url.toString().replace(/\/$/u, '');
}

function isTokenResponse(value: unknown): value is ApiTokenResponse {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate['accessToken'] === 'string' &&
    candidate['accessToken'].length > 0 &&
    typeof candidate['expiresIn'] === 'number' &&
    Number.isSafeInteger(candidate['expiresIn']) &&
    candidate['expiresIn'] > 0
  );
}

function toStaffUser(value: unknown): Omit<AdminUser, 'sessionExpiresAt'> | null {
  if (typeof value !== 'object' || value === null) return null;
  const profile = value as Partial<ApiProfileResponse>;
  const role = typeof profile.role === 'string' ? mapStaffRole(profile.role) : null;
  if (
    role === null ||
    profile.status !== 'ACTIVE' ||
    typeof profile.id !== 'string' ||
    typeof profile.email !== 'string'
  ) {
    return null;
  }
  return {
    id: profile.id,
    email: profile.email,
    displayName:
      typeof profile.displayName === 'string' && profile.displayName.length > 0
        ? profile.displayName
        : profile.email,
    role,
  };
}

export async function fetchStaffProfile(
  accessToken: string,
  fetchImplementation: typeof fetch = fetch,
): Promise<StaffProfile | null> {
  try {
    const response = await fetchImplementation(`${adminApiBaseUrl()}/v1/auth/me`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: 'no-store',
    });
    if (!response.ok) return null;
    const user = toStaffUser(await response.json());
    if (!user) return null;
    return {
      user,
      expiresAt: Date.now() + 15 * 60 * 1000,
    };
  } catch {
    return null;
  }
}

export async function authenticateStaff(
  email: string,
  password: string,
  fetchImplementation: typeof fetch = fetch,
): Promise<StaffAuthentication | null> {
  try {
    const response = await fetchImplementation(`${adminApiBaseUrl()}/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
      cache: 'no-store',
    });
    if (!response.ok) return null;

    const tokenResponse: unknown = await response.json();
    if (!isTokenResponse(tokenResponse)) return null;
    const profile = await fetchStaffProfile(tokenResponse.accessToken, fetchImplementation);
    if (!profile) {
      await revokeAccessToken(tokenResponse.accessToken, fetchImplementation);
      return null;
    }
    return {
      accessToken: tokenResponse.accessToken,
      expiresIn: tokenResponse.expiresIn,
      user: profile.user,
    };
  } catch {
    return null;
  }
}

export async function revokeAccessToken(
  accessToken: string,
  fetchImplementation: typeof fetch = fetch,
): Promise<void> {
  try {
    await fetchImplementation(`${adminApiBaseUrl()}/v1/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: 'no-store',
    });
  } catch {
    // Local cookie deletion still prevents reuse by this browser. The access token is short-lived.
  }
}
