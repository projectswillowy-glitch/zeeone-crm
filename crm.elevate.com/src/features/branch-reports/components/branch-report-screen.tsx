import { unstable_rethrow } from 'next/navigation';
import { Card, CardContent } from '@/components/ui/card';
import { BranchReportContent } from '@/components/reports/branch/branch-report-content';
import { getBranchAnalytics } from '@/features/branch-reports/api';
import { indiaDateKey, parseBranchQuery, type BranchQuery } from '@/features/branch-reports/report-utils';
import { BranchReportFilters } from './branch-report-filters';
import { BranchReportActions } from './branch-report-actions';

export async function BranchReportScreen({ query }: { query: BranchQuery }): Promise<React.JSX.Element> {
  const today = indiaDateKey();
  const displayedQuery = { ...query, from: query.from || `${today.slice(0, 7)}-01`, to: query.to || today };
  try {
    const filters = parseBranchQuery(displayedQuery);
    const report = await getBranchAnalytics(filters);
    return <BranchReportContent reportData={report} filters={<BranchReportFilters query={displayedQuery} />} />;
  } catch (error) {
    unstable_rethrow(error);
    const message = error instanceof Error ? error.message : 'Could not load Branch Analytics';
    const invalid = error instanceof Error && error.name === 'ZodError';
    return (
      <div className="space-y-6">
        <h1 className="text-3xl font-bold tracking-tight">Branch Analytics Report</h1>
        <BranchReportFilters query={displayedQuery} />
        <Card><CardContent className="space-y-4 p-6">
          <p role="alert" className="text-destructive">{invalid ? 'Enter valid dates with the start date on or before the end date.' : message}</p>
          <BranchReportActions />
        </CardContent></Card>
      </div>
    );
  }
}
