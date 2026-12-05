import { unstable_rethrow } from 'next/navigation';
import { Card, CardContent } from '@/components/ui/card';
import { getExpenseAnalysis } from '../api';
import { expenseDateKey, parseExpenseQuery, type ExpenseQuery } from '../report-utils';
import { ExpenseAnalysisContent } from './expense-report-content';
import { ExpenseReportActions } from './report-actions';
import { ExpenseReportFilters } from './report-filters';

export async function ExpenseReportScreen({ query }: { query: ExpenseQuery }): Promise<React.JSX.Element> {
  const today = expenseDateKey();
  const displayed = { ...query, from: query.from ?? `${today.slice(0, 7)}-01`, to: query.to ?? today };
  try {
    const report = await getExpenseAnalysis(parseExpenseQuery(displayed));
    return <ExpenseAnalysisContent report={report} />;
  } catch (error) {
    unstable_rethrow(error);
    const invalid = error instanceof Error && error.name === 'ZodError';
    const message = error instanceof Error ? error.message : 'Could not load Expense Analysis';
    return <div className="space-y-6"><h1 className="text-3xl font-bold tracking-tight">Expense Analysis</h1><ExpenseReportFilters query={displayed} /><Card><CardContent className="space-y-4 p-6"><p role="alert" className="text-destructive">{invalid ? 'Check the filters and select valid dates with the start date on or before the end date.' : message}</p><ExpenseReportActions /></CardContent></Card></div>;
  }
}
