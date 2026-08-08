'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { AdminNotification } from '@/lib/types';

interface Props {
  notifications: AdminNotification[];
  total: number;
  currentQ: string;
  currentType: string;
  currentPriority: string;
  unreadOnly: boolean;
}

const NOTIFICATION_TYPES = [
  'ACCOUNT_ADDED',
  'EA_UPLOADED',
  'SCAN_PASSED',
  'SCAN_FAILED',
  'DEPLOYMENT_PROVISIONED',
  'EA_STARTED',
  'EA_STOPPED',
  'TERMINAL_RESTARTED',
  'TERMINAL_OFFLINE',
  'TERMINAL_RECOVERED',
  'POSITION_OPENED',
  'POSITION_CLOSED',
  'RISK_WARNING',
  'RISK_LIMIT_BREACHED',
  'AUTOMATED_TRADING_DISABLED',
  'CLOSE_ALL_REQUESTED',
  'CLOSE_ALL_COMPLETED',
  'DEPLOYMENT_QUARANTINED',
  'CREDENTIAL_REPLACEMENT_REQUIRED',
] as const;

const PRIORITY_BADGE: Record<string, string> = {
  CRITICAL: 'badge-danger',
  HIGH: 'badge-warning',
  NORMAL: 'badge-neutral',
  LOW: 'badge-info',
};

function formatType(type: string): string {
  return type.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function NotificationsListClient({
  notifications,
  total,
  currentQ,
  currentType,
  currentPriority,
  unreadOnly,
}: Props): React.ReactElement {
  const router = useRouter();

  function applyFilters(q: string, type: string, priority: string, unread: boolean) {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (type !== 'all') params.set('type', type);
    if (priority !== 'all') params.set('priority', priority);
    if (unread) params.set('unread', '1');
    router.push(`/notifications?${params.toString()}`);
  }

  return (
    <>
      <div className="page-header">
        <h1 className="page-title">Notifications</h1>
        <p className="page-description">Platform notifications and delivery status</p>
      </div>

      <div className="toolbar">
        <input
          className="search-input"
          type="search"
          placeholder="Search..."
          defaultValue={currentQ}
          onChange={(e) => applyFilters(e.target.value, currentType, currentPriority, unreadOnly)}
        />
        <select
          className="select-input"
          value={currentType}
          onChange={(e) => applyFilters(currentQ, e.target.value, currentPriority, unreadOnly)}
        >
          <option value="all">All Types</option>
          {NOTIFICATION_TYPES.map((t) => (
            <option key={t} value={t}>
              {formatType(t)}
            </option>
          ))}
        </select>
        <select
          className="select-input"
          value={currentPriority}
          onChange={(e) => applyFilters(currentQ, currentType, e.target.value, unreadOnly)}
        >
          <option value="all">All Priority</option>
          <option value="CRITICAL">Critical</option>
          <option value="HIGH">High</option>
          <option value="NORMAL">Normal</option>
          <option value="LOW">Low</option>
        </select>
        <label
          style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.8125rem' }}
        >
          <input
            type="checkbox"
            checked={unreadOnly}
            onChange={(e) => applyFilters(currentQ, currentType, currentPriority, e.target.checked)}
          />
          Unread only
        </label>
        <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
          {total} notification{total !== 1 ? 's' : ''}
        </span>
      </div>

      <div className="table-container">
        <table>
          <thead>
            <tr>
              <th>Type</th>
              <th>Title</th>
              <th>User</th>
              <th>Priority</th>
              <th>Deliveries</th>
              <th>Read</th>
              <th>Time</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {notifications.map((n) => (
              <tr key={n.id} style={{ opacity: n.read ? 0.7 : 1 }}>
                <td>
                  <span className="badge badge-neutral" style={{ fontSize: '0.7rem' }}>
                    {formatType(n.notificationType)}
                  </span>
                </td>
                <td>
                  <strong>{n.title}</strong>
                  <br />
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{n.body}</span>
                </td>
                <td style={{ fontSize: '0.8rem' }}>{n.userEmail}</td>
                <td>
                  <span className={`badge ${PRIORITY_BADGE[n.priority] ?? 'badge-neutral'}`}>
                    {n.priority}
                  </span>
                </td>
                <td style={{ fontSize: '0.75rem' }}>
                  {n.deliveries.map((d) => (
                    <div key={d.id}>
                      <span
                        className={`badge badge-${d.status === 'DELIVERED' || d.status === 'READ' ? 'success' : d.status === 'FAILED' ? 'danger' : 'neutral'}`}
                        style={{ fontSize: '0.65rem', marginRight: '0.25rem' }}
                      >
                        {d.channel}
                      </span>
                      {d.status}
                      {d.lastError && (
                        <span
                          style={{ color: 'var(--danger)', display: 'block', fontSize: '0.65rem' }}
                        >
                          {d.lastError}
                        </span>
                      )}
                      {d.suppressReason && (
                        <span
                          style={{
                            color: 'var(--text-muted)',
                            display: 'block',
                            fontSize: '0.65rem',
                          }}
                        >
                          {d.suppressReason}
                        </span>
                      )}
                    </div>
                  ))}
                </td>
                <td>{n.read ? 'Yes' : 'No'}</td>
                <td
                  style={{ color: 'var(--text-muted)', fontSize: '0.75rem', whiteSpace: 'nowrap' }}
                >
                  {new Date(n.createdAt).toLocaleString()}
                </td>
                <td>
                  {n.deepLink && (
                    <Link href={n.deepLink} className="btn btn-sm">
                      View
                    </Link>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
