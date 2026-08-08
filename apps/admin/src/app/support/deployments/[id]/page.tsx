import { getSession, canViewUserDetail } from '@/lib/auth';
import { redirect } from 'next/navigation';
import SidebarLayout from '../../../sidebar-layout';
import { mockDeployments, mockTerminalInstances, mockFailedCommands } from '@/lib/data';
import SupportDeploymentDetailClient from './deployment-detail-client';

export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function SupportDeploymentDetailPage({
  params,
}: PageProps): Promise<React.ReactElement> {
  const session = await getSession();
  if (!session) redirect('/login');
  if (!canViewUserDetail(session.role)) redirect('/dashboard');

  const { id } = await params;
  const dep = mockDeployments.find((d) => d.id === id);
  if (!dep) redirect('/support/deployments');

  const instance = mockTerminalInstances.find((ti) => ti.deploymentId === id);
  const failedCmds = mockFailedCommands.filter((fc) => fc.deploymentId === id);

  return (
    <SidebarLayout role={session.role} userEmail={session.email} displayName={session.displayName}>
      <SupportDeploymentDetailClient
        dep={dep}
        instance={instance ?? null}
        failedCmds={failedCmds}
      />
    </SidebarLayout>
  );
}
