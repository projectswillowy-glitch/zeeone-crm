import type { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { ForbiddenError } from '../../errors/app-error.js';
import { decimal } from '../../shared/utils/money.js';
import { hasFeatureAccess } from './support/lib/permissions.js';
import type { WorkflowUser } from './workflow-user.js';
import type { ExpenseAnalysisCategory, ExpenseAnalysisReport, ExpenseMonth, ExpenseTransaction } from './support/types/expense-analysis.js';

const categoryLabels: Record<ExpenseAnalysisCategory, string> = {
  OFFICE_SUPPLIES: 'Office Supplies', TRAVEL: 'Travel', UTILITIES: 'Utilities', MARKETING: 'Marketing',
  MEALS: 'Meals', EQUIPMENT: 'Equipment', SOFTWARE: 'Software', OTHER: 'Other',
};
const categoryIds = ['OFFICE_SUPPLIES', 'TRAVEL', 'UTILITIES', 'MARKETING', 'MEALS', 'EQUIPMENT', 'SOFTWARE', 'OTHER'] as const;
const indiaOffsetMs = 19800000;
const dayMs = 86400000;
const indiaDayKey = (date: Date): string => new Date(date.getTime() + indiaOffsetMs).toISOString().slice(0, 10);
const moneyString = (amount: Prisma.Decimal): string => amount.toFixed(Math.max(2, amount.decimalPlaces()));
const dateKeySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, 'Enter a valid date');
const optionalFilter = z.string().trim().optional().transform(value => value && value !== 'all' ? value : undefined);
const filterSchema = z.object({
  from: dateKeySchema.optional(), to: dateKeySchema.optional(),
  dateRange: z.object({ from: z.coerce.date(), to: z.coerce.date() }).optional(),
  search: z.string().trim().optional().transform(value => value || undefined), userId: optionalFilter, branchId: optionalFilter,
  category: z.enum(categoryIds).optional(),
  sortBy: z.enum(['date', 'amount', 'category']).default('date'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

function accessScope(user: WorkflowUser): Prisma.ExpenseWhereInput {
  if (!hasFeatureAccess(user, 'reports') || !hasFeatureAccess(user, 'expenses')) {
    throw new ForbiddenError('Reporting and expense access required');
  }
  const role = (user.role || '').toLowerCase().trim();
  if (['admin', 'super admin', 'accounts'].includes(role)) return {};
  if (['executive', 'manager', 'branch manager'].includes(role)) {
    if (!user.branch) throw new ForbiddenError('A branch is required to view expense reports');
    return { createdBy: { branch: user.branch } };
  }
  return { createdById: user.id };
}

function monthKeys(from: string, to: string): string[] {
  const [fromYear, fromMonth] = from.split('-').map(Number);
  const [toYear, toMonth] = to.split('-').map(Number);
  const keys: string[] = [];
  for (let index = fromYear * 12 + fromMonth - 1; index <= toYear * 12 + toMonth - 1; index++) {
    keys.push(`${String(Math.floor(index / 12)).padStart(4, '0')}-${String(index % 12 + 1).padStart(2, '0')}`);
  }
  return keys;
}

function monthlyTotals(rows: ExpenseTransaction[], months: string[]): ExpenseMonth[] {
  const totals = new Map<string, { amount: Prisma.Decimal; count: number }>();
  for (const row of rows) {
    const key = indiaDayKey(new Date(row.expenseDate)).slice(0, 7);
    const total = totals.get(key) ?? { amount: decimal(0), count: 0 };
    total.amount = total.amount.plus(row.amount);
    total.count += 1;
    totals.set(key, total);
  }
  return months.map(month => ({ month, amount: moneyString(totals.get(month)?.amount ?? decimal(0)), transactionCount: totals.get(month)?.count ?? 0 }));
}

function sum(rows: ExpenseTransaction[]): Prisma.Decimal {
  return rows.reduce((total, row) => total.plus(row.amount), decimal(0));
}

function percentage(amount: Prisma.Decimal, total: Prisma.Decimal): number {
  return total.isZero() ? 0 : amount.div(total).times(100).toDecimalPlaces(1).toNumber();
}

function categoryTotals(rows: ExpenseTransaction[], total: Prisma.Decimal, months: string[]): ExpenseAnalysisReport['categories'] {
  return categoryIds.flatMap(category => {
    const entries = rows.filter(row => row.category === category);
    if (!entries.length) return [];
    const amount = sum(entries);
    return [{ category, categoryName: categoryLabels[category], amount: moneyString(amount), transactionCount: entries.length,
      percentage: percentage(amount, total), averageExpense: amount.div(entries.length).toFixed(2), monthlyTrend: monthlyTotals(entries, months) }];
  }).sort((a, b) => decimal(b.amount).comparedTo(a.amount) || a.categoryName.localeCompare(b.categoryName));
}

function recorderTotals(rows: ExpenseTransaction[], total: Prisma.Decimal): ExpenseAnalysisReport['recordedBy'] {
  const ids = [...new Set(rows.map(row => row.recordedById))];
  return ids.map(userId => {
    const entries = rows.filter(row => row.recordedById === userId);
    const amount = sum(entries);
    return { userId, userName: entries[0].recordedByName, amount: moneyString(amount), transactionCount: entries.length, percentage: percentage(amount, total) };
  }).sort((a, b) => decimal(b.amount).comparedTo(a.amount) || a.userName.localeCompare(b.userName) || a.userId.localeCompare(b.userId));
}

function reportOptions(rows: ExpenseTransaction[]): ExpenseAnalysisReport['options'] {
  const users = new Map<string, string>();
  const branches = new Map<string, string>();
  for (const row of rows) {
    users.set(row.recordedById, row.recordedByName);
    if (row.recorderBranchId) branches.set(row.recorderBranchId, row.recorderBranchName);
  }
  const choices = (map: Map<string, string>): { id: string; name: string }[] => [...map].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return { users: choices(users), branches: choices(branches), categories: categoryIds.map(id => ({ id, name: categoryLabels[id] })) };
}

export async function getExpenseAnalysis(prisma: PrismaClient, user: WorkflowUser, input: unknown, now = new Date()): Promise<ExpenseAnalysisReport> {
  const scope = accessScope(user);
  const parsed = filterSchema.parse(input ?? {});
  const today = indiaDayKey(now);
  const from = parsed.from ?? (parsed.dateRange ? indiaDayKey(parsed.dateRange.from) : `${today.slice(0, 7)}-01`);
  const to = parsed.to ?? (parsed.dateRange ? indiaDayKey(parsed.dateRange.to) : today);
  if (from > to) throw new z.ZodError([{ code: 'custom', path: ['from'], message: 'Start date must be on or before end date' }]);
  const start = new Date(`${from}T00:00:00+05:30`);
  const end = new Date(new Date(`${to}T00:00:00+05:30`).getTime() + dayMs - 1);
  const [expenses, branches] = await Promise.all([
    prisma.expense.findMany({
      where: { AND: [scope, { expenseDate: { gte: start, lte: end } }] },
      select: { id: true, title: true, description: true, notes: true, amount: true, category: true, expenseDate: true,
        createdById: true, createdBy: { select: { id: true, name: true, branch: true } } },
    }),
    prisma.branch.findMany({ select: { id: true, name: true } }),
  ]);
  const branchNames = new Map(branches.map(branch => [branch.id, branch.name]));
  const accessible: ExpenseTransaction[] = expenses.map(expense => ({
    id: expense.id, title: expense.title, description: expense.description || '', notes: expense.notes || '',
    amount: moneyString(decimal(expense.amount)), category: expense.category, categoryName: categoryLabels[expense.category],
    expenseDate: expense.expenseDate.toISOString(), recordedById: expense.createdById, recordedByName: expense.createdBy.name || 'Unknown',
    recorderBranchId: expense.createdBy.branch || null, recorderBranchName: branchNames.get(expense.createdBy.branch || '') || 'Unassigned',
  }));
  const search = parsed.search?.toLowerCase();
  const transactions = accessible.filter(row => {
    if (parsed.category && row.category !== parsed.category) return false;
    if (parsed.userId && row.recordedById !== parsed.userId) return false;
    if (parsed.branchId && row.recorderBranchId !== parsed.branchId) return false;
    return !search || [row.title, row.description, row.notes].some(value => value.toLowerCase().includes(search));
  });
  transactions.sort((a, b) => {
    let comparison = a.expenseDate.localeCompare(b.expenseDate);
    if (parsed.sortBy === 'amount') comparison = decimal(a.amount).comparedTo(b.amount);
    if (parsed.sortBy === 'category') comparison = a.categoryName.localeCompare(b.categoryName);
    return (parsed.sortOrder === 'asc' ? comparison : -comparison) || b.expenseDate.localeCompare(a.expenseDate) || a.id.localeCompare(b.id);
  });
  const months = monthKeys(from, to);
  const total = sum(transactions);
  const categories = categoryTotals(transactions, total, months);
  const recordedBy = recorderTotals(transactions, total);
  const { dateRange: _legacy, ...filters } = parsed;
  return {
    filters: { ...filters, from, to }, transactions, categories, recordedBy, monthlyTrend: monthlyTotals(transactions, months),
    options: reportOptions(accessible),
    summary: { totalExpenses: moneyString(total), transactionCount: transactions.length, averageExpense: transactions.length ? total.div(transactions.length).toFixed(2) : '0.00',
      topCategory: total.greaterThan(0) ? categories[0].categoryName : 'None', categoryCount: categories.length, recorderCount: recordedBy.length },
    csv: {
      filename: `expense-analysis-${from}-${to}.csv`,
      headers: ['Expense ID', 'Expense Date (India)', 'Title', 'Description', 'Notes', 'Category', 'Amount (INR)', 'Recorded By', "Recorder's Current Branch"],
      rows: transactions.map(row => [row.id, indiaDayKey(new Date(row.expenseDate)), row.title, row.description, row.notes, row.categoryName, row.amount, row.recordedByName, row.recorderBranchName]),
    },
  };
}
