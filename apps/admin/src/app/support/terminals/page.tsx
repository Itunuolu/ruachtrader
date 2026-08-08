import { getSession, canViewUserDetail } from '@/lib/auth';
import { redirect } from 'next/navigation';
import SidebarLayout from '../../sidebar-layout';
import { mockTerminalHosts } from '@/lib/data';

export const dynamic = 'force-dynamic';

export default async function SupportTerminalsPage(): Promise<React.ReactElement> {
  const session = await getSession();
  if (!session) redirect('/login');
  if (!canViewUserDetail(session.role)) redirect('/dashboard');

  return (
    <SidebarLayout role={session.role} userEmail={session.email} displayName={session.displayName}>
      <div className="page-header">
        <h1 className="page-title">Support: Terminal Status</h1>
        <p className="page-description">Read-only terminal health overview</p>
      </div>

      <div className="table-container">
        <table>
          <thead>
            <tr>
              <th>Host</th>
              <th>Status</th>
              <th>Active / Capacity</th>
              <th>CPU</th>
              <th>Memory</th>
              <th>Heartbeat</th>
            </tr>
          </thead>
          <tbody>
            {mockTerminalHosts.map((h) => {
              return (
                <tr key={h.id}>
                  <td>
                    <strong>{h.name}</strong>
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
                  <td style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                    {new Date(h.lastHeartbeat).toLocaleString()}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </SidebarLayout>
  );
}
