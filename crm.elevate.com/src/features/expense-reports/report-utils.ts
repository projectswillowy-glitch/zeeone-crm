import { z } from 'zod';
import type { ExpenseAnalysisFilters, ExpenseAnalysisReport } from './types';

export type ExpenseQuery = Partial<Record<keyof ExpenseAnalysisFilters, string>>;
export const categoryLabels = {
  OFFICE_SUPPLIES: 'Office Supplies', TRAVEL: 'Travel', UTILITIES: 'Utilities', MARKETING: 'Marketing',
  MEALS: 'Meals', EQUIPMENT: 'Equipment', SOFTWARE: 'Software', OTHER: 'Other',
} as const;

export function expenseDateKey(date: Date | string = new Date()): string {
  return new Date(new Date(date).getTime() + 19800000).toISOString().slice(0, 10);
}

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, 'Enter a valid date');

export function parseExpenseQuery(query: ExpenseQuery): ExpenseAnalysisFilters {
  const today = expenseDateKey();
  const optional = z.string().trim().optional().transform(value => value && value !== 'all' ? value : undefined);
  return z.object({
    from: dateSchema.default(`${today.slice(0, 7)}-01`), to: dateSchema.default(today),
    search: z.string().trim().optional().transform(value => value || undefined), userId: optional, branchId: optional,
    category: z.enum(['OFFICE_SUPPLIES', 'TRAVEL', 'UTILITIES', 'MARKETING', 'MEALS', 'EQUIPMENT', 'SOFTWARE', 'OTHER']).optional(),
    sortBy: z.enum(['date', 'amount', 'category']).default('date'), sortOrder: z.enum(['asc', 'desc']).default('desc'),
  }).refine(value => value.from <= value.to, 'Start date must be on or before end date').parse({
    ...query, category: query.category && query.category !== 'all' ? query.category : undefined,
  });
}

export function expenseMoney(amount: string): string {
  const [whole, fraction = '00'] = amount.split('.');
  const negative = whole.startsWith('-');
  const digits = negative ? whole.slice(1) : whole;
  return `${negative ? '-' : ''}₹${new Intl.NumberFormat('en-IN').format(BigInt(digits))}.${fraction.padEnd(2, '0')}`;
}

export function expenseCSV(report: ExpenseAnalysisReport): string {
  const filters = report.filters;
  const rows: string[][] = [
    ['Expense Analysis Report'], ['From (India)', filters.from], ['To (India)', filters.to], ['Date Basis', 'Expense Date'],
    ['Search', filters.search || ''], ['Category', filters.category || 'all'], ['Recorded By', filters.userId || 'all'],
    ["Recorder's Current Branch", filters.branchId || 'all'], ['Transaction Sort', filters.sortBy], ['Sort Order', filters.sortOrder],
    ['Total Expenses (INR)', report.summary.totalExpenses], ['Transaction Count', String(report.summary.transactionCount)],
    ['Average Expense (INR)', report.summary.averageExpense], ['Top Category', report.summary.topCategory], [],
    report.csv.headers, ...report.csv.rows, [],
    ['Category Breakdown'], ['Category', 'Amount (INR)', 'Transactions', 'Share (%)', 'Average Expense (INR)'],
    ...report.categories.map(category => [category.categoryName, category.amount, String(category.transactionCount), String(category.percentage), category.averageExpense]), [],
    ['Recorded By Analysis'], ['Recorded By', 'Amount (INR)', 'Transactions', 'Share (%)'],
    ...report.recordedBy.map(person => [person.userName, person.amount, String(person.transactionCount), String(person.percentage)]), [],
    ['Monthly Trend'], ['Month', 'Amount (INR)', 'Transactions'],
    ...report.monthlyTrend.map(month => [month.month, month.amount, String(month.transactionCount)]), [],
    ['Category Monthly Trends'], ['Category', 'Month', 'Amount (INR)', 'Transactions'],
    ...report.categories.flatMap(category => category.monthlyTrend.map(month => [category.categoryName, month.month, month.amount, String(month.transactionCount)])),
  ];
  const escape = (value: string): string => {
    const text = /^\s*[=+\-@]/.test(value) && !/^-?\d+(\.\d+)?$/.test(value) ? `'${value}` : value;
    return `"${text.replace(/"/g, '""')}"`;
  };
  return '\uFEFF' + rows.map(row => row.map(escape).join(',')).join('\r\n');
}
