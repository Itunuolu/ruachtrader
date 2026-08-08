import { getSession } from '@/lib/auth';
import { redirect } from 'next/navigation';
import SidebarLayout from '../../sidebar-layout';
import { mockAuditEvents, paginate } from '@/lib/data';
import AuditEventListClient from './audit-event-list-client';

export const dynamic = 'force-dynamic';

interface PageProps {
  searchParams: Promise<{ page?: string; outcome?: string; action?: string }>;
}

export default async function AuditEventsPage({
  searchParams,
}: PageProps): Promise<React.ReactElement> {
  const session = await getSession();
  if (!session) redirect('/login');

  const params = await searchParams;
  const page = Math.max(1, parseInt(params.page ?? '1', 10) || 1);
  const pageSize = 10;
  const outcomeFilter = params.outcome ?? 'all';
  const actionFilter = params.action ?? 'all';

  let filtered = [...mockAuditEvents];
  if (outcomeFilter !== 'all') filtered = filtered.filter((e) => e.outcome === outcomeFilter);
  if (actionFilter !== 'all') filtered = filtered.filter((e) => e.action.includes(actionFilter));

  const paginated = paginate(filtered, page, pageSize);

  return (
    <SidebarLayout role={session.role} userEmail={session.email} displayName={session.displayName}>
      <div className="page-header">
        <h1 className="page-title">Audit Events</h1>
        <p className="page-description">Track all sensitive actions on the platform</p>
      </div>

      <AuditEventListClient
        events={paginated.items}
        total={paginated.total}
        page={paginated.page}
        totalPages={paginated.totalPages}
        currentOutcome={outcomeFilter}
        currentAction={actionFilter}
      />
    </SidebarLayout>
  );
}
