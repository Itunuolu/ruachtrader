'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { AdminArtifact } from '@/lib/types';

interface Props {
  artifacts: AdminArtifact[];
  total: number;
  page: number;
  totalPages: number;
  currentQ: string;
  currentStatus: string;
  canDownload: boolean;
}

export default function ArtifactListClient({
  artifacts,
  total,
  page,
  totalPages,
  currentQ,
  currentStatus,
}: Props): React.ReactElement {
  const router = useRouter();

  function handleSearch(q: string) {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (currentStatus !== 'all') params.set('status', currentStatus);
    router.push(`/artifacts?${params.toString()}`);
  }

  function handleStatusFilter(status: string) {
    const params = new URLSearchParams();
    if (currentQ) params.set('q', currentQ);
    if (status !== 'all') params.set('status', status);
    router.push(`/artifacts?${params.toString()}`);
  }

  function handlePage(p: number) {
    const params = new URLSearchParams();
    if (currentQ) params.set('q', currentQ);
    if (currentStatus !== 'all') params.set('status', currentStatus);
    if (p > 1) params.set('page', p.toString());
    router.push(`/artifacts?${params.toString()}`);
  }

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
    <>
      <div className="toolbar">
        <input
          className="search-input"
          type="search"
          placeholder="Search artifacts..."
          defaultValue={currentQ}
          onChange={(e) => handleSearch(e.target.value)}
        />
        <select
          className="select-input"
          value={currentStatus}
          onChange={(e) => handleStatusFilter(e.target.value)}
        >
          <option value="all">All Status</option>
          <option value="clean">Clean</option>
          <option value="pending">Pending</option>
          <option value="scanning">Scanning</option>
          <option value="infected">Infected</option>
          <option value="error">Error</option>
        </select>
        <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
          {total} artifact{total !== 1 ? 's' : ''}
        </span>
      </div>

      <div className="table-container">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>File</th>
              <th>Size</th>
              <th>Scan Status</th>
              <th>Versions</th>
              <th>User</th>
              <th>Uploaded</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {artifacts.length === 0 ? (
              <tr>
                <td colSpan={8}>
                  <div className="empty-state">
                    <p className="empty-state-text">No artifacts found</p>
                  </div>
                </td>
              </tr>
            ) : (
              artifacts.map((a) => (
                <tr key={a.id}>
                  <td>
                    <Link href={`/artifacts/${a.id}`}>
                      <strong>{a.name}</strong>
                    </Link>
                  </td>
                  <td>
                    <code style={{ fontSize: '0.8rem' }}>{a.fileName}</code>
                  </td>
                  <td>{(a.fileSize / 1024).toFixed(0)} KB</td>
                  <td>{scanBadge(a.scanStatus)}</td>
                  <td>{a.versionCount}</td>
                  <td style={{ fontSize: '0.8rem' }}>{a.userEmail}</td>
                  <td style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                    {new Date(a.createdAt).toLocaleDateString()}
                  </td>
                  <td>
                    <Link href={`/artifacts/${a.id}`} className="btn btn-sm">
                      View
                    </Link>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="pagination">
          <button className="btn btn-sm" disabled={page <= 1} onClick={() => handlePage(page - 1)}>
            Previous
          </button>
          <span style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
            Page {page} of {totalPages}
          </span>
          <button
            className="btn btn-sm"
            disabled={page >= totalPages}
            onClick={() => handlePage(page + 1)}
          >
            Next
          </button>
        </div>
      )}
    </>
  );
}
