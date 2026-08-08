import { getSession, canViewUserDetail } from '@/lib/auth';
import { redirect } from 'next/navigation';
import SidebarLayout from '../../sidebar-layout';
import { mockDeployments, paginate } from '@/lib/data';
import SupportDeploymentListClient from './deployment-list-client';

export const dynamic = 'force-dynamic';

interface PageProps {
  searchParams: Promise<{ q?: string; page?: string; status?: string }>;
}

export default async function SupportDeploymentsPage({
  searchParams,
}: PageProps): Promise<React.ReactElement> {
  const session = await getSession();
  if (!session) redirect('/login');
  if (!canViewUserDetail(session.role)) redirect('/dashboard');

  const params = await searchParams;
  const page = Math.max(1, parseInt(params.page ?? '1', 10) || 1);
  const pageSize = 10;
  const statusFilter = params.status ?? 'all';

  let filtered = [...mockDeployments];
  if (params.q) {
    const lq = params.q.toLowerCase();
    filtered = filtered.filter((d) => d.artifactName.toLowerCase().includes(lq));
  }
  if (statusFilter !== 'all') filtered = filtered.filter((d) => d.status === statusFilter);
  const paginated = paginate(filtered, page, pageSize);

  return (
    <SidebarLayout role={session.role} userEmail={session.email} displayName={session.displayName}>
      <div className="page-header">
        <h1 className="page-title">Support: Deployments</h1>
        <p className="page-description">Read-only deployment view</p>
      </div>

      <SupportDeploymentListClient
        deployments={paginated.items}
        total={paginated.total}
        page={paginated.page}
        totalPages={paginated.totalPages}
        currentQ={params.q ?? ''}
        currentStatus={statusFilter}
      />
    </SidebarLayout>
  );
}
