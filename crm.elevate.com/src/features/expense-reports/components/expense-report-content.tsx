import { KpiCard } from '@/components/dashboard/kpi-card';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { ExpenseAnalysisReport } from '../types';
import { expenseCSV, expenseMoney } from '../report-utils';
import { ExpenseReportActions } from './report-actions';
import { ExpenseReportFilters } from './report-filters';
import { ExpenseReportTable } from './report-table';
import { ExpenseTransactionTable } from './transaction-table';
import { ExpenseMonthlyTrends } from './monthly-trends';

export function ExpenseAnalysisContent({ report }: { report: ExpenseAnalysisReport }): React.JSX.Element {
  const summary = report.summary;
  return (
    <div className="min-w-0 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4"><div><h1 className="text-3xl font-bold tracking-tight">Expense Analysis</h1><p className="mt-2 text-muted-foreground">Expense transactions, category totals and monthly spending.</p></div><ExpenseReportActions csv={expenseCSV(report)} filename={report.csv.filename} /></div>
      <ExpenseReportFilters query={report.filters} options={report.options} />
      <p className="text-sm text-muted-foreground">All views and exports use the same filtered expenses and India expense dates. Recorded By identifies the person who entered the expense. Branch attribution follows the recorder&apos;s current branch; expenses do not store a historical branch.</p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <KpiCard title="Total Expenses" value={expenseMoney(summary.totalExpenses)} showChevron={false} />
        <KpiCard title="Transactions" value={summary.transactionCount} showChevron={false} />
        <KpiCard title="Average Expense" value={expenseMoney(summary.averageExpense)} showChevron={false} />
        <KpiCard title="Top Category" value={summary.topCategory} showChevron={false} />
        <KpiCard title="Categories" value={summary.categoryCount} showChevron={false} />
        <KpiCard title="Recorded By" value={summary.recorderCount} showChevron={false} />
      </div>
      {report.transactions.length === 0 && <Card><CardContent className="p-6 text-muted-foreground" role="status">No expenses match these filters.</CardContent></Card>}
      <Tabs defaultValue="categories" className="space-y-4">
        <TabsList className="grid h-auto w-full grid-cols-2 md:grid-cols-4"><TabsTrigger value="categories">Categories</TabsTrigger><TabsTrigger value="users">Recorded By</TabsTrigger><TabsTrigger value="transactions">Transactions</TabsTrigger><TabsTrigger value="monthly">Monthly Trends</TabsTrigger></TabsList>
        <TabsContent value="categories"><ExpenseReportTable caption="Spending by category, ordered by total descending" headings={['Category', 'Expenses', 'Transactions', 'Share of Total', 'Average Expense']} rows={report.categories.map(category => ({ id: category.category, cells: [category.categoryName, expenseMoney(category.amount), category.transactionCount, `${category.percentage}%`, expenseMoney(category.averageExpense)] }))} /></TabsContent>
        <TabsContent value="users"><ExpenseReportTable caption="Spending grouped by the person who recorded it" headings={['Recorded By', 'Expenses', 'Transactions', 'Share of Total']} rows={report.recordedBy.map(person => ({ id: person.userId, cells: [person.userName, expenseMoney(person.amount), person.transactionCount, `${person.percentage}%`] }))} /></TabsContent>
        <TabsContent value="transactions"><ExpenseTransactionTable transactions={report.transactions} /></TabsContent>
        <TabsContent value="monthly"><ExpenseMonthlyTrends report={report} /></TabsContent>
      </Tabs>
    </div>
  );
}
