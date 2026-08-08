import { getSession, canDownloadArtifact } from '@/lib/auth';
import { redirect } from 'next/navigation';
import SidebarLayout from '../sidebar-layout';
import { mockArtifacts, paginate } from '@/lib/data';
import ArtifactListClient from './artifact-list-client';

export const dynamic = 'force-dynamic';

interface PageProps {
  searchParams: Promise<{ q?: string; page?: string; status?: string }>;
}

export default async function ArtifactsPage({
  searchParams,
}: PageProps): Promise<React.ReactElement> {
  const session = await getSession();
  if (!session) redirect('/login');

  const params = await searchParams;
  const page = Math.max(1, parseInt(params.page ?? '1', 10) || 1);
  const pageSize = 10;
  const statusFilter = params.status ?? 'all';

  let filtered = [...mockArtifacts];
  if (params.q) {
    const lq = params.q.toLowerCase();
    filtered = filtered.filter(
      (a) => a.name.toLowerCase().includes(lq) || a.fileName.toLowerCase().includes(lq),
    );
  }
  if (statusFilter !== 'all') {
    filtered = filtered.filter((a) => a.scanStatus === statusFilter);
  }

  const paginated = paginate(filtered, page, pageSize);

  return (
    <SidebarLayout role={session.role} userEmail={session.email} displayName={session.displayName}>
      <div className="page-header">
        <h1 className="page-title">EA Artifacts</h1>
        <p className="page-description">Uploaded Expert Advisors and scan status</p>
      </div>

      <ArtifactListClient
        artifacts={paginated.items}
        total={paginated.total}
        page={paginated.page}
        totalPages={paginated.totalPages}
        currentQ={params.q ?? ''}
        currentStatus={statusFilter}
        canDownload={canDownloadArtifact(session.role)}
      />
    </SidebarLayout>
  );
}
