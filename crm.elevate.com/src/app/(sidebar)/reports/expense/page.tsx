import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { FinancialReportSkeleton } from '@/components/reports/financial/financial-report-skeleton';
import { canViewExpenseAnalysis } from '@/features/expense-reports/permissions';
import { ExpenseReportScreen } from '@/features/expense-reports/components/report-screen';
import type { ExpenseQuery } from '@/features/expense-reports/report-utils';

const filterKeys = ['from', 'to', 'search', 'category', 'userId', 'branchId', 'sortBy', 'sortOrder'] as const;
type SearchParams = Record<string, string | string[] | undefined>;

export default async function ExpenseReportPage({ searchParams }: { searchParams: Promise<SearchParams> }): Promise<React.JSX.Element> {
  const session = await auth.api.getSession();
  if (!session) redirect('/login');
  if (!canViewExpenseAnalysis(session.user)) redirect('/reports');
  const params = await searchParams;
  const query: ExpenseQuery = {};
  for (const key of filterKeys) if (typeof params[key] === 'string') query[key] = params[key];
  return <div className="flex min-w-0 flex-1 flex-col"><div className="@container/main mx-auto flex w-full min-w-0 max-w-[1150px] flex-1 flex-col gap-6 px-5 py-4 sm:p-6"><Suspense key={JSON.stringify(query)} fallback={<FinancialReportSkeleton />}><ExpenseReportScreen query={query} /></Suspense></div></div>;
}
