'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { AdminDeployment, FailedCommand } from '@/lib/types';

interface Props {
  deployments: AdminDeployment[];
  total: number;
  page: number;
  totalPages: number;
  currentQ: string;
  currentStatus: string;
  failedCommands: FailedCommand[];
}

export default function DeploymentListClient({
  deployments,
  total,
  page,
  totalPages,
  currentQ,
  currentStatus,
  failedCommands,
}: Props): React.ReactElement {
  const router = useRouter();

  function handleSearch(q: string) {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (currentStatus !== 'all') params.set('status', currentStatus);
    router.push(`/deployments?${params.toString()}`);
  }

  function handleStatusFilter(status: string) {
    const params = new URLSearchParams();
    if (currentQ) params.set('q', currentQ);
    if (status !== 'all') params.set('status', status);
    router.push(`/deployments?${params.toString()}`);
  }

  function handlePage(p: number) {
    const params = new URLSearchParams();
    if (currentQ) params.set('q', currentQ);
    if (currentStatus !== 'all') params.set('status', currentStatus);
    if (p > 1) params.set('page', p.toString());
    router.push(`/deployments?${params.toString()}`);
  }

  const statusBadge = (status: string) => {
    switch (status) {
      case 'running':
        return <span className="badge badge-success">Running</span>;
      case 'stopped':
        return <span className="badge badge-neutral">Stopped</span>;
      case 'failed':
        return <span className="badge badge-danger">Failed</span>;
      case 'provisioning':
        return <span className="badge badge-warning">Provisioning</span>;
      case 'pending':
        return <span className="badge badge-info">Pending</span>;
      case 'terminated':
        return <span className="badge badge-neutral">Terminated</span>;
      default:
        return <span className="badge badge-neutral">{status}</span>;
    }
  };

  const hasFailedCommand = (deploymentId: string) =>
    failedCommands.some((fc) => fc.deploymentId === deploymentId);

  return (
    <>
      <div className="toolbar">
        <input
          className="search-input"
          type="search"
          placeholder="Search deployments..."
          defaultValue={currentQ}
          onChange={(e) => handleSearch(e.target.value)}
        />
        <select
          className="select-input"
          value={currentStatus}
          onChange={(e) => handleStatusFilter(e.target.value)}
        >
          <option value="all">All Status</option>
          <option value="running">Running</option>
          <option value="stopped">Stopped</option>
          <option value="failed">Failed</option>
          <option value="provisioning">Provisioning</option>
          <option value="pending">Pending</option>
          <option value="terminated">Terminated</option>
        </select>
        <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
          {total} deployment{total !== 1 ? 's' : ''}
        </span>
      </div>

      <div className="table-container">
        <table>
          <thead>
            <tr>
              <th>EA</th>
              <th>Account</th>
              <th>Symbol</th>
              <th>TF</th>
              <th>Status</th>
              <th>Terminal</th>
              <th>EA Status</th>
              <th>User</th>
              <th>Created</th>
              <th>Issues</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {deployments.length === 0 ? (
              <tr>
                <td colSpan={11}>
                  <div className="empty-state">
                    <p className="empty-state-text">No deployments found</p>
                  </div>
                </td>
              </tr>
            ) : (
              deployments.map((d) => (
                <tr key={d.id}>
                  <td>
                    <Link href={`/deployments/${d.id}`}>
                      <strong>{d.artifactName}</strong>
                    </Link>
                  </td>
                  <td>{d.accountLabel}</td>
                  <td>{d.symbol}</td>
                  <td>{d.timeframe}</td>
                  <td>{statusBadge(d.status)}</td>
                  <td>
                    <span
                      className={`status-dot ${d.terminalStatus === 'online' ? 'online' : d.terminalStatus === 'connecting' ? 'connecting' : 'offline'}`}
                    />
                    {d.terminalStatus ?? '—'}
                  </td>
                  <td>
                    <span
                      className={`badge badge-${d.eaStatus === 'running' ? 'success' : 'neutral'}`}
                    >
                      {d.eaStatus ?? '—'}
                    </span>
                  </td>
                  <td style={{ fontSize: '0.8rem' }}>{d.userEmail}</td>
                  <td style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                    {new Date(d.createdAt).toLocaleDateString()}
                  </td>
                  <td>
                    {d.lastError ? (
                      <span className="badge badge-danger" title={d.lastError}>
                        Error
                      </span>
                    ) : hasFailedCommand(d.id) ? (
                      <span className="badge badge-warning">Failed Cmd</span>
                    ) : (
                      <span style={{ color: 'var(--text-muted)' }}>—</span>
                    )}
                  </td>
                  <td>
                    <Link href={`/deployments/${d.id}`} className="btn btn-sm">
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
