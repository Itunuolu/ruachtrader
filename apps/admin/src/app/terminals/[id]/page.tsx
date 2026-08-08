import { getSession } from '@/lib/auth';
import { redirect } from 'next/navigation';
import SidebarLayout from '../../sidebar-layout';
import { mockTerminalHosts, mockTerminalInstances } from '@/lib/data';

export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function TerminalDetailPage({
  params,
}: PageProps): Promise<React.ReactElement> {
  const session = await getSession();
  if (!session) redirect('/login');

  const { id } = await params;
  const host = mockTerminalHosts.find((h) => h.id === id);
  if (!host) redirect('/terminals');

  const instances = mockTerminalInstances.filter((i) => i.hostId === id);

  return (
    <SidebarLayout role={session.role} userEmail={session.email} displayName={session.displayName}>
      <div className="page-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <a href="/terminals" style={{ fontSize: '0.875rem' }}>
            &larr; Terminals
          </a>
          <h1 className="page-title" style={{ margin: 0 }}>
            {host.name}
          </h1>
        </div>
        <p className="page-description">{host.hostname}</p>
      </div>

      <div className="detail-grid">
        <div className="card">
          <h2 className="card-title" style={{ marginBottom: '1rem' }}>
            Host Details
          </h2>
          <div className="detail-field">
            <div className="detail-label">Status</div>
            <div className="detail-value">
              <span className={`status-dot ${host.status}`} />
              <span
                className={`badge badge-${host.status === 'online' ? 'success' : host.status === 'degraded' ? 'warning' : 'neutral'}`}
              >
                {host.status}
              </span>
            </div>
          </div>
          <div className="detail-field">
            <div className="detail-label">Hostname</div>
            <div className="detail-value">
              <code>{host.hostname}</code>
            </div>
          </div>
          <div className="detail-field">
            <div className="detail-label">Capacity</div>
            <div className="detail-value">
              {host.activeInstances} / {host.capacity} instances
            </div>
          </div>
          <div className="detail-field">
            <div className="detail-label">Last Heartbeat</div>
            <div className="detail-value">{new Date(host.lastHeartbeat).toLocaleString()}</div>
          </div>
        </div>

        <div className="card">
          <h2 className="card-title" style={{ marginBottom: '1rem' }}>
            Resource Usage
          </h2>
          <div className="detail-field">
            <div className="detail-label">CPU</div>
            <div className="detail-value">{host.cpuUsage}%</div>
            <div className="health-bar">
              <div
                className={`health-bar-fill ${host.cpuUsage > 80 ? 'critical' : host.cpuUsage > 60 ? 'warning' : 'good'}`}
                style={{ width: `${host.cpuUsage}%` }}
              />
            </div>
          </div>
          <div className="detail-field">
            <div className="detail-label">Memory</div>
            <div className="detail-value">{host.memoryUsage}%</div>
            <div className="health-bar">
              <div
                className={`health-bar-fill ${host.memoryUsage > 80 ? 'critical' : host.memoryUsage > 60 ? 'warning' : 'good'}`}
                style={{ width: `${host.memoryUsage}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      <div className="card" style={{ marginTop: '1rem' }}>
        <div className="card-header">
          <h2 className="card-title">Terminal Instances ({instances.length})</h2>
        </div>
        {instances.length === 0 ? (
          <div className="empty-state">
            <p className="empty-state-text">No instances on this host</p>
          </div>
        ) : (
          <div className="table-container" style={{ border: 'none', boxShadow: 'none' }}>
            <table>
              <thead>
                <tr>
                  <th>Deployment</th>
                  <th>Account #</th>
                  <th>User</th>
                  <th>Status</th>
                  <th>Heartbeat</th>
                </tr>
              </thead>
              <tbody>
                {instances.map((inst) => (
                  <tr key={inst.id}>
                    <td>
                      <a href={`/deployments/${inst.deploymentId}`}>
                        <strong>{inst.deploymentName}</strong>
                      </a>
                    </td>
                    <td>
                      <code>#{inst.mt5AccountNumber}</code>
                    </td>
                    <td style={{ fontSize: '0.8rem' }}>{inst.userEmail}</td>
                    <td>
                      <span
                        className={`badge badge-${inst.status === 'running' ? 'success' : inst.status === 'starting' ? 'warning' : 'neutral'}`}
                      >
                        {inst.status}
                      </span>
                    </td>
                    <td style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                      {new Date(inst.lastHeartbeat).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </SidebarLayout>
  );
}
