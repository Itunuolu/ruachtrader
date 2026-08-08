import { getSession } from '@/lib/auth';
import { redirect } from 'next/navigation';
import SidebarLayout from '../../sidebar-layout';
import { mockRiskIncidents, paginate } from '@/lib/data';
import RiskIncidentListClient from './risk-incident-list-client';

export const dynamic = 'force-dynamic';

interface PageProps {
  searchParams: Promise<{ page?: string; severity?: string; status?: string }>;
}

export default async function RiskIncidentsPage({
  searchParams,
}: PageProps): Promise<React.ReactElement> {
  const session = await getSession();
  if (!session) redirect('/login');

  const params = await searchParams;
  const page = Math.max(1, parseInt(params.page ?? '1', 10) || 1);
  const pageSize = 10;
  const severityFilter = params.severity ?? 'all';
  const statusFilter = params.status ?? 'all';

  let filtered = [...mockRiskIncidents];
  if (severityFilter !== 'all') filtered = filtered.filter((i) => i.severity === severityFilter);
  if (statusFilter !== 'all') filtered = filtered.filter((i) => i.status === statusFilter);

  const paginated = paginate(filtered, page, pageSize);

  return (
    <SidebarLayout role={session.role} userEmail={session.email} displayName={session.displayName}>
      <div className="page-header">
        <h1 className="page-title">Risk Incidents</h1>
        <p className="page-description">Supervisory risk monitoring alerts</p>
      </div>

      <RiskIncidentListClient
        incidents={paginated.items}
        total={paginated.total}
        page={paginated.page}
        totalPages={paginated.totalPages}
        currentSeverity={severityFilter}
        currentStatus={statusFilter}
      />
    </SidebarLayout>
  );
}
