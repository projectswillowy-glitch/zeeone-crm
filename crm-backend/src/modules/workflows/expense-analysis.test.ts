import assert from 'node:assert/strict';
import test from 'node:test';
import type { PrismaClient } from '@prisma/client';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import jwt from '@fastify/jwt';
import { getExpenseAnalysis } from './expense-analysis.service.js';
import { createReportActionsService } from './report-actions.service.js';
import { workflowRoutes } from './workflow.routes.js';
import { errorHandler } from '../../middleware/error.middleware.js';
import type { WorkflowUser } from './workflow-user.js';

const input = { from: '2026-01-15', to: '2026-03-02' };
const now = new Date('2026-03-03T09:00:00+05:30');
const user = (role = 'admin', extra: object = {}) => ({ id: 'staff-a', role, branch: 'north', permissions: ['reports', 'expenses'], ...extra } as WorkflowUser);
type Scope = { AND?: Scope[]; createdById?: string; createdBy?: { branch: string }; expenseDate?: { gte: Date; lte: Date } };

function expense(id: string, amount: string, expenseDate: string, category = 'TRAVEL', createdById = 'staff-a', branch: string | null = 'north') {
  return { id, amount, category, expenseDate: new Date(expenseDate), createdAt: new Date('2026-12-01'), title: `Expense ${id}`, description: '', notes: '', createdById,
    createdBy: { id: createdById, name: `Recorder ${createdById}`, branch } };
}
type Expense = ReturnType<typeof expense>;

function fixture() {
  const first = expense('first', '0.10', '2026-01-15T00:00:00+05:30');
  first.title = 'Travel, "Fuel"'; first.description = 'Fuel for site visit'; first.notes = 'Trip Alpha';
  const last = expense('last', '0.20', '2026-03-02T23:59:59.999+05:30');
  const office = expense('office', '10.0001', '2026-01-20T08:00:00+05:30', 'OFFICE_SUPPLIES', 'staff-b');
  const south = expense('software', '20.00', '2026-03-01T09:00:00+05:30', 'SOFTWARE', 'staff-c', 'south');
  const late = expense('late', '1.00', '2026-01-25T09:00:00+05:30'); late.notes = 'Late posted receipt';
  const records = [first, last, office, south, late,
    expense('before', '999.00', '2026-01-14T23:59:59.999+05:30'), expense('after', '999.00', '2026-03-03T00:00:00+05:30')];
  function matches(row: Expense, where: Scope): boolean {
    if (where.AND && !where.AND.every(item => matches(row, item))) return false;
    if (where.createdById && row.createdById !== where.createdById) return false;
    if (where.createdBy && row.createdBy.branch !== where.createdBy.branch) return false;
    return !where.expenseDate || row.expenseDate >= where.expenseDate.gte && row.expenseDate <= where.expenseDate.lte;
  }
  let query: Scope | undefined;
  const prisma = {
    expense: { findMany: async ({ where }: { where: Scope }) => { query = where; return records.filter(row => matches(row, where)); } },
    branch: { findMany: async () => [{ id: 'north', name: 'North' }, { id: 'south', name: 'South' }] },
  } as unknown as PrismaClient;
  return { prisma, records, query: () => query };
}

test('date filtering uses expense dates, includes both complete boundary days, and preserves exact money totals', async () => {
  const { prisma, query } = fixture();
  const report = await getExpenseAnalysis(prisma, user(), input, now);
  assert.equal(report.summary.totalExpenses, '31.3001');
  assert.equal(report.summary.transactionCount, 5);
  assert.equal(report.summary.averageExpense, '6.26');
  assert.equal(report.summary.topCategory, 'Software');
  assert.ok(report.transactions.some(row => row.id === 'late')); // Posted later, but expense date is in the period.
  assert.deepEqual(query()!.AND![1].expenseDate, { gte: new Date('2026-01-15T00:00:00+05:30'), lte: new Date('2026-03-02T23:59:59.999+05:30') });
  assert.equal(report.transactions.some(row => ['before', 'after'].includes(row.id)), false);
});

test('overall and category monthly trends include zero months and reconcile with the same filtered transactions', async () => {
  const { prisma } = fixture();
  const report = await getExpenseAnalysis(prisma, user(), input, now);
  assert.deepEqual(report.monthlyTrend, [
    { month: '2026-01', amount: '11.1001', transactionCount: 3 },
    { month: '2026-02', amount: '0.00', transactionCount: 0 },
    { month: '2026-03', amount: '20.20', transactionCount: 2 },
  ]);
  assert.deepEqual(report.categories.find(category => category.category === 'TRAVEL')!.monthlyTrend.map(month => month.amount), ['1.10', '0.00', '0.20']);
  const yearBoundary = await getExpenseAnalysis(prisma, user(), { from: '2025-12-01', to: '2026-01-31' }, now);
  assert.deepEqual(yearBoundary.monthlyTrend.map(month => month.month), ['2025-12', '2026-01']);
  assert.equal(yearBoundary.monthlyTrend[0].amount, '0.00');
});

test('category, recorder, branch and search filters update every summary and clearing search restores rows', async () => {
  const { prisma } = fixture();
  const filters = { ...input, category: 'TRAVEL', userId: 'staff-a', branchId: 'north' };
  const report = await getExpenseAnalysis(prisma, user(), filters, now);
  assert.equal(report.summary.totalExpenses, '1.30'); assert.equal(report.summary.transactionCount, 3);
  assert.equal(report.summary.recorderCount, 1); assert.equal(report.summary.categoryCount, 1);
  assert.equal(report.categories[0].percentage, 100); assert.equal(report.recordedBy[0].percentage, 100);
  assert.deepEqual(report.monthlyTrend.map(month => month.amount), ['1.10', '0.00', '0.20']);
  assert.equal((await getExpenseAnalysis(prisma, user(), { ...filters, search: ' FUEL ' }, now)).summary.totalExpenses, '0.10');
  assert.equal((await getExpenseAnalysis(prisma, user(), { ...filters, search: 'posted' }, now)).transactions[0].id, 'late');
  assert.equal((await getExpenseAnalysis(prisma, user(), { ...filters, search: '' }, now)).transactions.length, 3);
  assert.equal(report.options.users.length, 3); // Other filter choices do not disappear while searching.
});

test('transaction sorting is meaningful for dates/categories and exact for large decimal amounts', async () => {
  const { prisma, records } = fixture();
  const dated = await getExpenseAnalysis(prisma, user(), { ...input, sortBy: 'date', sortOrder: 'asc' }, now);
  assert.deepEqual(dated.transactions.map(row => row.id), ['first', 'office', 'late', 'software', 'last']);
  const category = await getExpenseAnalysis(prisma, user(), { ...input, sortBy: 'category', sortOrder: 'asc' }, now);
  assert.equal(category.transactions[0].category, 'OFFICE_SUPPLIES');
  const largeA = expense('large-a', '123456789012345.0001', '2026-02-01'); largeA.title = 'Large value A';
  const largeB = expense('large-b', '123456789012345.0002', '2026-02-01'); largeB.title = 'Large value B';
  records.push(largeA, largeB);
  const sorted = await getExpenseAnalysis(prisma, user(), { ...input, search: 'Large value', sortBy: 'amount', sortOrder: 'desc' }, now);
  assert.deepEqual(sorted.transactions.map(row => row.id), ['large-b', 'large-a']);
  assert.equal(sorted.summary.totalExpenses, '246913578024690.0003');
  assert.equal(sorted.csv.rows[0][6], '123456789012345.0002');
});

test('searching for the literal word all does not clear the search filter', async () => {
  const { prisma, records } = fixture();
  const entry = expense('wall', '2.00', '2026-02-01', 'OTHER'); entry.title = 'Wall supplies'; records.push(entry);
  const report = await getExpenseAnalysis(prisma, user(), { ...input, search: 'all' }, now);
  assert.deepEqual(report.transactions.map(row => row.id), ['wall']);
  assert.equal(report.summary.totalExpenses, '2.00');
});

test('branch managers fail closed without a branch and staff cannot override their own-record scope', async () => {
  const { prisma, query } = fixture();
  for (const role of ['manager', 'branch manager', 'executive']) {
    const managed = await getExpenseAnalysis(prisma, user(role), input, now);
    assert.equal(managed.summary.totalExpenses, '11.3001');
    assert.deepEqual(managed.options.branches.map(branch => branch.id), ['north']);
    assert.equal((await getExpenseAnalysis(prisma, user(role), { ...input, branchId: 'south' }, now)).transactions.length, 0);
    await assert.rejects(getExpenseAnalysis(prisma, user(role, { branch: null }), input, now), /branch is required/);
  }
  assert.equal((await getExpenseAnalysis(prisma, user('telecaller'), input, now)).summary.totalExpenses, '1.30');
  assert.deepEqual((await getExpenseAnalysis(prisma, user('telecaller'), { ...input, userId: 'staff-b' }, now)).transactions, []);
  assert.equal(query()!.AND![0].createdById, 'staff-a');
  assert.equal((await getExpenseAnalysis(prisma, user('accounts'), input, now)).summary.transactionCount, 5);
  await assert.rejects(getExpenseAnalysis(prisma, user('custom', { permissions: ['reports'] }), input, now), /Reporting and expense access/);
  await assert.rejects(getExpenseAnalysis(prisma, user('custom', { permissions: ['expenses'] }), input, now), /Reporting and expense access/);
});

test('empty reports have zero totals and real zero-filled trends; invalid dates/categories/sorts are rejected', async () => {
  const { prisma } = fixture();
  const empty = await getExpenseAnalysis(prisma, user(), { ...input, search: 'No matching expense' }, now);
  assert.equal(empty.summary.totalExpenses, '0.00'); assert.equal(empty.summary.averageExpense, '0.00');
  assert.equal(empty.summary.topCategory, 'None'); assert.equal(empty.csv.rows.length, 0);
  assert.ok(empty.monthlyTrend.every(month => month.amount === '0.00' && month.transactionCount === 0));
  await assert.rejects(getExpenseAnalysis(prisma, user(), { ...input, from: '2026-02-30' }, now));
  await assert.rejects(getExpenseAnalysis(prisma, user(), { ...input, from: '2026-04-01' }, now), /Start date/);
  await assert.rejects(getExpenseAnalysis(prisma, user(), { ...input, category: 'INVALID' }, now));
  await assert.rejects(getExpenseAnalysis(prisma, user(), { ...input, sortBy: 'INVALID' }, now));
});

test('legacy CSV export uses the same filtered/sorted transactions and does not query course data', async () => {
  const { prisma } = fixture();
  const filters = { ...input, category: 'TRAVEL', userId: 'staff-a', search: 'fuel', sortBy: 'date', sortOrder: 'asc' };
  const service = createReportActionsService(prisma, user());
  const report = await service.getExpenseReport(filters);
  const csv = await service.exportFinancialReportCSV({ reportType: 'expense', filters });
  assert.deepEqual(csv, report.csv);
  assert.deepEqual(csv.rows.map(row => row[0]), ['first']);
  assert.equal(csv.rows[0][6], report.summary.totalExpenses);
});

test('authenticated report and legacy export endpoints enforce the same scope and reject missing permissions', async t => {
  const { prisma } = fixture();
  let actor = user('telecaller');
  Object.assign(prisma, { user: { findUnique: async () => ({ ...actor, userRole: null, isActive: true, name: 'Staff A', email: 'staff@example.com' }) } });
  const app = Fastify(); t.after(() => app.close()); app.decorate('prisma', prisma);
  await app.register(cookie); await app.register(jwt, { secret: 'expense-analysis-test-secret' }); app.setErrorHandler(errorHandler);
  await app.register(workflowRoutes, { prefix: '/api/v1/workflows' }); await app.ready();
  const headers = { authorization: `Bearer ${app.jwt.sign({ id: 'staff-a', name: 'Staff A', email: 'staff@example.com', role: 'telecaller', branch: 'north' })}` };
  const fetch = (action: string, payload: object) => app.inject({ method: 'POST', url: `/api/v1/workflows/report-actions/${action}`, headers, payload: { input: payload } });
  const report = await fetch('getExpenseReport', input);
  assert.equal(report.statusCode, 200, report.body);
  assert.ok(report.json().transactions.every((row: { recordedById: string }) => row.recordedById === 'staff-a'));
  const csv = await fetch('exportFinancialReportCSV', { reportType: 'expense', filters: { ...input, userId: 'staff-b' } });
  assert.equal(csv.statusCode, 200, csv.body); assert.deepEqual(csv.json().rows, []);
  actor = user('custom', { permissions: ['reports'] });
  assert.equal((await fetch('getExpenseReport', input)).statusCode, 403);
  assert.equal((await fetch('exportFinancialReportCSV', { reportType: 'expense', filters: input })).statusCode, 403);
});
