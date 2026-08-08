'use client';

import { useRouter } from 'next/navigation';
import type { RiskIncident } from '@/lib/types';

interface Props {
  incidents: RiskIncident[];
  total: number;
  page: number;
  totalPages: number;
  currentSeverity: string;
  currentStatus: string;
}

export default function RiskIncidentListClient({
  incidents,
  total,
  page,
  totalPages,
  currentSeverity,
  currentStatus,
}: Props): React.ReactElement {
  const router = useRouter();

  function applyFilters(severity: string, status: string, p: number) {
    const params = new URLSearchParams();
    if (severity !== 'all') params.set('severity', severity);
    if (status !== 'all') params.set('status', status);
    if (p > 1) params.set('page', p.toString());
    router.push(`/risk/incidents?${params.toString()}`);
  }

  const severityBadge = (s: string) => {
    switch (s) {
      case 'critical':
        return <span className="badge badge-danger">Critical</span>;
      case 'warning':
        return <span className="badge badge-warning">Warning</span>;
      case 'info':
        return <span className="badge badge-info">Info</span>;
      default:
        return <span className="badge badge-neutral">{s}</span>;
    }
  };

  const statusBadge = (s: string) => {
    switch (s) {
      case 'open':
        return <span className="badge badge-danger">Open</span>;
      case 'acknowledged':
        return <span className="badge badge-warning">Acknowledged</span>;
      case 'resolved':
        return <span className="badge badge-success">Resolved</span>;
      default:
        return <span className="badge badge-neutral">{s}</span>;
    }
  };

  return (
    <>
      <div className="toolbar">
        <select
          className="select-input"
          value={currentSeverity}
          onChange={(e) => applyFilters(e.target.value, currentStatus, 1)}
        >
          <option value="all">All Severity</option>
          <option value="critical">Critical</option>
          <option value="warning">Warning</option>
          <option value="info">Info</option>
        </select>
        <select
          className="select-input"
          value={currentStatus}
          onChange={(e) => applyFilters(currentSeverity, e.target.value, 1)}
        >
          <option value="all">All Status</option>
          <option value="open">Open</option>
          <option value="acknowledged">Acknowledged</option>
          <option value="resolved">Resolved</option>
        </select>
        <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
          {total} incident{total !== 1 ? 's' : ''}
        </span>
      </div>

      <div className="table-container">
        <table>
          <thead>
            <tr>
              <th>Severity</th>
              <th>Type</th>
              <th>Description</th>
              <th>Status</th>
              <th>User</th>
              <th>Threshold</th>
              <th>Actual</th>
              <th>Time</th>
            </tr>
          </thead>
          <tbody>
            {incidents.length === 0 ? (
              <tr>
                <td colSpan={8}>
                  <div className="empty-state">
                    <p className="empty-state-text">No incidents found</p>
                  </div>
                </td>
              </tr>
            ) : (
              incidents.map((inc) => (
                <tr key={inc.id}>
                  <td>{severityBadge(inc.severity)}</td>
                  <td>
                    <code>{inc.incidentType}</code>
                  </td>
                  <td style={{ maxWidth: '250px', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {inc.description}
                  </td>
                  <td>{statusBadge(inc.status)}</td>
                  <td style={{ fontSize: '0.8rem' }}>{inc.userEmail ?? '—'}</td>
                  <td>{inc.thresholdValue ?? '—'}</td>
                  <td>{inc.actualValue ?? '—'}</td>
                  <td style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                    {new Date(inc.createdAt).toLocaleString()}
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
            onClick={() => applyFilters(currentSeverity, currentStatus, page - 1)}
          >
            Previous
          </button>
          <span style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
            Page {page} of {totalPages}
          </span>
          <button
            className="btn btn-sm"
            disabled={page >= totalPages}
            onClick={() => applyFilters(currentSeverity, currentStatus, page + 1)}
          >
            Next
          </button>
        </div>
      )}
    </>
  );
}
