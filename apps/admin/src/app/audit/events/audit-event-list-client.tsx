'use client';

import { useRouter } from 'next/navigation';
import type { AuditEvent } from '@/lib/types';

interface Props {
  events: AuditEvent[];
  total: number;
  page: number;
  totalPages: number;
  currentOutcome: string;
  currentAction: string;
}

export default function AuditEventListClient({
  events,
  total,
  page,
  totalPages,
  currentOutcome,
  currentAction,
}: Props): React.ReactElement {
  const router = useRouter();

  function applyFilters(outcome: string, action: string, p: number) {
    const params = new URLSearchParams();
    if (outcome !== 'all') params.set('outcome', outcome);
    if (action !== 'all') params.set('action', action);
    if (p > 1) params.set('page', p.toString());
    router.push(`/audit/events?${params.toString()}`);
  }

  function exportCSV() {
    const headers = ['Action', 'Actor', 'Target', 'Target ID', 'Outcome', 'Time', 'Metadata'];
    const rows = events.map((e) => [
      e.action,
      e.actorEmail,
      e.target,
      e.targetId ?? '',
      e.outcome,
      new Date(e.createdAt).toISOString(),
      JSON.stringify(e.metadata ?? {}),
    ]);
    const csv = [
      headers.join(','),
      ...rows.map((r) => r.map((v) => `"${v.replace(/"/g, '""')}"`).join(',')),
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `audit-events-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <div className="toolbar">
        <select
          className="select-input"
          value={currentOutcome}
          onChange={(e) => applyFilters(e.target.value, currentAction, 1)}
        >
          <option value="all">All Outcomes</option>
          <option value="success">Success</option>
          <option value="failure">Failure</option>
          <option value="blocked">Blocked</option>
        </select>
        <select
          className="select-input"
          value={currentAction}
          onChange={(e) => applyFilters(currentOutcome, e.target.value, 1)}
        >
          <option value="all">All Actions</option>
          <option value="user.">User Actions</option>
          <option value="deployment.">Deployment Actions</option>
          <option value="artifact.">Artifact Actions</option>
          <option value="auth.">Auth Actions</option>
        </select>
        <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
          {total} event{total !== 1 ? 's' : ''}
        </span>
        <button className="btn btn-sm export-btn" onClick={exportCSV}>
          Export CSV
        </button>
      </div>

      <div className="table-container">
        <table>
          <thead>
            <tr>
              <th>Action</th>
              <th>Actor</th>
              <th>Target</th>
              <th>ID</th>
              <th>Outcome</th>
              <th>Metadata</th>
              <th>Time</th>
            </tr>
          </thead>
          <tbody>
            {events.length === 0 ? (
              <tr>
                <td colSpan={7}>
                  <div className="empty-state">
                    <p className="empty-state-text">No audit events found</p>
                  </div>
                </td>
              </tr>
            ) : (
              events.map((e) => (
                <tr key={e.id}>
                  <td>
                    <code>{e.action}</code>
                  </td>
                  <td>{e.actorEmail}</td>
                  <td>{e.target}</td>
                  <td style={{ fontSize: '0.8rem' }}>
                    {e.targetId ? <code>{e.targetId}</code> : '—'}
                  </td>
                  <td>
                    <span
                      className={`badge badge-${e.outcome === 'success' ? 'success' : e.outcome === 'failure' ? 'danger' : 'warning'}`}
                    >
                      {e.outcome}
                    </span>
                  </td>
                  <td
                    style={{
                      fontSize: '0.75rem',
                      maxWidth: '150px',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {e.metadata
                      ? Object.entries(e.metadata)
                          .map(([k, v]) => `${k}: ${v}`)
                          .join('; ')
                      : '—'}
                  </td>
                  <td style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                    {new Date(e.createdAt).toLocaleString()}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="pagination">
          <button
            className="btn btn-sm"
            disabled={page <= 1}
            onClick={() => applyFilters(currentOutcome, currentAction, page - 1)}
          >
            Previous
          </button>
          <span style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
            Page {page} of {totalPages}
          </span>
          <button
            className="btn btn-sm"
            disabled={page >= totalPages}
            onClick={() => applyFilters(currentOutcome, currentAction, page + 1)}
          >
            Next
          </button>
        </div>
      )}
    </>
  );
}
