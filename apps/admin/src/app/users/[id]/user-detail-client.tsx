'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { AppUser, DeviceInfo, AccountMeta, AdminDeployment, AdminRole } from '@/lib/types';

interface Props {
  user: AppUser;
  devices: DeviceInfo[];
  accounts: AccountMeta[];
  deployments: AdminDeployment[];
  role: AdminRole;
  canModify: boolean;
  currentAdminEmail: string;
}

export default function UserDetailClient({
  user,
  devices,
  accounts,
  deployments,
  canModify,
}: Props): React.ReactElement {
  const [suspending, setSuspending] = useState(false);
  const [suspendReason, setSuspendReason] = useState('');
  const [showSuspendModal, setShowSuspendModal] = useState(false);
  const [showUnsuspendConfirm, setShowUnsuspendConfirm] = useState(false);
  const [message, setMessage] = useState('');

  async function handleSuspend() {
    if (!suspendReason.trim()) return;
    setSuspending(true);
    // Audit trail: suspend action
    await fetch('/api/audit/log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'user.suspend',
        target: 'user',
        targetId: user.id,
        metadata: { reason: suspendReason },
      }),
    });
    setSuspending(false);
    setShowSuspendModal(false);
    setMessage(`User ${user.displayName} has been suspended.`);
    setTimeout(() => setMessage(''), 3000);
  }

  async function handleUnsuspend() {
    await fetch('/api/audit/log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'user.unsuspend', target: 'user', targetId: user.id }),
    });
    setShowUnsuspendConfirm(false);
    setMessage(`User ${user.displayName} has been restored.`);
    setTimeout(() => setMessage(''), 3000);
  }

  return (
    <>
      <div className="page-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <Link href="/users" style={{ fontSize: '0.875rem' }}>
            &larr; Users
          </Link>
          <h1 className="page-title" style={{ margin: 0 }}>
            {user.displayName}
          </h1>
        </div>
        <p className="page-description">{user.email}</p>
      </div>

      {message && <div className="success-message">{message}</div>}

      <div className="detail-grid">
        <div className="card">
          <h2 className="card-title" style={{ marginBottom: '1rem' }}>
            User Profile
          </h2>
          <div className="detail-field">
            <div className="detail-label">Status</div>
            <div className="detail-value">
              <span
                className={`badge badge-${user.status === 'active' ? 'success' : user.status === 'suspended' ? 'danger' : 'neutral'}`}
              >
                {user.status}
              </span>
              {user.status === 'suspended' && user.suspendedReason && (
                <span
                  style={{
                    marginLeft: '0.5rem',
                    fontSize: '0.8rem',
                    color: 'var(--text-secondary)',
                  }}
                >
                  Reason: {user.suspendedReason}
                </span>
              )}
            </div>
          </div>
          <div className="detail-field">
            <div className="detail-label">Email Verified</div>
            <div className="detail-value">{user.emailVerified ? 'Yes' : 'No'}</div>
          </div>
          <div className="detail-field">
            <div className="detail-label">Device Registered</div>
            <div className="detail-value">{user.deviceRegistered ? 'Yes' : 'No'}</div>
          </div>
          <div className="detail-field">
            <div className="detail-label">Registered</div>
            <div className="detail-value">{new Date(user.createdAt).toLocaleDateString()}</div>
          </div>
        </div>

        <div className="card">
          <h2 className="card-title" style={{ marginBottom: '1rem' }}>
            Activity
          </h2>
          <div className="detail-field">
            <div className="detail-label">Accounts</div>
            <div className="detail-value">{accounts.length}</div>
          </div>
          <div className="detail-field">
            <div className="detail-label">Deployments</div>
            <div className="detail-value">{deployments.length}</div>
          </div>
          <div className="detail-field">
            <div className="detail-label">Devices</div>
            <div className="detail-value">{devices.length}</div>
          </div>
        </div>
      </div>

      <div className="card" style={{ marginTop: '1rem' }}>
        <div className="card-header">
          <h2 className="card-title">Devices ({devices.length})</h2>
        </div>
        {devices.length === 0 ? (
          <div className="empty-state">
            <p className="empty-state-text">No devices registered</p>
          </div>
        ) : (
          <div className="table-container" style={{ border: 'none', boxShadow: 'none' }}>
            <table>
              <thead>
                <tr>
                  <th>Device</th>
                  <th>Platform</th>
                  <th>Last Seen</th>
                </tr>
              </thead>
              <tbody>
                {devices.map((d) => (
                  <tr key={d.id}>
                    <td>
                      <strong>{d.name}</strong>
                    </td>
                    <td>{d.platform}</td>
                    <td style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                      {new Date(d.lastSeen).toLocaleString()}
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
          <h2 className="card-title">Trading Accounts ({accounts.length})</h2>
        </div>
        {accounts.length === 0 ? (
          <div className="empty-state">
            <p className="empty-state-text">No trading accounts</p>
          </div>
        ) : (
          <div className="table-container" style={{ border: 'none', boxShadow: 'none' }}>
            <table>
              <thead>
                <tr>
                  <th>Label</th>
                  <th>Account #</th>
                  <th>Broker</th>
                  <th>Server</th>
                  <th>Status</th>
                  <th>Currency</th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <strong>{a.label}</strong>
                    </td>
                    <td>
                      <code>#{a.mt5AccountNumber}</code>
                    </td>
                    <td>{a.broker}</td>
                    <td>{a.server}</td>
                    <td>
                      <span
                        className={`badge badge-${a.accountStatus === 'connected' ? 'success' : 'warning'}`}
                      >
                        {a.accountStatus}
                      </span>
                    </td>
                    <td>{a.currency}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card" style={{ marginTop: '1rem' }}>
        <div className="card-header">
          <h2 className="card-title">Deployments ({deployments.length})</h2>
        </div>
        {deployments.length === 0 ? (
          <div className="empty-state">
            <p className="empty-state-text">No deployments</p>
          </div>
        ) : (
          <div className="table-container" style={{ border: 'none', boxShadow: 'none' }}>
            <table>
              <thead>
                <tr>
                  <th>EA</th>
                  <th>Account</th>
                  <th>Symbol</th>
                  <th>Timeframe</th>
                  <th>Status</th>
                  <th>Terminal</th>
                </tr>
              </thead>
              <tbody>
                {deployments.map((d) => (
                  <tr key={d.id}>
                    <td>
                      <Link href={`/deployments/${d.id}`}>
                        <strong>{d.artifactName}</strong>
                      </Link>
                    </td>
                    <td>{d.accountLabel}</td>
                    <td>{d.symbol}</td>
                    <td>{d.timeframe}</td>
                    <td>
                      <span
                        className={`badge badge-${d.status === 'running' ? 'success' : d.status === 'failed' ? 'danger' : 'neutral'}`}
                      >
                        {d.status}
                      </span>
                    </td>
                    <td>
                      <span
                        className={`status-dot ${d.terminalStatus === 'online' ? 'online' : d.terminalStatus === 'connecting' ? 'connecting' : 'offline'}`}
                      />
                      {d.terminalStatus ?? '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {canModify && (
        <div className="danger-zone">
          <h2 className="danger-zone-title">User Management</h2>
          {user.status !== 'suspended' ? (
            <button className="btn btn-danger" onClick={() => setShowSuspendModal(true)}>
              Suspend User
            </button>
          ) : (
            <button className="btn btn-primary" onClick={() => setShowUnsuspendConfirm(true)}>
              Restore User
            </button>
          )}
        </div>
      )}

      {showSuspendModal && (
        <div className="modal-overlay" onClick={() => setShowSuspendModal(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3 className="modal-title">Suspend User</h3>
            <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', margin: '0 0 1rem' }}>
              Provide a mandatory reason for suspending <strong>{user.displayName}</strong>.
            </p>
            <textarea
              className="input"
              placeholder="Reason for suspension (required)"
              value={suspendReason}
              onChange={(e) => setSuspendReason(e.target.value)}
            />
            <div className="modal-actions">
              <button className="btn" onClick={() => setShowSuspendModal(false)}>
                Cancel
              </button>
              <button
                className="btn btn-danger"
                disabled={!suspendReason.trim() || suspending}
                onClick={handleSuspend}
              >
                {suspending ? 'Suspending...' : 'Confirm Suspension'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showUnsuspendConfirm && (
        <div className="modal-overlay" onClick={() => setShowUnsuspendConfirm(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3 className="modal-title">Restore User</h3>
            <p style={{ fontSize: '0.875rem', margin: '0 0 1rem' }}>
              Restore <strong>{user.displayName}</strong> to active status?
            </p>
            <div className="modal-actions">
              <button className="btn" onClick={() => setShowUnsuspendConfirm(false)}>
                Cancel
              </button>
              <button className="btn btn-primary" onClick={handleUnsuspend}>
                Confirm Restore
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
