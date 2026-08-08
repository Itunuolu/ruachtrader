'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { AdminRole } from '@/lib/types';

interface SidebarLayoutProps {
  children: React.ReactNode;
  role: AdminRole;
  userEmail: string;
  displayName: string;
}

export default function SidebarLayout({
  children,
  role,
  userEmail,
  displayName,
}: SidebarLayoutProps): React.ReactElement {
  const pathname = usePathname();
  const router = useRouter();

  const isActive = (path: string) => pathname.startsWith(path);

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
  }

  return (
    <div className="admin-layout">
      <aside className="sidebar">
        <div className="sidebar-logo">RuachTrader Admin</div>

        <nav className="sidebar-nav">
          <div className="sidebar-section">Overview</div>
          <Link
            href="/dashboard"
            className={`sidebar-link${isActive('/dashboard') ? ' active' : ''}`}
          >
            Dashboard
          </Link>

          <div className="sidebar-section">Management</div>
          <Link href="/users" className={`sidebar-link${isActive('/users') ? ' active' : ''}`}>
            Users
          </Link>
          <Link href="/brokers" className={`sidebar-link${isActive('/brokers') ? ' active' : ''}`}>
            Brokers &amp; Servers
          </Link>
          <Link
            href="/artifacts"
            className={`sidebar-link${isActive('/artifacts') ? ' active' : ''}`}
          >
            EA Artifacts
          </Link>
          <Link
            href="/artifacts/quarantined"
            className={`sidebar-link${isActive('/artifacts/quarantined') ? ' active' : ''}`}
          >
            Quarantined Review
          </Link>
          <Link
            href="/deployments"
            className={`sidebar-link${isActive('/deployments') ? ' active' : ''}`}
          >
            Deployments
          </Link>

          <div className="sidebar-section">Infrastructure</div>
          <Link
            href="/terminals"
            className={`sidebar-link${isActive('/terminals') ? ' active' : ''}`}
          >
            Terminal Hosts
          </Link>

          <div className="sidebar-section">Monitoring</div>
          <Link
            href="/notifications"
            className={`sidebar-link${isActive('/notifications') ? ' active' : ''}`}
          >
            Notifications
          </Link>
          <Link
            href="/risk/incidents"
            className={`sidebar-link${isActive('/risk') ? ' active' : ''}`}
          >
            Risk Incidents
          </Link>
          <Link
            href="/audit/events"
            className={`sidebar-link${isActive('/audit/events') ? ' active' : ''}`}
          >
            Audit Events
          </Link>
          <Link
            href="/audit/security"
            className={`sidebar-link${isActive('/audit/security') ? ' active' : ''}`}
          >
            Security Events
          </Link>

          {role === 'support' && (
            <>
              <div className="sidebar-section">Support</div>
              <Link
                href="/support/users"
                className={`sidebar-link${isActive('/support/users') ? ' active' : ''}`}
              >
                Support: Users
              </Link>
              <Link
                href="/support/deployments"
                className={`sidebar-link${isActive('/support/deployments') ? ' active' : ''}`}
              >
                Support: Deployments
              </Link>
              <Link
                href="/support/terminals"
                className={`sidebar-link${isActive('/support/terminals') ? ' active' : ''}`}
              >
                Support: Terminals
              </Link>
            </>
          )}

          {role === 'admin' && (
            <>
              <div className="sidebar-section">System</div>
              <Link href="/emergency" className="sidebar-link danger">
                Emergency Stop
              </Link>
            </>
          )}
        </nav>

        <div className="sidebar-footer">
          <div style={{ fontSize: '0.8125rem', marginBottom: '0.25rem' }}>{displayName}</div>
          <div style={{ fontSize: '0.7rem', color: '#94a3b8', overflowWrap: 'anywhere' }}>
            {userEmail}
          </div>
          <div style={{ fontSize: '0.7rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            {role}
          </div>
          <button
            onClick={handleLogout}
            className="btn btn-sm"
            style={{
              marginTop: '0.5rem',
              background: 'transparent',
              color: '#94a3b8',
              borderColor: '#334155',
            }}
          >
            Sign Out
          </button>
        </div>
      </aside>

      <main className="main-content">{children}</main>
    </div>
  );
}
