'use client';

import { useRouter } from 'next/navigation';
import type { TerminalHost, TerminalInstance } from '@/lib/types';

interface Props {
  hosts: TerminalHost[];
  instances: TerminalInstance[];
  total: number;
  page: number;
  totalPages: number;
  currentStatus: string;
}

export default function TerminalListClient({
  hosts,
  instances,
  total,
  page,
  totalPages,
  currentStatus,
}: Props): React.ReactElement {
  const router = useRouter();

  function handleStatusFilter(status: string) {
    const params = new URLSearchParams();
    if (status !== 'all') params.set('status', status);
    router.push(`/terminals?${params.toString()}`);
  }

  function handlePage(p: number) {
    const params = new URLSearchParams();
    if (currentStatus !== 'all') params.set('status', currentStatus);
    if (p > 1) params.set('page', p.toString());
    router.push(`/terminals?${params.toString()}`);
  }

  const hostInstances = (hostId: string) => instances.filter((i) => i.hostId === hostId);

  return (
    <>
      <div className="toolbar">
        <select
          className="select-input"
          value={currentStatus}
          onChange={(e) => handleStatusFilter(e.target.value)}
        >
          <option value="all">All Status</option>
          <option value="online">Online</option>
          <option value="offline">Offline</option>
          <option value="degraded">Degraded</option>
        </select>
        <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
          {total} host{total !== 1 ? 's' : ''}
        </span>
      </div>

      <div className="table-container">
        <table>
          <thead>
            <tr>
              <th>Host</th>
              <th>Hostname</th>
              <th>Status</th>
              <th>Capacity</th>
              <th>CPU</th>
              <th>Memory</th>
              <th>Instances</th>
              <th>Heartbeat</th>
            </tr>
          </thead>
          <tbody>
            {hosts.length === 0 ? (
              <tr>
                <td colSpan={8}>
                  <div className="empty-state">
                    <p className="empty-state-text">No hosts found</p>
                  </div>
                </td>
              </tr>
            ) : (
              hosts.map((h) => (
                <tr key={h.id}>
                  <td>
                    <strong>{h.name}</strong>
                  </td>
                  <td>
                    <code style={{ fontSize: '0.8rem' }}>{h.hostname}</code>
                  </td>
                  <td>
                    <span className={`status-dot ${h.status}`} />
                    <span
                      className={`badge badge-${h.status === 'online' ? 'success' : h.status === 'degraded' ? 'warning' : 'neutral'}`}
                    >
                      {h.status}
                    </span>
                  </td>
                  <td>
                    {h.activeInstances}/{h.capacity}
                  </td>
                  <td>
                    {h.cpuUsage}%
                    <div className="health-bar">
                      <div
                        className={`health-bar-fill ${h.cpuUsage > 80 ? 'critical' : h.cpuUsage > 60 ? 'warning' : 'good'}`}
                        style={{ width: `${h.cpuUsage}%` }}
                      />
                    </div>
                  </td>
                  <td>
                    {h.memoryUsage}%
                    <div className="health-bar">
                      <div
                        className={`health-bar-fill ${h.memoryUsage > 80 ? 'critical' : h.memoryUsage > 60 ? 'warning' : 'good'}`}
                        style={{ width: `${h.memoryUsage}%` }}
                      />
                    </div>
                  </td>
                  <td>
                    {hostInstances(h.id).map((inst) => (
                      <div key={inst.id} style={{ fontSize: '0.8rem', marginBottom: '0.125rem' }}>
                        <span
                          className={`status-dot ${inst.status === 'running' ? 'online' : inst.status === 'starting' ? 'connecting' : 'offline'}`}
                        />
                        {inst.deploymentName}
                      </div>
                    ))}
                    {hostInstances(h.id).length === 0 && (
                      <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                        No instances
                      </span>
                    )}
                  </td>
                  <td style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                    {new Date(h.lastHeartbeat).toLocaleString()}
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
