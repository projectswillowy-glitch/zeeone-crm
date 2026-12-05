import { z } from 'zod';
import type { FinancialAnalysisReport, FinancialFilters, FinancialReportKind } from './types';

export type FinancialQuery = Partial<Record<keyof FinancialFilters, string>>;
export const financialFilterKeys = ['from', 'to', 'search', 'status', 'branchId', 'userId', 'priority', 'paymentState', 'paymentMode', 'category', 'sortBy', 'sortOrder'] as const;
export function financialDate(date: Date = new Date()): string {
  return new Date(date.getTime() + 19800000).toISOString().slice(0, 10);
}

const optional = z.string().trim().optional().transform(value => value && value !== 'all' ? value : undefined);
const date = optional.pipe(z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}, 'Enter a valid date').optional());
const choice = <const T extends string>(values: [T, ...T[]]) => optional.pipe(z.enum(values).optional());

export function displayedQuery(query: FinancialQuery, kind: FinancialReportKind): FinancialQuery {
  if (kind === 'pending-payment') return query;
  const today = financialDate();
  return { ...query, from: query.from || `${today.slice(0, 7)}-01`, to: query.to || today };
}

export function parseFinancialQuery(query: FinancialQuery, kind: FinancialReportKind): FinancialFilters {
  return z.object({
    from: date, to: date, search: z.string().trim().optional().transform(value => value || undefined), branchId: optional, userId: optional,
    status: choice(['DRAFT', 'SENT', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED']),
    priority: choice(['high', 'medium', 'low']), paymentState: choice(['overdue', 'upcoming', 'no_due_date']),
    paymentMode: optional, category: optional,
    sortBy: choice(['date', 'amount', 'name', 'daysOverdue']).transform(value => value ?? 'date'),
    sortOrder: choice(['asc', 'desc']).transform(value => value ?? 'desc'),
  }).refine(value => !value.from || !value.to || (value.from <= value.to && Number(value.to.slice(0, 4)) - Number(value.from.slice(0, 4)) <= 10), 'Select an ordered date range of at most ten years').parse(displayedQuery(query, kind));
}

export function financialMoney(amount: string): string {
  const negative = amount.startsWith('-');
  const [whole, fraction = '00'] = (negative ? amount.slice(1) : amount).split('.');
  return `${negative ? '-' : ''}₹${new Intl.NumberFormat('en-IN').format(BigInt(whole))}.${fraction.padEnd(2, '0')}`;
}

export function financialCSV(report: FinancialAnalysisReport): string {
  const escape = (value: string): string => {
    const text = /^\s*[=+\-@]/.test(value) && !/^-?\d+(\.\d+)?$/.test(value) ? `'${value}` : value;
    return `"${text.replace(/"/g, '""')}"`;
  };
  return '\uFEFF' + [report.csv.headers, ...report.csv.rows].map(row => row.map(escape).join(',')).join('\r\n');
}
