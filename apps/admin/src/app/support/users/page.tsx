import { getSession, canViewUserDetail } from '@/lib/auth';
import { redirect } from 'next/navigation';
import SidebarLayout from '../../sidebar-layout';
import { mockUsers } from '@/lib/data';

export const dynamic = 'force-dynamic';

interface PageProps {
  searchParams: Promise<{ q?: string }>;
}

export default async function SupportUsersPage({
  searchParams,
}: PageProps): Promise<React.ReactElement> {
  const session = await getSession();
  if (!session) redirect('/login');
  if (!canViewUserDetail(session.role)) redirect('/dashboard');

  const params = await searchParams;
  const q = params.q ?? '';
  let filtered = [...mockUsers];
  if (q) {
    const lq = q.toLowerCase();
    filtered = filtered.filter(
      (u) => u.email.toLowerCase().includes(lq) || u.displayName.toLowerCase().includes(lq),
    );
  }

  return (
    <SidebarLayout role={session.role} userEmail={session.email} displayName={session.displayName}>
      <div className="page-header">
        <h1 className="page-title">Support: Users</h1>
        <p className="page-description">
          Read-only user view — no credentials or role modification
        </p>
      </div>

      <div className="toolbar">
        <form action="/support/users" method="GET">
          <input
            className="search-input"
            type="search"
            name="q"
            placeholder="Search users..."
            defaultValue={q}
          />
        </form>
        <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
          {filtered.length} user{filtered.length !== 1 ? 's' : ''}
        </span>
      </div>

      <div className="table-container">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Status</th>
              <th>Devices</th>
              <th>Accounts</th>
              <th>Deployments</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((u) => (
              <tr key={u.id}>
                <td>
                  <strong>{u.displayName}</strong>
                </td>
                <td>{u.email}</td>
                <td>
                  <span
                    className={`badge badge-${u.status === 'active' ? 'success' : u.status === 'suspended' ? 'danger' : 'neutral'}`}
                  >
                    {u.status}
                  </span>
                </td>
                <td>{u.deviceCount}</td>
                <td>{u.accountCount}</td>
                <td>{u.deploymentCount}</td>
                <td>
                  <a href={`/support/users/${u.id}`} className="btn btn-sm">
                    View
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </SidebarLayout>
  );
}
