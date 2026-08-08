import { getSession } from '@/lib/auth';
import { redirect } from 'next/navigation';
import SidebarLayout from '../sidebar-layout';
import { mockBrokers, mockAccounts } from '@/lib/data';

export const dynamic = 'force-dynamic';

export default async function BrokersPage(): Promise<React.ReactElement> {
  const session = await getSession();
  if (!session) redirect('/login');

  return (
    <SidebarLayout role={session.role} userEmail={session.email} displayName={session.displayName}>
      <div className="page-header">
        <h1 className="page-title">Brokers &amp; Demo Servers</h1>
        <p className="page-description">Supported broker demo servers and account metadata</p>
      </div>

      <div className="card" style={{ marginBottom: '1.5rem' }}>
        <div className="card-header">
          <h2 className="card-title">Supported Brokers</h2>
        </div>
        <div className="table-container" style={{ border: 'none', boxShadow: 'none' }}>
          <table>
            <thead>
              <tr>
                <th>Broker</th>
                <th>Demo Servers</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {mockBrokers.map((b) => (
                <tr key={b.id}>
                  <td>
                    <strong>{b.name}</strong>
                  </td>
                  <td>
                    {b.servers.map((s) => (
                      <div key={s}>
                        <code>{s}</code>
                      </div>
                    ))}
                  </td>
                  <td>
                    {b.supported ? (
                      <span className="badge badge-success">Supported</span>
                    ) : (
                      <span className="badge badge-warning">Planned</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h2 className="card-title">Demo Accounts ({mockAccounts.length})</h2>
          <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
            All accounts are demo
          </span>
        </div>
        <div className="table-container" style={{ border: 'none', boxShadow: 'none' }}>
          <table>
            <thead>
              <tr>
                <th>Label</th>
                <th>Account #</th>
                <th>Broker</th>
                <th>Server</th>
                <th>Type</th>
                <th>Status</th>
                <th>Currency</th>
                <th>User</th>
              </tr>
            </thead>
            <tbody>
              {mockAccounts.map((a) => (
                <tr key={a.id}>
                  <td>
                    <strong>{a.label}</strong>
                  </td>
                  <td>
                    <code>#{a.mt5AccountNumber}</code>
                  </td>
                  <td>{a.broker}</td>
                  <td>{a.server}</td>
                  <td>{a.accountType}</td>
                  <td>
                    <span
                      className={`badge badge-${a.accountStatus === 'connected' ? 'success' : 'warning'}`}
                    >
                      {a.accountStatus}
                    </span>
                  </td>
                  <td>{a.currency}</td>
                  <td style={{ fontSize: '0.8rem' }}>{a.userEmail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </SidebarLayout>
  );
}
