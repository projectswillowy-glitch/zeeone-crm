import { auth } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { BranchReportSkeleton } from '@/components/reports/branch/branch-report-skeleton';
import { BranchReportScreen } from '@/features/branch-reports/components/branch-report-screen';
import { canViewBranchAnalytics } from '@/features/branch-reports/permissions';
import type { BranchQuery } from '@/features/branch-reports/report-utils';

type SearchParams = Record<string, string | string[] | undefined>;

export default async function BranchReportPage({ searchParams }: { searchParams: Promise<SearchParams> }): Promise<React.JSX.Element> {
  const session = await auth.api.getSession();
  if (!session) redirect('/login');
  if (!canViewBranchAnalytics(session.user)) redirect('/reports');
  const params = await searchParams;
  const query: BranchQuery = {};
  for (const key of ['search', 'from', 'to', 'branchId'] as const) {
    if (typeof params[key] === 'string') query[key] = params[key];
  }
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="@container/main mx-auto flex w-full min-w-0 max-w-[1150px] flex-1 flex-col gap-6 px-5 py-4 sm:p-6">
        <Suspense key={JSON.stringify(query)} fallback={<BranchReportSkeleton />}>
          <BranchReportScreen query={query} />
        </Suspense>
      </div>
    </div>
  );
}
