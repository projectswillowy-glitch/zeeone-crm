import Link from 'next/link';
import type { ExpenseTransaction } from '../types';
import { expenseDateKey, expenseMoney } from '../report-utils';
import { ExpenseReportTable } from './report-table';

export function ExpenseTransactionTable({ transactions }: { transactions: ExpenseTransaction[] }): React.JSX.Element {
  const rows = transactions.map(row => ({
    id: row.id,
    cells: [
      <span key="date" className="whitespace-nowrap">{expenseDateKey(row.expenseDate)}</span>,
      <div key="title"><Link className="font-medium text-primary hover:underline" href={`/expenses/${encodeURIComponent(row.id)}`}>{row.title}</Link><p className="text-xs text-muted-foreground">{row.id}</p></div>,
      <p key="description" className="min-w-40 whitespace-pre-wrap">{row.description || '—'}</p>,
      <p key="notes" className="min-w-40 whitespace-pre-wrap">{row.notes || '—'}</p>,
      row.categoryName,
      <span key="amount" className="whitespace-nowrap">{expenseMoney(row.amount)}</span>,
      row.recordedByName, row.recorderBranchName,
    ],
  }));
  return <ExpenseReportTable caption="Expenses matching the applied filters and transaction sort" headings={['Expense Date', 'Title / ID', 'Description', 'Notes', 'Category', 'Amount', 'Recorded By', "Recorder's Current Branch"]} rows={rows} />;
}
