'use client';

import { useState } from 'react';
import Link from 'next/link';
import type {
  AppUser,
  DeviceInfo,
  AccountMeta,
  AdminDeployment,
  TroubleshootingNote,
} from '@/lib/types';

interface Props {
  user: AppUser;
  devices: DeviceInfo[];
  accounts: AccountMeta[];
  deployments: AdminDeployment[];
  notes: TroubleshootingNote[];
  currentAdminEmail: string;
  currentAdminId: string;
}

export default function SupportUserDetailClient({
  user,
  devices,
  accounts,
  deployments,
  notes,
  currentAdminEmail,
  currentAdminId,
}: Props): React.ReactElement {
  const [noteText, setNoteText] = useState('');
  const [allNotes, setAllNotes] = useState(notes);

  async function addNote() {
    if (!noteText.trim()) return;
    const newNote: TroubleshootingNote = {
      id: `tn_${Date.now()}`,
      authorId: currentAdminId,
      authorEmail: currentAdminEmail,
      content: noteText.trim(),
      createdAt: new Date().toISOString(),
    };
    setAllNotes([newNote, ...allNotes]);
    setNoteText('');
  }

  return (
    <>
      <div className="page-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <Link href="/support/users" style={{ fontSize: '0.875rem' }}>
            &larr; Users
          </Link>
          <h1 className="page-title" style={{ margin: 0 }}>
            {user.displayName} (Read-Only)
          </h1>
          <span className="badge badge-info">Support View</span>
        </div>
        <p className="page-description">
          {user.email} — No credentials visible. No actions available.
        </p>
      </div>

      <div className="detail-grid">
        <div className="card">
          <h2 className="card-title" style={{ marginBottom: '1rem' }}>
            User Profile (Read-Only)
          </h2>
          <div className="detail-field">
            <div className="detail-label">Status</div>
            <div className="detail-value">
              <span
                className={`badge badge-${user.status === 'active' ? 'success' : user.status === 'suspended' ? 'danger' : 'neutral'}`}
              >
                {user.status}
              </span>
            </div>
          </div>
          <div className="detail-field">
            <div className="detail-label">Email Verified</div>
            <div className="detail-value">{user.emailVerified ? 'Yes' : 'No'}</div>
          </div>
          <div className="detail-field">
            <div className="detail-label">Devices</div>
            <div className="detail-value">{devices.length}</div>
          </div>
          <div className="detail-field">
            <div className="detail-label">Accounts</div>
            <div className="detail-value">{accounts.length}</div>
          </div>
          <div className="detail-field">
            <div className="detail-label">Deployments</div>
            <div className="detail-value">{deployments.length}</div>
          </div>
        </div>

        <div className="card">
          <h2 className="card-title" style={{ marginBottom: '1rem' }}>
            Devices ({devices.length})
          </h2>
          {devices.length === 0 ? (
            <p style={{ fontSize: '0.875rem', color: 'var(--text-muted)' }}>No devices</p>
          ) : (
            devices.map((d) => (
              <div key={d.id} className="detail-field">
                <div className="detail-label">{d.name}</div>
                <div className="detail-value" style={{ fontSize: '0.8rem' }}>
                  {d.platform} &middot; {new Date(d.lastSeen).toLocaleString()}
                </div>
              </div>
            ))
          )}
        </div>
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
                  <th>Status</th>
                  <th>Terminal</th>
                </tr>
              </thead>
              <tbody>
                {deployments.map((d) => (
                  <tr key={d.id}>
                    <td>
                      <strong>{d.artifactName}</strong>
                    </td>
                    <td>{d.accountLabel}</td>
                    <td>
                      {d.symbol} {d.timeframe}
                    </td>
                    <td>
                      <span
                        className={`badge badge-${d.status === 'running' ? 'success' : d.status === 'failed' ? 'danger' : 'neutral'}`}
                      >
                        {d.status}
                      </span>
                    </td>
                    <td>
                      <span
                        className={`status-dot ${d.terminalStatus === 'online' ? 'online' : 'offline'}`}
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

      <div className="card" style={{ marginTop: '1rem' }}>
        <div className="card-header">
          <h2 className="card-title">Troubleshooting Notes</h2>
        </div>
        <div className="notes-list" style={{ marginBottom: '1rem' }}>
          {allNotes.length === 0 ? (
            <p style={{ fontSize: '0.875rem', color: 'var(--text-muted)' }}>No notes yet</p>
          ) : (
            allNotes.map((n) => (
              <div key={n.id} className="note-item">
                <div className="note-meta">
                  {n.authorEmail} &middot; {new Date(n.createdAt).toLocaleString()}
                </div>
                <p className="note-content">{n.content}</p>
              </div>
            ))
          )}
        </div>
        <div>
          <textarea
            className="input"
            placeholder="Add troubleshooting note..."
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
          />
          <button
            className="btn btn-primary btn-sm"
            style={{ marginTop: '0.5rem' }}
            disabled={!noteText.trim()}
            onClick={addNote}
          >
            Add Note
          </button>
        </div>
      </div>
    </>
  );
}
