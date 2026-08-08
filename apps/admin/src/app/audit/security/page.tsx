import { getSession } from '@/lib/auth';
import { redirect } from 'next/navigation';
import SidebarLayout from '../../sidebar-layout';
import { mockSecurityEvents } from '@/lib/data';

export const dynamic = 'force-dynamic';

export default async function SecurityEventsPage(): Promise<React.ReactElement> {
  const session = await getSession();
  if (!session) redirect('/login');

  const severityBadge = (s: string) => {
    switch (s) {
      case 'critical':
        return <span className="badge badge-danger">Critical</span>;
      case 'high':
        return <span className="badge badge-danger">High</span>;
      case 'medium':
        return <span className="badge badge-warning">Medium</span>;
      case 'low':
        return <span className="badge badge-info">Low</span>;
      default:
        return <span className="badge badge-neutral">{s}</span>;
    }
  };

  return (
    <SidebarLayout role={session.role} userEmail={session.email} displayName={session.displayName}>
      <div className="page-header">
        <h1 className="page-title">Security Events</h1>
        <p className="page-description">Security-relevant events requiring attention</p>
      </div>

      <div className="table-container">
        <table>
          <thead>
            <tr>
              <th>Severity</th>
              <th>Event Type</th>
              <th>Description</th>
              <th>User</th>
              <th>IP Address</th>
              <th>Time</th>
            </tr>
          </thead>
          <tbody>
            {mockSecurityEvents.map((e) => (
              <tr key={e.id}>
                <td>{severityBadge(e.severity)}</td>
                <td>
                  <code>{e.eventType}</code>
                </td>
                <td style={{ maxWidth: '300px' }}>{e.description}</td>
                <td style={{ fontSize: '0.8rem' }}>{e.userEmail ?? '—'}</td>
                <td>
                  <code style={{ fontSize: '0.8rem' }}>{e.ipAddress ?? '—'}</code>
                </td>
                <td style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                  {new Date(e.createdAt).toLocaleString()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </SidebarLayout>
  );
}
