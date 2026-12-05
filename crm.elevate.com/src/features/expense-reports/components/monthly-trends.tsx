import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { ExpenseAnalysisReport } from '../types';
import { expenseMoney } from '../report-utils';
import { ExpenseReportTable } from './report-table';

export function ExpenseMonthlyTrends({ report }: { report: ExpenseAnalysisReport }): React.JSX.Element {
  const headings = ['Month', 'Expenses', 'Transactions'];
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Every month intersecting the selected dates is included, including zero-spend months. First and last months may be partial.</p>
      <Card><CardHeader><CardTitle>Overall Monthly Spending</CardTitle></CardHeader><CardContent>
        <ExpenseReportTable caption="Monthly spending for all matching expenses" headings={headings} rows={report.monthlyTrend.map(month => ({ id: month.month, cells: [month.month, expenseMoney(month.amount), month.transactionCount] }))} />
      </CardContent></Card>
      {report.categories.map(category => <Card key={category.category}><CardHeader><CardTitle>{category.categoryName}</CardTitle></CardHeader><CardContent>
        <ExpenseReportTable caption={`${category.categoryName} monthly spending`} headings={headings} rows={category.monthlyTrend.map(month => ({ id: month.month, cells: [month.month, expenseMoney(month.amount), month.transactionCount] }))} />
      </CardContent></Card>)}
    </div>
  );
}
