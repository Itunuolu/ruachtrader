'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { AppUser, AdminRole } from '@/lib/types';

interface Props {
  users: AppUser[];
  total: number;
  page: number;
  totalPages: number;
  currentQ: string;
  currentStatus: string;
  role: AdminRole;
}

export default function UserListClient({
  users,
  total,
  page,
  totalPages,
  currentQ,
  currentStatus,
}: Props): React.ReactElement {
  const router = useRouter();

  function handleSearch(q: string) {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (currentStatus !== 'all') params.set('status', currentStatus);
    router.push(`/users?${params.toString()}`);
  }

  function handleStatusFilter(status: string) {
    const params = new URLSearchParams();
    if (currentQ) params.set('q', currentQ);
    if (status !== 'all') params.set('status', status);
    router.push(`/users?${params.toString()}`);
  }

  function handlePage(p: number) {
    const params = new URLSearchParams();
    if (currentQ) params.set('q', currentQ);
    if (currentStatus !== 'all') params.set('status', currentStatus);
    if (p > 1) params.set('page', p.toString());
    router.push(`/users?${params.toString()}`);
  }

  const statusLabel = (s: string) => {
    switch (s) {
      case 'active':
        return <span className="badge badge-success">Active</span>;
      case 'suspended':
        return <span className="badge badge-danger">Suspended</span>;
      case 'inactive':
        return <span className="badge badge-neutral">Inactive</span>;
      default:
        return <span className="badge badge-neutral">{s}</span>;
    }
  };

  return (
    <>
      <div className="toolbar">
        <input
          className="search-input"
          type="search"
          placeholder="Search users..."
          defaultValue={currentQ}
          onChange={(e) => handleSearch(e.target.value)}
        />
        <select
          className="select-input"
          value={currentStatus}
          onChange={(e) => handleStatusFilter(e.target.value)}
        >
          <option value="all">All Status</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
          <option value="inactive">Inactive</option>
        </select>
        <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
          {total} user{total !== 1 ? 's' : ''}
        </span>
      </div>

      <div className="table-container">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Status</th>
              <th>Verified</th>
              <th>Devices</th>
              <th>Accounts</th>
              <th>Deployments</th>
              <th>Created</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {users.length === 0 ? (
              <tr>
                <td colSpan={9}>
                  <div className="empty-state">
                    <p className="empty-state-text">No users found</p>
                  </div>
                </td>
              </tr>
            ) : (
              users.map((u) => (
                <tr key={u.id}>
                  <td>
                    <strong>{u.displayName}</strong>
                  </td>
                  <td>{u.email}</td>
                  <td>{statusLabel(u.status)}</td>
                  <td>
                    {u.emailVerified ? (
                      <span className="badge badge-success">Verified</span>
                    ) : (
                      <span className="badge badge-neutral">Pending</span>
                    )}
                  </td>
                  <td>{u.deviceCount}</td>
                  <td>{u.accountCount}</td>
                  <td>{u.deploymentCount}</td>
                  <td style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                    {new Date(u.createdAt).toLocaleDateString()}
                  </td>
                  <td>
                    <Link href={`/users/${u.id}`} className="btn btn-sm">
                      View
                    </Link>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="pagination">
          <button className="btn btn-sm" disabled={page <= 1} onClick={() => handlePage(page - 1)}>
            Previous
          </button>
          <span style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
            Page {page} of {totalPages}
          </span>
          <button
            className="btn btn-sm"
            disabled={page >= totalPages}
            onClick={() => handlePage(page + 1)}
          >
            Next
          </button>
        </div>
      )}
    </>
  );
}
