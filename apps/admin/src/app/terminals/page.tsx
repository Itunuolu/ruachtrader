import { getSession } from '@/lib/auth';
import { redirect } from 'next/navigation';
import SidebarLayout from '../sidebar-layout';
import { mockTerminalHosts, mockTerminalInstances, paginate } from '@/lib/data';
import TerminalListClient from './terminal-list-client';

export const dynamic = 'force-dynamic';

interface PageProps {
  searchParams: Promise<{ page?: string; status?: string }>;
}

export default async function TerminalsPage({
  searchParams,
}: PageProps): Promise<React.ReactElement> {
  const session = await getSession();
  if (!session) redirect('/login');

  const params = await searchParams;
  const page = Math.max(1, parseInt(params.page ?? '1', 10) || 1);
  const pageSize = 10;
  const statusFilter = params.status ?? 'all';

  let filtered = [...mockTerminalHosts];
  if (statusFilter !== 'all') {
    filtered = filtered.filter((h) => h.status === statusFilter);
  }
  const paginated = paginate(filtered, page, pageSize);

  return (
    <SidebarLayout role={session.role} userEmail={session.email} displayName={session.displayName}>
      <div className="page-header">
        <h1 className="page-title">Terminal Hosts</h1>
        <p className="page-description">Windows terminal infrastructure status</p>
      </div>

      <TerminalListClient
        hosts={paginated.items}
        instances={mockTerminalInstances}
        total={paginated.total}
        page={paginated.page}
        totalPages={paginated.totalPages}
        currentStatus={statusFilter}
      />
    </SidebarLayout>
  );
}
