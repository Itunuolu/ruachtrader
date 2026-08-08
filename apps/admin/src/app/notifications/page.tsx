import { getSession } from '@/lib/auth';
import { redirect } from 'next/navigation';
import SidebarLayout from '../sidebar-layout';
import { mockNotifications } from '@/lib/data';
import NotificationsListClient from './notifications-list-client';

export const dynamic = 'force-dynamic';

interface PageProps {
  searchParams: Promise<{ q?: string; type?: string; priority?: string; unread?: string }>;
}

export default async function NotificationsPage({
  searchParams,
}: PageProps): Promise<React.ReactElement> {
  const session = await getSession();
  if (!session) redirect('/login');

  const params = await searchParams;
  const q = params.q ?? '';
  const typeFilter = params.type ?? 'all';
  const priorityFilter = params.priority ?? 'all';
  const unreadOnly = params.unread === '1';

  let filtered = [...mockNotifications];
  if (unreadOnly) filtered = filtered.filter((n) => !n.read);
  if (typeFilter !== 'all') filtered = filtered.filter((n) => n.notificationType === typeFilter);
  if (priorityFilter !== 'all') filtered = filtered.filter((n) => n.priority === priorityFilter);
  if (q) {
    const lq = q.toLowerCase();
    filtered = filtered.filter(
      (n) => n.title.toLowerCase().includes(lq) || n.body.toLowerCase().includes(lq),
    );
  }

  return (
    <SidebarLayout role={session.role} userEmail={session.email} displayName={session.displayName}>
      <NotificationsListClient
        notifications={filtered}
        total={filtered.length}
        currentQ={q}
        currentType={typeFilter}
        currentPriority={priorityFilter}
        unreadOnly={unreadOnly}
      />
    </SidebarLayout>
  );
}
