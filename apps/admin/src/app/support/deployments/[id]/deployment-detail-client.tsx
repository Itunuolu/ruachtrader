'use client';

import Link from 'next/link';
import type { AdminDeployment, TerminalInstance, FailedCommand } from '@/lib/types';

interface Props {
  dep: AdminDeployment;
  instance: TerminalInstance | null;
  failedCmds: FailedCommand[];
}

export default function SupportDeploymentDetailClient({
  dep,
  instance,
  failedCmds,
}: Props): React.ReactElement {
  return (
    <>
      <div className="page-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <Link href="/support/deployments" style={{ fontSize: '0.875rem' }}>
            &larr; Deployments
          </Link>
          <h1 className="page-title" style={{ margin: 0 }}>
            {dep.artifactName}
          </h1>
          <span className="badge badge-info">Read-Only</span>
        </div>
        <p className="page-description">
          Deployment #{dep.id} · {dep.userEmail}
        </p>
      </div>

      <div className="detail-grid">
        <div className="card">
          <h2 className="card-title" style={{ marginBottom: '1rem' }}>
            Deployment Details
          </h2>
          <div className="detail-field">
            <div className="detail-label">Status</div>
            <div className="detail-value">
              <span
                className={`badge badge-${dep.status === 'running' ? 'success' : dep.status === 'failed' ? 'danger' : 'neutral'}`}
              >
                {dep.status}
              </span>
            </div>
          </div>
          <div className="detail-field">
            <div className="detail-label">Account</div>
            <div className="detail-value">{dep.accountLabel}</div>
          </div>
          <div className="detail-field">
            <div className="detail-label">Symbol / TF</div>
            <div className="detail-value">
              {dep.symbol} / {dep.timeframe}
            </div>
          </div>
        </div>

        <div className="card">
          <h2 className="card-title" style={{ marginBottom: '1rem' }}>
            Terminal Status (Read-Only)
          </h2>
          <div className="detail-field">
            <div className="detail-label">Terminal</div>
            <div className="detail-value">
              <span
                className={`status-dot ${dep.terminalStatus === 'online' ? 'online' : 'offline'}`}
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
          {instance && (
            <div className="detail-field">
              <div className="detail-label">Host</div>
              <div className="detail-value">{instance.hostName}</div>
            </div>
          )}
          {dep.lastError && (
            <div className="detail-field">
              <div className="detail-label">Error</div>
              <div className="detail-value" style={{ color: 'var(--danger)' }}>
                {dep.lastError}
              </div>
            </div>
          )}
        </div>
      </div>

      {failedCmds.length > 0 && (
        <div className="card" style={{ marginTop: '1rem' }}>
          <div className="card-header">
            <h2 className="card-title">Failed Commands ({failedCmds.length})</h2>
          </div>
          <div className="table-container" style={{ border: 'none', boxShadow: 'none' }}>
            <table>
              <thead>
                <tr>
                  <th>Command</th>
                  <th>Error</th>
                  <th>Time</th>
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
        </div>
      )}
    </>
  );
}
