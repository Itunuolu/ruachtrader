import { getSession, canDownloadArtifact } from '@/lib/auth';
import { redirect } from 'next/navigation';
import SidebarLayout from '../../sidebar-layout';
import { mockArtifacts } from '@/lib/data';

export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function ArtifactDetailPage({
  params,
}: PageProps): Promise<React.ReactElement> {
  const session = await getSession();
  if (!session) redirect('/login');

  const { id } = await params;
  const artifact = mockArtifacts.find((a) => a.id === id);
  if (!artifact) redirect('/artifacts');

  const canDownload = canDownloadArtifact(session.role);

  const scanBadge = (status: string) => {
    switch (status) {
      case 'clean':
        return <span className="badge badge-success">Clean</span>;
      case 'infected':
        return <span className="badge badge-danger">Infected</span>;
      case 'scanning':
        return <span className="badge badge-warning">Scanning</span>;
      case 'pending':
        return <span className="badge badge-neutral">Pending</span>;
      case 'error':
        return <span className="badge badge-danger">Error</span>;
      default:
        return <span className="badge badge-neutral">{status}</span>;
    }
  };

  return (
    <SidebarLayout role={session.role} userEmail={session.email} displayName={session.displayName}>
      <div className="page-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <a href="/artifacts" style={{ fontSize: '0.875rem' }}>
            &larr; Artifacts
          </a>
          <h1 className="page-title" style={{ margin: 0 }}>
            {artifact.name}
          </h1>
        </div>
        <p className="page-description">{artifact.fileName}</p>
      </div>

      <div className="detail-grid">
        <div className="card">
          <h2 className="card-title" style={{ marginBottom: '1rem' }}>
            File Details
          </h2>
          <div className="detail-field">
            <div className="detail-label">File Name</div>
            <div className="detail-value">
              <code>{artifact.fileName}</code>
            </div>
          </div>
          <div className="detail-field">
            <div className="detail-label">Size</div>
            <div className="detail-value">{(artifact.fileSize / 1024).toFixed(0)} KB</div>
          </div>
          <div className="detail-field">
            <div className="detail-label">Versions</div>
            <div className="detail-value">{artifact.versionCount}</div>
          </div>
          <div className="detail-field">
            <div className="detail-label">Uploaded</div>
            <div className="detail-value">{new Date(artifact.createdAt).toLocaleString()}</div>
          </div>
        </div>

        <div className="card">
          <h2 className="card-title" style={{ marginBottom: '1rem' }}>
            Scan Information
          </h2>
          <div className="detail-field">
            <div className="detail-label">Status</div>
            <div className="detail-value">{scanBadge(artifact.scanStatus)}</div>
          </div>
          {artifact.scanResult && (
            <div className="detail-field">
              <div className="detail-label">Result</div>
              <div className="detail-value">{artifact.scanResult}</div>
            </div>
          )}
          {artifact.scanError && (
            <div className="detail-field">
              <div className="detail-label">Error</div>
              <div className="detail-value" style={{ color: 'var(--danger)' }}>
                {artifact.scanError}
              </div>
            </div>
          )}
          {artifact.quarantineReason && (
            <div className="detail-field">
              <div className="detail-label">Quarantine Reason</div>
              <div className="detail-value" style={{ color: 'var(--danger)' }}>
                {artifact.quarantineReason}
              </div>
            </div>
          )}
        </div>

        <div className="card">
          <h2 className="card-title" style={{ marginBottom: '1rem' }}>
            Owner
          </h2>
          <div className="detail-field">
            <div className="detail-label">User</div>
            <div className="detail-value">{artifact.userEmail}</div>
          </div>
          <div className="detail-field">
            <div className="detail-label">User ID</div>
            <div className="detail-value">
              <code>{artifact.userId}</code>
            </div>
          </div>
        </div>
      </div>

      <div className="danger-zone">
        <h2 className="danger-zone-title">Danger Zone</h2>
        {artifact.scanStatus === 'infected' && (
          <p
            style={{
              fontSize: '0.875rem',
              color: 'var(--text-secondary)',
              marginBottom: '0.75rem',
            }}
          >
            This artifact is quarantined. Review the scan result before taking action.
          </p>
        )}
        <button className="btn btn-danger" disabled>
          Delete Artifact
        </button>
        {!canDownload && (
          <span style={{ marginLeft: '0.75rem', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
            Download not available for support agents
          </span>
        )}
      </div>
    </SidebarLayout>
  );
}
