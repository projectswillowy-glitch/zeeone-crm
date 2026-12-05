import { unstable_rethrow } from 'next/navigation';
import { Card, CardContent } from '@/components/ui/card';
import { getFinancialReport } from '../api';
import { displayedQuery, parseFinancialQuery, type FinancialQuery } from '../report-utils';
import type { FinancialReportKind } from '../types';
import { FinancialReportContent } from './report-content';
import { FinancialReportFilters } from './report-filters';
import { FinancialReportActions } from './report-actions';

export async function FinancialReportScreen({ kind, query = {} }: { kind: FinancialReportKind; query?: FinancialQuery }): Promise<React.JSX.Element> {
  try {
    const report = await getFinancialReport(kind, parseFinancialQuery(query, kind));
    return <FinancialReportContent report={report} />;
  } catch (error) {
    unstable_rethrow(error);
    const title = kind === 'invoice' ? 'Invoice Reports' : kind === 'income' ? 'Income Analysis' : 'Pending Payments';
    const invalid = error instanceof Error && error.name === 'ZodError';
    const message = invalid ? 'Check the report filters and date range.' : error instanceof Error ? error.message : 'Could not load the report';
    return <div className="space-y-6"><h1 className="text-3xl font-bold tracking-tight">{title}</h1><FinancialReportFilters kind={kind} query={displayedQuery(query, kind)} /><Card><CardContent className="space-y-4 p-6"><p role="alert" className="text-destructive">{message}</p><FinancialReportActions /></CardContent></Card></div>;
  }
}
