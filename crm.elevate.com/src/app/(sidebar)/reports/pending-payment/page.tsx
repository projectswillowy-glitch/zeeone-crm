import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { FinancialReportSkeleton } from '@/components/reports/financial/financial-report-skeleton';
import { canViewFinancialReport } from '@/features/financial-reports/permissions';
import { FinancialReportScreen } from '@/features/financial-reports/components/report-screen';
import { financialFilterKeys, type FinancialQuery } from '@/features/financial-reports/report-utils';

type SearchParams = Record<string, string | string[] | undefined>;
export default async function ReportPage({ searchParams }: { searchParams: Promise<SearchParams> }): Promise<React.JSX.Element> {
  const session = await auth.api.getSession();
  if (!session) redirect('/login');
  if (!canViewFinancialReport(session.user, 'pending-payment')) redirect('/reports');
  const params = await searchParams;
  const query: FinancialQuery = {};
  for (const key of financialFilterKeys) if (typeof params[key] === 'string') query[key] = params[key];
  return <div className="flex min-w-0 flex-1 flex-col"><div className="@container/main mx-auto flex w-full min-w-0 max-w-[1150px] flex-1 flex-col gap-6 px-5 py-4 sm:p-6"><Suspense key={JSON.stringify(query)} fallback={<FinancialReportSkeleton />}><FinancialReportScreen kind="pending-payment" query={query} /></Suspense></div></div>;
}
