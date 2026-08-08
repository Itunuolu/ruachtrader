import { getSession } from '@/lib/auth';
import { redirect } from 'next/navigation';
import SidebarLayout from '../sidebar-layout';
import {
  mockUsers,
  mockDeployments,
  mockTerminalHosts,
  mockRiskIncidents,
  mockArtifacts,
  mockAuditEvents,
} from '@/lib/data';

export const dynamic = 'force-dynamic';

export default async function DashboardPage(): Promise<React.ReactElement> {
  const session = await getSession();
  if (!session) redirect('/login');

  const activeUsers = mockUsers.filter((u) => u.status === 'active').length;
  const activeDeployments = mockDeployments.filter((d) => d.status === 'running').length;
  const onlineHosts = mockTerminalHosts.filter((h) => h.status === 'online').length;
  const openIncidents = mockRiskIncidents.filter((i) => i.status === 'open').length;
  const pendingScans = mockArtifacts.filter(
    (a) => a.scanStatus === 'pending' || a.scanStatus === 'scanning',
  ).length;
  const recentAuditEvents = mockAuditEvents.slice(0, 5);
  const hostCapacity = mockTerminalHosts.reduce((sum, h) => sum + h.capacity, 0);
  const usedCapacity = mockTerminalHosts.reduce((sum, h) => sum + h.activeInstances, 0);

  return (
    <SidebarLayout role={session.role} userEmail={session.email} displayName={session.displayName}>
      <div className="page-header">
        <h1 className="page-title">Dashboard</h1>
        <p className="page-description">RuachTrader platform overview</p>
      </div>

      <div className="stat-grid">
        <div className="stat-card">
          <p className="stat-value">{activeUsers}</p>
          <p className="stat-label">Active Users</p>
        </div>
        <div className="stat-card">
          <p className="stat-value">{mockUsers.length}</p>
          <p className="stat-label">Total Users</p>
        </div>
        <div className="stat-card">
          <p className="stat-value">{activeDeployments}</p>
          <p className="stat-label">Active Deployments</p>
        </div>
        <div className="stat-card">
          <p className="stat-value">{mockDeployments.length}</p>
          <p className="stat-label">Total Deployments</p>
        </div>
        <div className="stat-card">
          <p className="stat-value">
            {onlineHosts}/{mockTerminalHosts.length}
          </p>
          <p className="stat-label">Hosts Online</p>
        </div>
        <div className="stat-card">
          <p className="stat-value">
            {usedCapacity}/{hostCapacity}
          </p>
          <p className="stat-label">Terminal Capacity</p>
        </div>
        <div className="stat-card">
          <p className="stat-value">{openIncidents}</p>
          <p className="stat-label">Open Incidents</p>
        </div>
        <div className="stat-card">
          <p className="stat-value">{pendingScans}</p>
          <p className="stat-label">Pending Scans</p>
        </div>
      </div>

      <div className="card" style={{ marginBottom: '1.5rem' }}>
        <div className="card-header">
          <h2 className="card-title">Recent Audit Events</h2>
        </div>
        <div className="table-container" style={{ border: 'none', boxShadow: 'none' }}>
          <table>
            <thead>
              <tr>
                <th>Action</th>
                <th>Actor</th>
                <th>Target</th>
                <th>Outcome</th>
                <th>Time</th>
              </tr>
            </thead>
            <tbody>
              {recentAuditEvents.map((event) => (
                <tr key={event.id}>
                  <td>
                    <code>{event.action}</code>
                  </td>
                  <td>{event.actorEmail}</td>
                  <td>
                    {event.target} {event.targetId && `#${event.targetId}`}
                  </td>
                  <td>
                    <span
                      className={`badge badge-${event.outcome === 'success' ? 'success' : event.outcome === 'failure' ? 'danger' : 'warning'}`}
                    >
                      {event.outcome}
                    </span>
                  </td>
                  <td style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                    {new Date(event.createdAt).toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h2 className="card-title">Terminal Health</h2>
        </div>
        <div className="table-container" style={{ border: 'none', boxShadow: 'none' }}>
          <table>
            <thead>
              <tr>
                <th>Host</th>
                <th>Status</th>
                <th>Capacity</th>
                <th>CPU</th>
                <th>Memory</th>
                <th>Heartbeat</th>
              </tr>
            </thead>
            <tbody>
              {mockTerminalHosts.map((host) => (
                <tr key={host.id}>
                  <td>
                    <strong>{host.name}</strong>
                  </td>
                  <td>
                    <span className={`status-dot ${host.status}`} />
                    <span
                      className={`badge badge-${host.status === 'online' ? 'success' : host.status === 'degraded' ? 'warning' : 'neutral'}`}
                    >
                      {host.status}
                    </span>
                  </td>
                  <td>
                    {host.activeInstances}/{host.capacity}
                  </td>
                  <td>
                    {host.cpuUsage}%
                    <div className="health-bar">
                      <div
                        className={`health-bar-fill ${host.cpuUsage > 80 ? 'critical' : host.cpuUsage > 60 ? 'warning' : 'good'}`}
                        style={{ width: `${host.cpuUsage}%` }}
                      />
                    </div>
                  </td>
                  <td>
                    {host.memoryUsage}%
                    <div className="health-bar">
                      <div
                        className={`health-bar-fill ${host.memoryUsage > 80 ? 'critical' : host.memoryUsage > 60 ? 'warning' : 'good'}`}
                        style={{ width: `${host.memoryUsage}%` }}
                      />
                    </div>
                  </td>
                  <td style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                    {new Date(host.lastHeartbeat).toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </SidebarLayout>
  );
}
