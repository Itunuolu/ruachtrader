'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { AdminDeployment } from '@/lib/types';

interface Props {
  deployments: AdminDeployment[];
  total: number;
  page: number;
  totalPages: number;
  currentQ: string;
  currentStatus: string;
}

export default function SupportDeploymentListClient({
  deployments,
  total,
  page,
  totalPages,
  currentQ,
  currentStatus,
}: Props): React.ReactElement {
  const router = useRouter();

  function applyFilters(q: string, status: string, p: number) {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (status !== 'all') params.set('status', status);
    if (p > 1) params.set('page', p.toString());
    router.push(`/support/deployments?${params.toString()}`);
  }

  return (
    <>
      <div className="toolbar">
        <input
          className="search-input"
          type="search"
          placeholder="Search..."
          defaultValue={currentQ}
          onChange={(e) => applyFilters(e.target.value, currentStatus, 1)}
        />
        <select
          className="select-input"
          value={currentStatus}
          onChange={(e) => applyFilters(currentQ, e.target.value, 1)}
        >
          <option value="all">All Status</option>
          <option value="running">Running</option>
          <option value="stopped">Stopped</option>
          <option value="failed">Failed</option>
          <option value="pending">Pending</option>
        </select>
        <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
          {total} deployment{total !== 1 ? 's' : ''}
        </span>
        <span className="badge badge-info">Read-Only</span>
      </div>

      <div className="table-container">
        <table>
          <thead>
            <tr>
              <th>EA</th>
              <th>User</th>
              <th>Account</th>
              <th>Symbol</th>
              <th>Status</th>
              <th>Terminal</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {deployments.map((d) => (
              <tr key={d.id}>
                <td>
                  <strong>{d.artifactName}</strong>
                </td>
                <td style={{ fontSize: '0.8rem' }}>{d.userEmail}</td>
                <td>{d.accountLabel}</td>
                <td>
                  {d.symbol} {d.timeframe}
                </td>
                <td>
                  <span
                    className={`badge badge-${d.status === 'running' ? 'success' : d.status === 'failed' ? 'danger' : 'neutral'}`}
                  >
                    {d.status}
                  </span>
                </td>
                <td>
                  <span
                    className={`status-dot ${d.terminalStatus === 'online' ? 'online' : 'offline'}`}
                  />
                  {d.terminalStatus ?? '—'}
                </td>
                <td>
                  <Link href={`/support/deployments/${d.id}`} className="btn btn-sm">
                    View
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="pagination">
          <button
            className="btn btn-sm"
            disabled={page <= 1}
            onClick={() => applyFilters(currentQ, currentStatus, page - 1)}
          >
            Previous
          </button>
          <span style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
            Page {page} of {totalPages}
          </span>
          <button
            className="btn btn-sm"
            disabled={page >= totalPages}
            onClick={() => applyFilters(currentQ, currentStatus, page + 1)}
          >
            Next
          </button>
        </div>
      )}
    </>
  );
}
