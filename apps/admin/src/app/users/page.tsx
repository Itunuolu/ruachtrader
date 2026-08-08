import { getSession } from '@/lib/auth';
import { redirect } from 'next/navigation';
import SidebarLayout from '../sidebar-layout';
import { paginate, searchUsers } from '@/lib/data';
import UserListClient from './user-list-client';

export const dynamic = 'force-dynamic';

interface PageProps {
  searchParams: Promise<{ q?: string; page?: string; status?: string }>;
}

export default async function UsersPage({ searchParams }: PageProps): Promise<React.ReactElement> {
  const session = await getSession();
  if (!session) redirect('/login');

  const params = await searchParams;
  const page = Math.max(1, parseInt(params.page ?? '1', 10) || 1);
  const pageSize = 10;
  const statusFilter = params.status ?? 'all';

  let filtered = searchUsers(params.q ?? '');
  if (statusFilter !== 'all') {
    filtered = filtered.filter((u) => u.status === statusFilter);
  }

  const paginated = paginate(filtered, page, pageSize);

  return (
    <SidebarLayout role={session.role} userEmail={session.email} displayName={session.displayName}>
      <div className="page-header">
        <h1 className="page-title">Users</h1>
        <p className="page-description">Manage platform users</p>
      </div>

      <UserListClient
        users={paginated.items}
        total={paginated.total}
        page={paginated.page}
        totalPages={paginated.totalPages}
        currentQ={params.q ?? ''}
        currentStatus={statusFilter}
        role={session.role}
      />
    </SidebarLayout>
  );
}
