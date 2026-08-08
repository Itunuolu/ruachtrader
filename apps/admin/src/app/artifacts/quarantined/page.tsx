import { getSession, canModifyUser } from '@/lib/auth';
import { redirect } from 'next/navigation';
import SidebarLayout from '../../sidebar-layout';
import { mockArtifacts } from '@/lib/data';

export const dynamic = 'force-dynamic';

export default async function QuarantinedPage(): Promise<React.ReactElement> {
  const session = await getSession();
  if (!session) redirect('/login');
  if (!canModifyUser(session.role)) redirect('/dashboard');

  const quarantined = mockArtifacts.filter(
    (a) => a.scanStatus === 'infected' || a.scanStatus === 'error',
  );

  return (
    <SidebarLayout role={session.role} userEmail={session.email} displayName={session.displayName}>
      <div className="page-header">
        <h1 className="page-title">Quarantined Artifacts</h1>
        <p className="page-description">Review and disposition flagged EA files</p>
      </div>

      {quarantined.length === 0 ? (
        <div className="card">
          <div className="empty-state">
            <div className="empty-state-icon">&#10003;</div>
            <p className="empty-state-text">No quarantined artifacts</p>
          </div>
        </div>
      ) : (
        <div className="table-container">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>File</th>
                <th>Status</th>
                <th>Reason</th>
                <th>User</th>
                <th>Uploaded</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {quarantined.map((a) => (
                <tr key={a.id}>
                  <td>
                    <strong>{a.name}</strong>
                  </td>
                  <td>
                    <code style={{ fontSize: '0.8rem' }}>{a.fileName}</code>
                  </td>
                  <td>
                    <span
                      className={`badge badge-${a.scanStatus === 'infected' ? 'danger' : 'warning'}`}
                    >
                      {a.scanStatus === 'infected' ? 'Threat' : 'Error'}
                    </span>
                  </td>
                  <td
                    style={{
                      fontSize: '0.8rem',
                      maxWidth: '200px',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {a.quarantineReason ?? a.scanError ?? '—'}
                  </td>
                  <td style={{ fontSize: '0.8rem' }}>{a.userEmail}</td>
                  <td style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                    {new Date(a.createdAt).toLocaleDateString()}
                  </td>
                  <td>
                    <button className="btn btn-sm btn-danger" disabled>
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </SidebarLayout>
  );
}
