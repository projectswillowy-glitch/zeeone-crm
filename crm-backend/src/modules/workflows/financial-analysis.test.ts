import assert from 'node:assert/strict';
import test from 'node:test';
import type { PrismaClient } from '@prisma/client';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import jwt from '@fastify/jwt';
import { decimal } from '../../shared/utils/money.js';
import { getFinancialAnalysis, financialFilters } from './financial-analysis.service.js';
import { createReportActionsService } from './report-actions.service.js';
import { workflowRoutes } from './workflow.routes.js';
import { errorHandler } from '../../middleware/error.middleware.js';
import type { WorkflowUser } from './workflow-user.js';

const now = new Date('2026-03-03T12:00:00+05:30');
const input = { from: '2026-01-01', to: '2026-03-02' };
const actor = (role = 'admin', extra: object = {}) => ({ id: 'a', role, branch: 'north', permissions: ['reports', 'invoices', 'projects'], ...extra } as WorkflowUser);
type Row = Record<string, unknown>;

// This adapter evaluates the actual Prisma where tree, so missing date and scope conditions fail tests.
function matches(row: Row, where: Row): boolean {
  for (const [key, condition] of Object.entries(where)) {
    if (condition === undefined) continue;
    if (key === 'AND' || key === 'OR') {
      const results = (condition as Row[]).map(child => matches(row, child));
      if (key === 'AND' ? results.some(result => !result) : !results.some(Boolean)) return false;
      continue;
    }
    const value = row[key];
    if (condition && typeof condition === 'object' && !(condition instanceof Date)) {
      const test = condition as Row;
      if ('contains' in test) { if (!String(value ?? '').toLowerCase().includes(String(test.contains).toLowerCase())) return false; }
      else if ('not' in test) { if (value === test.not) return false; }
      else if ('in' in test) { if (!(test.in as unknown[]).includes(value)) return false; }
      else if ('gte' in test || 'lt' in test || 'gt' in test) {
        if (value == null) return false;
        const number = value instanceof Date ? value.getTime() : Number(String(value));
        if ('gte' in test && number < Number(test.gte)) return false;
        if ('gt' in test && number <= Number(test.gt)) return false;
        if ('lt' in test && number >= Number(test.lt)) return false;
      } else if (!value || !matches(value as Row, test)) return false;
    } else if (value !== condition) return false;
  }
  return true;
}

function invoice(id: string, total: string, paid: string, balance: string, status = 'PARTIALLY_PAID', branch = 'north') {
  return { id, invoiceNumber: `INV-${id}`, billedTo: `Customer ${id}`, notes: '', totalAmount: decimal(total), amountPaid: decimal(paid), balanceDue: decimal(balance), status,
    invoiceDate: new Date('2026-01-01T00:00:00+05:30'), createdAt: new Date('2026-12-01'), updatedAt: new Date('2026-12-01'), dueDate: new Date('2026-01-01T00:00:00+05:30'),
    createdByUserId: 'a', createdBy: { id: 'a', name: 'Staff A', branch }, items: [{ itemDescription: 'Solar' }, { itemDescription: 'Installation' }],
    payments: [] as { id: string; paymentDate: Date; amount: ReturnType<typeof decimal> }[],
  };
}

function fixture() {
  const partial = invoice('partial', '100.30', '40.10', '60.20');
  const paid = invoice('paid', '0.30', '0.30', '0', 'PAID');
  paid.payments = [{ id: 'p1', amount: decimal('0.10'), paymentDate: new Date('2026-01-01T00:00:00+05:30') }, { id: 'p2', amount: decimal('0.20'), paymentDate: new Date('2026-03-02T23:59:59.999+05:30') }];
  const draft = invoice('draft', '999', '0', '999', 'DRAFT');
  const cancelled = invoice('cancelled', '888', '0', '888', 'CANCELLED');
  const older = invoice('older', '50', '0', '50', 'SENT'); older.invoiceDate = new Date('2025-01-01');
  const south = invoice('south', '7', '0', '7', 'SENT', 'south');
  const invoices = [partial, paid, draft, cancelled, older, south];
  const payments = [
    { id: 'p1', amount: decimal('0.10'), paymentDate: new Date('2026-01-01T00:00:00+05:30'), invoice: older, paymentNumber: 'PAY-1', paymentMode: 'CASH', referenceNumber: '' },
    { id: 'p2', amount: decimal('0.20'), paymentDate: new Date('2026-03-02T23:59:59.999+05:30'), invoice: partial, paymentNumber: 'PAY-2', paymentMode: 'UPI', referenceNumber: '' },
    { id: 'before', amount: decimal('999'), paymentDate: new Date('2025-12-31T23:59:59.999+05:30'), invoice: partial, paymentNumber: 'BEFORE', paymentMode: 'CASH', referenceNumber: '' },
    { id: 'after', amount: decimal('999'), paymentDate: new Date('2026-03-03T00:00:00+05:30'), invoice: partial, paymentNumber: 'AFTER', paymentMode: 'CASH', referenceNumber: '' },
  ];
  const admission = (id: string, balance: string, due: string | null) => ({ id, admissionNumber: `SUR-${id}`, candidateName: `Customer ${id}`, mobileNumber: '9876543210', status: 'PENDING', balance: decimal(balance), agentCommission: decimal('10'),
    nextDueDate: due ? new Date(due) : null, createdAt: now, assignedToUserId: 'a', assignedTo: { id: 'a', name: 'Staff A' }, createdByUserId: 'a', createdBy: { id: 'a', name: 'Staff A', branch: 'north' }, enquiryId: 'e', enquiry: { branchId: 'north' }, course: { name: '5 kW', courseFee: decimal('99999') },
    receipts: [{ amountCollected: decimal('0.10'), paymentDate: new Date('2026-03-01') }, { amountCollected: decimal('0.20'), paymentDate: new Date('2026-01-01') }],
  });
  const surveys = [admission('overdue', '60.20', '2026-01-01T00:00:00+05:30'), admission('future', '20.10', '2026-04-01'), admission('undated', '0.10', null), admission('settled', '0', null), admission('credit', '-1', null)];
  const cancelledSurvey = admission('cancelled', '1000', null); cancelledSurvey.status = 'CANCELLED'; surveys.push(cancelledSurvey);
  const calls: { model: string; where: Row }[] = [];
  const query = (model: string, rows: Row[]) => async ({ where = {} }: { where?: Row }) => { calls.push({ model, where }); return rows.filter(row => matches(row, where)); };
  const db = { invoice: { findMany: query('invoice', invoices) }, payment: { findMany: query('payment', payments) }, admission: { findMany: query('admission', surveys) }, branch: { findMany: query('branch', [{ id: 'north', name: 'North' }, { id: 'south', name: 'South' }]) } } as unknown as PrismaClient;
  return { db, invoices, payments, surveys, calls };
}

test('invoice totals include partial payments and exact stored balances, while aging excludes drafts/cancellations/settled invoices', async () => {
  const { db } = fixture();
  const report = await getFinancialAnalysis(db, actor(), 'invoice', input, now);
  assert.deepEqual(report.metrics.slice(0, 4).map(metric => metric.value), ['5', '107.60', '40.40', '67.20']);
  assert.equal(report.metrics[4].value, '60.0');
  const aging = report.tables.find(table => table.title === 'Outstanding Aging')!;
  assert.equal(aging.rows.reduce((sum, row) => sum.plus(row.amount), decimal(0)).toString(), '67.2');
  assert.equal(report.tables[0].rows.find(row => row.id === 'paid')?.paymentState, 'settled');
  assert.deepEqual(report.tables.at(-1)!.rows.map(row => row.amount), ['0.10', '0.00', '0.20']);
});

test('invoice filters use invoice date and support both recorded partial status and derived overdue status', async () => {
  const { db, invoices } = fixture();
  invoices[0].invoiceDate = new Date('2026-03-02T23:59:59.999+05:30');
  const partial = await getFinancialAnalysis(db, actor(), 'invoice', { ...input, status: 'PARTIALLY_PAID' }, now);
  assert.deepEqual(partial.tables[0].rows.map(row => row.id), ['partial']);
  const overdue = await getFinancialAnalysis(db, actor(), 'invoice', { ...input, status: 'OVERDUE' }, now);
  assert.deepEqual(overdue.tables[0].rows.map(row => row.id).sort(), ['partial', 'south']);
  const sent = await getFinancialAnalysis(db, actor(), 'invoice', { ...input, status: 'SENT' }, now);
  assert.deepEqual(sent.tables[0].rows.map(row => row.id), ['south']);
  const searched = await getFinancialAnalysis(db, actor(), 'invoice', { ...input, search: 'INV-paid' }, now);
  assert.equal(searched.tables[0].rows.length, 1);
});

test('income follows payment dates including payments on older and partial invoices, and zero-fills months', async () => {
  const { db } = fixture();
  const report = await getFinancialAnalysis(db, actor(), 'income', input, now);
  assert.equal(report.metrics[0].value, '0.30');
  assert.equal(report.metrics[1].value, '2');
  assert.deepEqual(report.tables[0].rows.map(row => row.id), ['p2', 'p1']);
  assert.deepEqual(report.tables[1].rows.map(row => row.amount), ['0.10', '0.00', '0.20']);
  assert.deepEqual(report.tables[3].rows, [{ name: 'Multiple services', count: '2', amount: '0.30' }]);
  const upi = await getFinancialAnalysis(db, actor(), 'income', { ...input, paymentMode: 'UPI' }, now);
  assert.equal(upi.metrics[0].value, '0.20'); assert.equal(upi.tables[0].rows.length, 1);
  const noCategory = await getFinancialAnalysis(db, actor(), 'income', { ...input, category: 'Solar' }, now);
  assert.equal(noCategory.metrics[0].value, '0.00');
});

test('recorded income survives later invoice cancellation, and missing payment history never invents collection dates', async () => {
  const { db, invoices, payments } = fixture();
  payments[0].invoice.status = 'CANCELLED';
  assert.equal((await getFinancialAnalysis(db, actor(), 'income', input, now)).metrics[0].value, '0.30');
  invoices.find(record => record.id === 'paid')!.payments = [];
  const report = await getFinancialAnalysis(db, actor(), 'invoice', input, now);
  assert.equal(report.metrics[4].value, 'Unavailable');
});

test('pending report uses stored survey balance, real phone and payment date, and keeps missing due dates unspecified', async () => {
  const { db } = fixture();
  const report = await getFinancialAnalysis(db, actor(), 'pending-payment', {}, now);
  assert.equal(report.metrics[0].value, '80.40'); assert.equal(report.metrics[1].value, '3');
  const overdue = report.tables[0].rows.find(row => row.id === 'overdue')!;
  assert.equal(overdue.amount, '60.20'); assert.equal(overdue.phone, '9876543210'); assert.equal(overdue.discount, '10.00'); assert.equal(overdue.paid, '0.30');
  assert.equal(overdue.lastPaymentDate, '2026-03-01');
  assert.equal(report.tables[0].rows.find(row => row.id === 'undated')!.date, '');
  const filtered = await getFinancialAnalysis(db, actor(), 'pending-payment', { priority: 'high', sortBy: 'amount' }, now);
  assert.equal(filtered.metrics[0].value, '60.20'); assert.equal(filtered.tables[0].rows.length, 1);
  const due = await getFinancialAnalysis(db, actor(), 'pending-payment', input, now);
  assert.deepEqual(due.tables[0].rows.map(row => row.id), ['overdue']);
  const undated = await getFinancialAnalysis(db, actor(), 'pending-payment', { paymentState: 'no_due_date' }, now);
  assert.deepEqual(undated.tables[0].rows.map(row => row.id), ['undated']);
});

test('branch and ownership limits survive user-supplied filters and missing branches fail closed', async () => {
  const { db, invoices, surveys } = fixture();
  const manager = actor('manager');
  const scoped = await getFinancialAnalysis(db, manager, 'invoice', { ...input, branchId: 'south' }, now);
  assert.equal(scoped.tables[0].rows.length, 0); assert.deepEqual(scoped.options.branches.map(branch => branch.id), ['north']);
  await assert.rejects(getFinancialAnalysis(db, actor('manager', { branch: null }), 'invoice', input, now), /branch/);
  invoices[0].createdByUserId = 'other';
  const own = await getFinancialAnalysis(db, actor('custom'), 'invoice', { ...input, userId: 'other' }, now);
  assert.equal(own.tables[0].rows.length, 0);
  surveys[0].assignedToUserId = 'other';
  const survey = await getFinancialAnalysis(db, actor('custom'), 'pending-payment', { userId: 'other' }, now);
  assert.equal(survey.tables[0].rows.length, 0);
  for (const kind of ['invoice', 'income', 'pending-payment'] as const) await assert.rejects(getFinancialAnalysis(db, actor('custom', { permissions: ['reports'] }), kind, input, now), /access required/);
});

test('invalid filters fail before queries and all CSV sections use the same filtered snapshot', async () => {
  const { db } = fixture();
  assert.throws(() => financialFilters({ from: '2026-02-30' }, 'invoice', now));
  assert.throws(() => financialFilters({ from: '2026-03-02', to: '2026-01-01' }, 'invoice', now));
  assert.throws(() => financialFilters({ status: 'WRONG' }, 'invoice', now));
  assert.equal(financialFilters({ search: 'all' }, 'income', now).search, 'all');
  const service = createReportActionsService(db, actor());
  for (const [kind, run] of [['invoice', service.getInvoiceReport], ['income', service.getIncomeReport], ['pending-payment', service.getPendingPaymentReport]] as const) {
    const filters = { ...input, sortBy: 'amount', sortOrder: 'asc' };
    const report = await run(filters);
    const exported = await service.exportFinancialReportCSV({ reportType: kind, filters });
    assert.deepEqual(exported.rows.filter(row => row[0] !== 'Generated At'), report.csv.rows.filter(row => row[0] !== 'Generated At'));
    assert.ok(exported.rows.some(row => row[0] === report.tables[0].title));
  }
});

test('report and export routes enforce permissions consistently for all three reports', async t => {
  const { db } = fixture();
  let user = actor('accounts');
  const app = Fastify(); t.after(() => app.close());
  app.decorate('prisma', { ...db, user: { findUnique: async () => user } } as unknown as PrismaClient);
  await app.register(cookie); await app.register(jwt, { secret: 'financial-report-test-secret' });
  app.setErrorHandler(errorHandler); await app.register(workflowRoutes, { prefix: '/workflows' });
  const headers = { authorization: `Bearer ${app.jwt.sign({ id: user.id, email: 'test@example.com', name: 'Test', role: user.role, branch: user.branch })}` };
  for (const operation of ['getInvoiceReport', 'getIncomeReport', 'getPendingPaymentReport']) {
    const response = await app.inject({ method: 'POST', url: `/workflows/report-actions/${operation}`, headers, payload: { input } });
    assert.equal(response.statusCode, 200, response.body);
  }
  assert.equal((await app.inject({ method: 'POST', url: '/workflows/report-actions/getInvoiceReport', payload: { input } })).statusCode, 401);
  assert.equal((await app.inject({ method: 'POST', url: '/workflows/report-actions/getInvoiceReport', headers, payload: { input: { from: '2026-03-03', to: '2026-01-01' } } })).statusCode, 400);
  user = actor('custom', { permissions: ['reports'] });
  for (const reportType of ['invoice', 'income', 'pending-payment']) {
    const response = await app.inject({ method: 'POST', url: '/workflows/report-actions/exportFinancialReportCSV', headers, payload: { input: { reportType, filters: input } } });
    assert.equal(response.statusCode, 403, response.body);
  }
});
