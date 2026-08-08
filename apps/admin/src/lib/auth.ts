import { cookies } from 'next/headers';
import type { AdminRole, AdminUser } from './types';
import { fetchStaffProfile, revokeAccessToken } from './staff-api';

const SESSION_COOKIE = 'ruach_admin_access';
const REAUTH_COOKIE = 'ruach_admin_reauth';
const MAX_REAUTH_DURATION_SECONDS = 10 * 60;

export async function getSession(): Promise<AdminUser | null> {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get(SESSION_COOKIE)?.value;
  if (!accessToken) return null;

  const profile = await fetchStaffProfile(accessToken);
  if (!profile) return null;

  return {
    ...profile.user,
    sessionExpiresAt: profile.expiresAt,
  };
}

export async function requireAuth(allowedRoles?: AdminRole[]): Promise<AdminUser> {
  const session = await getSession();
  if (!session) throw new Error('Unauthorized');
  if (allowedRoles && !allowedRoles.includes(session.role)) throw new Error('Forbidden');
  return session;
}

export async function createSession(accessToken: string, expiresInSeconds: number): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, accessToken, {
    httpOnly: true,
    secure: true,
    sameSite: 'strict',
    path: '/',
    maxAge: expiresInSeconds,
  });
}

export async function destroySession(): Promise<void> {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get(SESSION_COOKIE)?.value;
  if (accessToken) {
    await revokeAccessToken(accessToken);
  }
  cookieStore.delete(SESSION_COOKIE);
  cookieStore.delete(REAUTH_COOKIE);
}

export async function verifyReauth(): Promise<boolean> {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get(SESSION_COOKIE)?.value;
  const reauthToken = cookieStore.get(REAUTH_COOKIE)?.value;
  if (!accessToken || !reauthToken) return false;

  const [sessionProfile, reauthProfile] = await Promise.all([
    fetchStaffProfile(accessToken),
    fetchStaffProfile(reauthToken),
  ]);
  return (
    sessionProfile !== null &&
    reauthProfile !== null &&
    sessionProfile.user.id === reauthProfile.user.id
  );
}

export async function setReauth(accessToken: string, expiresInSeconds: number): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(REAUTH_COOKIE, accessToken, {
    httpOnly: true,
    secure: true,
    sameSite: 'strict',
    path: '/',
    maxAge: Math.min(expiresInSeconds, MAX_REAUTH_DURATION_SECONDS),
  });
}

export function canViewUserDetail(role: AdminRole): boolean {
  return role === 'admin' || role === 'support';
}

export function canModifyUser(role: AdminRole): boolean {
  void role;
  return false;
}

export function canAccessCredentials(role: AdminRole): boolean {
  void role;
  return false;
}

export function canDownloadArtifact(role: AdminRole): boolean {
  void role;
  return false;
}

export function canModifyRole(role: AdminRole): boolean {
  void role;
  return false;
}

export function canSystemActions(role: AdminRole): boolean {
  void role;
  return false;
}

export function canViewAll(role: AdminRole): boolean {
  return role === 'admin' || role === 'support';
}
