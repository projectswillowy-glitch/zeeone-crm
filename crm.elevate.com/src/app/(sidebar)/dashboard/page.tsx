import { Suspense } from 'react';
import { redirect, unstable_rethrow } from 'next/navigation';
import { auth } from '@/lib/auth';
import type { SessionUser } from '@/lib/auth';
import { getDashboardData } from '@/lib/actions/dashboard';
import { backendRequest } from '@/lib/api/backend-server';
import { DashboardView } from '@/components/dashboard/dashboard-view';
import { getFirstPermittedPath, hasFeatureAccess } from '@/lib/permissions';
import { sessionLogoutUrl } from '@/lib/session-logout';
import type { DashboardData } from '@/types/dashboard';

export const dynamic = 'force-dynamic';

async function BranchName() {
  try {
    const branch = await backendRequest<{ name: string } | null>('/ui/my-branch');
    return branch?.name || 'Branch User';
  } catch (error) {
    unstable_rethrow(error);
    console.warn('Dashboard branch fetch warning:', error);
    return 'Branch User';
  }
}

async function DashboardContent({ user, data, branchName }: {
  user: SessionUser;
  data: Promise<DashboardData>;
  branchName?: React.ReactNode;
}) {
  return <DashboardView user={user} dashboardData={await data} branchName={branchName} />;
}

export default async function Dashboard() {
  const session = await auth.api.getSession();
  if (!session) redirect('/login');
  const user = session.user;
  if (!hasFeatureAccess(user, 'dashboard')) {
    const permittedPath = getFirstPermittedPath(user);
    redirect(permittedPath === '/dashboard' ? sessionLogoutUrl('access-denied') : permittedPath);
  }

  const data = getDashboardData(
    user.role === 'telecaller' ? user.id : undefined,
    user.role || undefined,
    user.role === 'executive' ? user.branch || undefined : undefined,
  );
  const branchName = user.role === 'executive' && user.branch
    ? <Suspense fallback="Branch User"><BranchName /></Suspense>
    : undefined;

  return (
    <Suspense fallback={<DashboardView user={user} loading branchName={branchName} />}>
      <DashboardContent user={user} data={data} branchName={branchName} />
    </Suspense>
  );
}
