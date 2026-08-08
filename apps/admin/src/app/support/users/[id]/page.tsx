import { getSession, canViewUserDetail } from '@/lib/auth';
import { redirect } from 'next/navigation';
import SidebarLayout from '../../../sidebar-layout';
import {
  mockUsers,
  mockDevices,
  mockAccounts,
  mockDeployments,
  mockTroubleshootingNotes,
} from '@/lib/data';
import SupportUserDetailClient from '../user-detail-client';

export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function SupportUserDetailPage({
  params,
}: PageProps): Promise<React.ReactElement> {
  const session = await getSession();
  if (!session) redirect('/login');
  if (!canViewUserDetail(session.role)) redirect('/dashboard');

  const { id } = await params;
  const user = mockUsers.find((u) => u.id === id);
  if (!user) redirect('/support/users');

  const devices = mockDevices.filter((d) => d.userId === id);
  const accounts = mockAccounts.filter((a) => a.userId === id);
  const deployments = mockDeployments.filter((d) => d.userId === id);
  const notes = mockTroubleshootingNotes;

  return (
    <SidebarLayout role={session.role} userEmail={session.email} displayName={session.displayName}>
      <SupportUserDetailClient
        user={user}
        devices={devices}
        accounts={accounts}
        deployments={deployments}
        notes={notes}
        currentAdminEmail={session.email}
        currentAdminId={session.id}
      />
    </SidebarLayout>
  );
}
