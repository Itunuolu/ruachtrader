import { getSession } from '@/lib/auth';
import { redirect } from 'next/navigation';
import SidebarLayout from '../../sidebar-layout';
import {
  mockDeployments,
  mockTerminalInstances,
  mockFailedCommands,
  mockAuditEvents,
} from '@/lib/data';

export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function DeploymentDetailPage({
  params,
}: PageProps): Promise<React.ReactElement> {
  const session = await getSession();
  if (!session) redirect('/login');

  const { id } = await params;
  const dep = mockDeployments.find((d) => d.id === id);
  if (!dep) redirect('/deployments');

  const instance = mockTerminalInstances.find((ti) => ti.deploymentId === id);
  const failedCmds = mockFailedCommands.filter((fc) => fc.deploymentId === id);
  const auditEvents = mockAuditEvents.filter((ae) => ae.targetId === id);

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

  return (
    <SidebarLayout role={session.role} userEmail={session.email} displayName={session.displayName}>
      <div className="page-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <a href="/deployments" style={{ fontSize: '0.875rem' }}>
            &larr; Deployments
          </a>
          <h1 className="page-title" style={{ margin: 0 }}>
            {dep.artifactName}
          </h1>
        </div>
        <p className="page-description">
          Deployment #{dep.id} on {dep.accountLabel}
        </p>
      </div>

      <div className="detail-grid">
        <div className="card">
          <h2 className="card-title" style={{ marginBottom: '1rem' }}>
            Deployment Details
          </h2>
          <div className="detail-field">
            <div className="detail-label">Status</div>
            <div className="detail-value">{statusBadge(dep.status)}</div>
          </div>
          <div className="detail-field">
            <div className="detail-label">User</div>
            <div className="detail-value">{dep.userEmail}</div>
          </div>
          <div className="detail-field">
            <div className="detail-label">Account</div>
            <div className="detail-value">{dep.accountLabel}</div>
          </div>
          <div className="detail-field">
            <div className="detail-label">Symbol / Timeframe</div>
            <div className="detail-value">
              {dep.symbol} / {dep.timeframe}
            </div>
          </div>
        </div>

        <div className="card">
          <h2 className="card-title" style={{ marginBottom: '1rem' }}>
            Terminal Status
          </h2>
          <div className="detail-field">
            <div className="detail-label">Terminal</div>
            <div className="detail-value">
              <span
                className={`status-dot ${dep.terminalStatus === 'online' ? 'online' : dep.terminalStatus === 'connecting' ? 'connecting' : 'offline'}`}
              />
              {dep.terminalStatus ?? 'unknown'}
            </div>
          </div>
          <div className="detail-field">
            <div className="detail-label">EA Status</div>
            <div className="detail-value">
              <span className={`badge badge-${dep.eaStatus === 'running' ? 'success' : 'neutral'}`}>
                {dep.eaStatus ?? '—'}
              </span>
            </div>
          </div>
          {dep.lastError && (
            <div className="detail-field">
              <div className="detail-label">Last Error</div>
              <div className="detail-value" style={{ color: 'var(--danger)' }}>
                {dep.lastError}
              </div>
            </div>
          )}
          {instance && (
            <div className="detail-field">
              <div className="detail-label">Host</div>
              <div className="detail-value">{instance.hostName}</div>
            </div>
          )}
        </div>
      </div>

      <div className="card" style={{ marginTop: '1rem' }}>
        <div className="card-header">
          <h2 className="card-title">Failed Commands ({failedCmds.length})</h2>
        </div>
        {failedCmds.length === 0 ? (
          <div className="empty-state">
            <p className="empty-state-text">No failed commands</p>
          </div>
        ) : (
          <div className="table-container" style={{ border: 'none', boxShadow: 'none' }}>
            <table>
              <thead>
                <tr>
                  <th>Command</th>
                  <th>Error</th>
                  <th>Attempted</th>
                </tr>
              </thead>
              <tbody>
                {failedCmds.map((fc) => (
                  <tr key={fc.id}>
                    <td>
                      <code>{fc.commandType}</code>
                    </td>
                    <td style={{ color: 'var(--danger)' }}>{fc.error}</td>
                    <td style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                      {new Date(fc.attemptedAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card" style={{ marginTop: '1rem' }}>
        <div className="card-header">
          <h2 className="card-title">Audit Trail ({auditEvents.length})</h2>
        </div>
        {auditEvents.length === 0 ? (
          <div className="empty-state">
            <p className="empty-state-text">No audit events for this deployment</p>
          </div>
        ) : (
          <div className="table-container" style={{ border: 'none', boxShadow: 'none' }}>
            <table>
              <thead>
                <tr>
                  <th>Action</th>
                  <th>Actor</th>
                  <th>Outcome</th>
                  <th>Time</th>
                </tr>
              </thead>
              <tbody>
                {auditEvents.map((ae) => (
                  <tr key={ae.id}>
                    <td>
                      <code>{ae.action}</code>
                    </td>
                    <td>{ae.actorEmail}</td>
                    <td>
                      <span
                        className={`badge badge-${ae.outcome === 'success' ? 'success' : 'danger'}`}
                      >
                        {ae.outcome}
                      </span>
                    </td>
                    <td style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                      {new Date(ae.createdAt).toLocaleString()}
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
