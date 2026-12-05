import { Prisma, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { ForbiddenError } from '../../errors/app-error.js';
import { decimal } from '../../shared/utils/money.js';
import { hasFeatureAccess } from './support/lib/permissions.js';
import type { WorkflowUser } from './workflow-user.js';
import type { FinancialAnalysisReport, FinancialFilters, FinancialReportKind, FinancialTable } from './support/types/financial-analysis.js';

const dayMs = 86400000;
export const financialDay = (date: Date): string => new Date(date.getTime() + 19800000).toISOString().slice(0, 10);
const money = (value: Prisma.Decimal.Value): string => { const amount = decimal(value); return amount.toFixed(Math.max(2, amount.decimalPlaces())); };
const positive = (value: Prisma.Decimal.Value): Prisma.Decimal => Prisma.Decimal.max(decimal(value), 0);
const optional = z.string().trim().optional().transform(value => value && value !== 'all' ? value : undefined);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}, 'Enter a valid date');
const schema = z.object({
  from: date.optional(), to: date.optional(), dateRange: z.object({ from: z.coerce.date(), to: z.coerce.date() }).optional(),
  search: z.string().trim().optional().transform(value => value || undefined), branchId: optional, userId: optional, status: z.enum(['all', 'DRAFT', 'SENT', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED']).optional(),
  priority: z.enum(['high', 'medium', 'low']).optional(), paymentState: z.enum(['overdue', 'upcoming', 'no_due_date']).optional(),
  paymentMode: optional, category: optional, sortBy: z.enum(['date', 'amount', 'name', 'daysOverdue']).default('date'), sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

export function financialFilters(input: unknown, kind: FinancialReportKind, now: Date): FinancialFilters {
  const parsed = schema.parse(input ?? {});
  const today = financialDay(now);
  const from = parsed.from ?? (parsed.dateRange ? financialDay(parsed.dateRange.from) : kind === 'pending-payment' ? undefined : `${today.slice(0, 7)}-01`);
  const to = parsed.to ?? (parsed.dateRange ? financialDay(parsed.dateRange.to) : kind === 'pending-payment' ? undefined : today);
  if (from && to && (from > to || Number(to.slice(0, 4)) - Number(from.slice(0, 4)) > 10)) throw new z.ZodError([{ code: 'custom', path: ['from'], message: 'Select an ordered date range of at most ten years' }]);
  const { dateRange: _legacy, ...filters } = parsed;
  return { ...filters, from, to };
}

function accessScope(user: WorkflowUser, survey: boolean): Prisma.InvoiceWhereInput & Prisma.AdmissionWhereInput {
  if (!hasFeatureAccess(user, 'reports') || !hasFeatureAccess(user, survey ? 'projects' : 'invoices')) throw new ForbiddenError('Reporting and source module access required');
  const role = (user.role || '').toLowerCase().trim();
  if (['admin', 'super admin', 'accounts'].includes(role)) return {};
  if (['executive', 'manager', 'branch manager'].includes(role)) {
    if (!user.branch) throw new ForbiddenError('A branch is required to view this report');
    if (survey) return { OR: [{ enquiry: { branchId: user.branch } }, { enquiryId: null, createdBy: { branch: user.branch } }] };
    return { createdBy: { branch: user.branch } };
  }
  return survey ? { assignedToUserId: user.id } : { createdByUserId: user.id };
}

function dateWhere(filters: FinancialFilters): Prisma.DateTimeFilter | undefined {
  if (!filters.from && !filters.to) return undefined;
  return { ...(filters.from && { gte: new Date(`${filters.from}T00:00:00+05:30`) }), ...(filters.to && { lt: new Date(new Date(`${filters.to}T00:00:00+05:30`).getTime() + dayMs) }) };
}

const invoiceInclude = {
  createdBy: { select: { id: true, name: true, branch: true } },
  payments: { orderBy: [{ paymentDate: 'asc' }, { id: 'asc' }] }, items: true,
} satisfies Prisma.InvoiceInclude;
type InvoiceRecord = Prisma.InvoiceGetPayload<{ include: typeof invoiceInclude }>;
const sum = (rows: Record<string, string>[], key: string): string => money(rows.reduce((total, row) => total.plus(row[key] || 0), decimal(0)));
const col = (key: string, label: string, isMoney = false): FinancialTable['columns'][number] => ({ key, label, money: isMoney });

function age(dueDate: Date | null, now: Date): number {
  return dueDate ? Math.max(0, Math.round((Date.parse(financialDay(now)) - Date.parse(financialDay(dueDate))) / dayMs)) : 0;
}
function state(dueDate: Date | null, now: Date): string { return !dueDate ? 'no_due_date' : age(dueDate, now) > 0 ? 'overdue' : 'upcoming'; }
function selectedDate(value: Date, filters: FinancialFilters): boolean {
  const day = financialDay(value);
  return (!filters.from || day >= filters.from) && (!filters.to || day <= filters.to);
}

function invoiceWhere(filters: FinancialFilters, scope: Prisma.InvoiceWhereInput): Prisma.InvoiceWhereInput {
  return { AND: [scope, {
    ...(filters.branchId && { createdBy: { branch: filters.branchId } }), ...(filters.userId && { createdByUserId: filters.userId }),
    ...(filters.search && { OR: [{ invoiceNumber: { contains: filters.search, mode: 'insensitive' } }, { billedTo: { contains: filters.search, mode: 'insensitive' } }, { notes: { contains: filters.search, mode: 'insensitive' } }] }),
  }] };
}

function sorted(rows: Record<string, string>[], filters: FinancialFilters): Record<string, string>[] {
  return [...rows].sort((a, b) => {
    let result = 0;
    if (filters.sortBy === 'amount') result = decimal(a.amount).comparedTo(b.amount);
    else if (filters.sortBy === 'daysOverdue') result = Number(a.daysOverdue || 0) - Number(b.daysOverdue || 0);
    else { const key = filters.sortBy === 'name' ? 'customer' : 'date'; result = a[key].localeCompare(b[key]); }
    return (filters.sortOrder === 'asc' ? result : -result) || a.id.localeCompare(b.id);
  });
}

function grouped(rows: Record<string, string>[], key: string, title: string): FinancialTable {
  const keys = [...new Set(rows.map(row => row[key]))].sort();
  return { title, columns: [col('name', title), col('count', 'Records'), col('amount', 'Amount (INR)', true)], rows: keys.map(name => {
    const matches = rows.filter(row => row[key] === name);
    return { name, count: String(matches.length), amount: sum(matches, 'amount') };
  }) };
}

function monthly(rows: Record<string, string>[], filters: FinancialFilters): FinancialTable {
  const table = grouped(rows.map(row => ({ ...row, month: row.date.slice(0, 7) })), 'month', 'Monthly Collections');
  table.columns = [col('name', 'Month (India)'), col('count', 'Payments'), col('amount', 'Collected (INR)', true)];
  const from = filters.from?.slice(0, 7) ?? table.rows[0]?.name;
  const to = filters.to?.slice(0, 7) ?? table.rows.at(-1)?.name;
  const entries = new Map(table.rows.map(row => [row.name, row]));
  table.rows = [];
  if (from && to) {
    const cursor = new Date(`${from}-01T00:00:00Z`);
    while (cursor.toISOString().slice(0, 7) <= to) {
      const name = cursor.toISOString().slice(0, 7);
      table.rows.push(entries.get(name) ?? { name, count: '0', amount: '0.00' });
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }
  }
  return table;
}

function aging(rows: Record<string, string>[]): FinancialTable {
  const bucket = (row: Record<string, string>): string => {
    if (row.paymentState === 'no_due_date') return 'No due date';
    const days = Number(row.daysOverdue);
    return days === 0 ? 'Not overdue' : days <= 30 ? '1–30 days overdue' : days <= 60 ? '31–60 days overdue' : days <= 90 ? '61–90 days overdue' : '91+ days overdue';
  };
  const table = grouped(rows.map(row => ({ ...row, bucket: bucket(row) })), 'bucket', 'Outstanding Aging');
  table.columns[0].label = 'Age Range';
  return table;
}

async function invoiceData(db: PrismaClient, user: WorkflowUser, filters: FinancialFilters, now: Date) {
  const records = await db.invoice.findMany({ where: { AND: [invoiceWhere(filters, accessScope(user, false)), { invoiceDate: dateWhere(filters) }] }, include: invoiceInclude, orderBy: [{ invoiceDate: 'desc' }, { id: 'asc' }] });
  const effectiveStatus = (invoice: InvoiceRecord): string => !['DRAFT', 'CANCELLED', 'PAID'].includes(invoice.status) && positive(invoice.balanceDue).greaterThan(0) && age(invoice.dueDate, now) > 0 ? 'OVERDUE' : invoice.status;
  const selected = records.filter(record => !filters.status || filters.status === 'all' || (filters.status === 'OVERDUE' ? effectiveStatus(record) === 'OVERDUE' : record.status === filters.status));
  const rows = selected.map(record => ({ id: record.id, number: record.invoiceNumber, customer: record.billedTo, date: financialDay(record.invoiceDate),
    dueDate: record.dueDate ? financialDay(record.dueDate) : '', status: record.status,
    paymentState: ['DRAFT', 'CANCELLED'].includes(record.status) ? 'not_applicable' : positive(record.balanceDue).isZero() ? 'settled' : state(record.dueDate, now),
    daysOverdue: positive(record.balanceDue).greaterThan(0) && !['DRAFT', 'CANCELLED'].includes(record.status) ? String(age(record.dueDate, now)) : '0',
    invoiced: money(record.totalAmount), paid: money(record.amountPaid), amount: money(positive(record.balanceDue)), recordedBy: record.createdBy.name,
  }));
  const active = rows.filter(row => !['DRAFT', 'CANCELLED'].includes(row.status));
  const collectionTimes = selected.filter(record => record.status === 'PAID').flatMap(record => {
    let collected = decimal(0);
    for (const payment of record.payments) {
      collected = collected.plus(payment.amount);
      if (collected.greaterThanOrEqualTo(record.totalAmount)) return [Math.max(0, Math.round((Date.parse(financialDay(payment.paymentDate)) - Date.parse(financialDay(record.invoiceDate))) / dayMs))];
    }
    return [];
  });
  const paymentRows = selected.filter(record => !['DRAFT', 'CANCELLED'].includes(record.status)).flatMap(record => record.payments.filter(payment => selectedDate(payment.paymentDate, filters)).map(payment => ({ id: payment.id, date: financialDay(payment.paymentDate), amount: money(payment.amount) })));
  const details: FinancialTable = { title: 'Invoice Details', columns: [col('number', 'Invoice'), col('customer', 'Customer'), col('date', 'Invoice Date'), col('dueDate', 'Due Date'), col('status', 'Recorded Status'), col('paymentState', 'Due State'), col('invoiced', 'Invoice Total (INR)', true), col('paid', 'Paid to Date (INR)', true), col('amount', 'Balance (INR)', true), col('recordedBy', 'Created By')], rows: sorted(rows, filters) };
  return { records, tables: [details, { ...grouped(rows.map(row => ({ ...row, amount: row.invoiced })), 'status', 'Invoice Status Breakdown') }, aging(active.filter(row => decimal(row.amount).greaterThan(0))), { ...monthly(paymentRows, filters), title: 'Payments in Period for Selected Invoices' }],
    metrics: [{ label: 'Invoices', value: String(rows.length) }, { label: 'Issued Invoice Value', value: sum(active, 'invoiced'), money: true }, { label: 'Paid to Date · Issued Invoices', value: sum(active, 'paid'), money: true }, { label: 'Outstanding · Issued Invoices', value: sum(active, 'amount'), money: true }, { label: `Average Collection Days (${collectionTimes.length} with payment history)`, value: collectionTimes.length ? (collectionTimes.reduce((a, b) => a + b, 0) / collectionTimes.length).toFixed(1) : 'Unavailable' }], paymentModes: [], categories: [] };
}

function invoiceCategory(invoice: Pick<InvoiceRecord, 'items'>): string {
  const descriptions = [...new Set(invoice.items.map(item => item.itemDescription.trim()).filter(Boolean))];
  if (!descriptions.length) return 'Uncategorized';
  return descriptions.length === 1 ? descriptions[0] : 'Multiple services';
}

async function incomeData(db: PrismaClient, user: WorkflowUser, filters: FinancialFilters) {
  const payments = await db.payment.findMany({ where: { paymentDate: dateWhere(filters), invoice: invoiceWhere(filters, accessScope(user, false)) }, include: { invoice: { include: { items: true } } }, orderBy: [{ paymentDate: 'desc' }, { id: 'asc' }] });
  const allRows = payments.map(payment => ({ id: payment.id, number: payment.paymentNumber, invoiceNumber: payment.invoice.invoiceNumber, customer: payment.invoice.billedTo,
    date: financialDay(payment.paymentDate), amount: money(payment.amount), paymentMode: payment.paymentMode || 'Unspecified', category: invoiceCategory(payment.invoice), status: payment.invoice.status, reference: payment.referenceNumber || '',
  }));
  const rows = allRows.filter(row => (!filters.paymentMode || row.paymentMode === filters.paymentMode) && (!filters.category || row.category === filters.category));
  const details: FinancialTable = { title: 'Payment Details', columns: [col('number', 'Payment'), col('invoiceNumber', 'Invoice'), col('customer', 'Customer'), col('date', 'Payment Date'), col('amount', 'Received (INR)', true), col('paymentMode', 'Payment Method'), col('category', 'Service Category'), col('status', 'Invoice Status'), col('reference', 'Reference')], rows: sorted(rows, filters) };
  return { records: payments.map(payment => payment.invoice), tables: [details, monthly(rows, filters), grouped(rows, 'paymentMode', 'Payment Methods'), grouped(rows, 'category', 'Service Categories')],
    metrics: [{ label: 'Payments Received (INR)', value: sum(rows, 'amount'), money: true }, { label: 'Payments', value: String(rows.length) }, { label: 'Invoices Paid Against', value: String(new Set(rows.map(row => row.invoiceNumber)).size) }, { label: 'Average Payment', value: rows.length ? decimal(sum(rows, 'amount')).div(rows.length).toFixed(2) : '0.00', money: true }],
    paymentModes: [...new Set(allRows.map(row => row.paymentMode))].sort(), categories: [...new Set(allRows.map(row => row.category))].sort() };
}

async function pendingData(db: PrismaClient, user: WorkflowUser, filters: FinancialFilters, now: Date) {
  const records = await db.admission.findMany({ where: { AND: [accessScope(user, true), {
    balance: { gt: 0 }, status: { not: 'CANCELLED' }, nextDueDate: dateWhere(filters),
    ...(filters.branchId && { OR: [{ enquiry: { branchId: filters.branchId } }, { enquiryId: null, createdBy: { branch: filters.branchId } }] }),
    ...(filters.userId && { assignedToUserId: filters.userId }),
    ...(filters.search && { OR: [{ candidateName: { contains: filters.search, mode: 'insensitive' } }, { admissionNumber: { contains: filters.search, mode: 'insensitive' } }, { mobileNumber: { contains: filters.search, mode: 'insensitive' } }] }),
  }] }, include: { course: true, enquiry: { select: { branchId: true } }, createdBy: { select: { id: true, name: true, branch: true } }, assignedTo: { select: { id: true, name: true } }, receipts: { orderBy: [{ paymentDate: 'desc' }, { id: 'asc' }] } }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }] });
  const allRows = records.map(record => {
    const days = age(record.nextDueDate, now);
    return { id: record.id, number: record.admissionNumber, customer: record.candidateName, phone: record.mobileNumber, capacity: record.course.name, status: record.status,
      date: record.nextDueDate ? financialDay(record.nextDueDate) : '', daysOverdue: String(days), paymentState: state(record.nextDueDate, now), priority: days > 30 ? 'high' : days > 7 ? 'medium' : 'low',
      amount: money(record.balance), paid: money(record.receipts.reduce((total, receipt) => total.plus(receipt.amountCollected), decimal(0))), discount: money(record.agentCommission ?? 0),
      lastPaymentDate: record.receipts[0] ? financialDay(record.receipts[0].paymentDate) : '', assignedTo: record.assignedTo?.name || 'Unassigned',
    };
  });
  const rows = allRows.filter(row => (!filters.priority || row.priority === filters.priority) && (!filters.paymentState || row.paymentState === filters.paymentState));
  const details: FinancialTable = { title: 'Outstanding Site Survey Payments', columns: [col('number', 'Site Survey'), col('customer', 'Customer'), col('phone', 'Phone'), col('capacity', 'Capacity'), col('status', 'Survey Status'), col('amount', 'Outstanding (INR)', true), col('paid', 'Paid to Date (INR)', true), col('discount', 'Discount · Already Applied (INR)', true), col('date', 'Due Date'), col('paymentState', 'Due State'), col('daysOverdue', 'Days Overdue'), col('priority', 'Priority'), col('lastPaymentDate', 'Last Payment Date'), col('assignedTo', 'Assigned To')], rows: sorted(rows, filters) };
  return { records, tables: [details, aging(rows), grouped(rows, 'priority', 'Collection Priorities')],
    metrics: [{ label: 'Outstanding', value: sum(rows, 'amount'), money: true }, { label: 'Site Surveys', value: String(rows.length) }, { label: 'Overdue Balance', value: sum(rows.filter(row => row.paymentState === 'overdue'), 'amount'), money: true }, { label: 'Without Due Date', value: String(rows.filter(row => row.paymentState === 'no_due_date').length) }], paymentModes: [], categories: [] };
}

export async function getFinancialAnalysis(db: PrismaClient, user: WorkflowUser, kind: FinancialReportKind, input: unknown, now = new Date()): Promise<FinancialAnalysisReport> {
  const filters = financialFilters(input, kind, now);
  const data = kind === 'invoice' ? await invoiceData(db, user, filters, now) : kind === 'income' ? await incomeData(db, user, filters) : await pendingData(db, user, filters, now);
  const isSurvey = kind === 'pending-payment';
  const scope = accessScope(user, isSurvey);
  const optionsRecords = isSurvey
    ? await db.admission.findMany({ where: scope, select: { createdBy: { select: { branch: true } }, enquiry: { select: { branchId: true } }, assignedTo: { select: { id: true, name: true } } } })
    : await db.invoice.findMany({ where: scope, select: { createdBy: { select: { id: true, name: true, branch: true } } } });
  const branchIds = new Set<string>();
  const users = new Map<string, string>();
  for (const record of optionsRecords) {
    const branch = 'enquiry' in record ? record.enquiry ? record.enquiry.branchId : record.createdBy.branch : record.createdBy.branch;
    if (branch) branchIds.add(branch);
    const person = 'assignedTo' in record ? record.assignedTo : record.createdBy;
    if (person && 'id' in person) users.set(person.id, person.name);
  }
  const branches = await db.branch.findMany({ where: { id: { in: [...branchIds] } }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
  const title = kind === 'invoice' ? 'Invoice Reports' : kind === 'income' ? 'Income Analysis' : 'Pending Payments';
  const dateBasis = kind === 'invoice' ? 'Invoice Date (India)' : kind === 'income' ? 'Payment Date (India)' : 'Due Date (India); blank dates include all outstanding records';
  const description = kind === 'invoice' ? 'Current balances for invoices issued in the selected period. Drafts and cancellations are excluded from issued-value and collection totals. Aging uses current due dates.' : kind === 'income' ? 'Recorded invoice payments, including partial payments and receipts against cancelled invoices. Multiple-service payments remain one category; amounts are not allocated to individual items.' : 'Current site survey balances. Discounts are already applied. Cancelled surveys and fully settled or credit balances are excluded; upcoming and unspecified due dates remain visible.';
  const csvRows: string[][] = [['Report', title], ['Generated At', now.toISOString()], ['Date Basis', dateBasis], ['Scope', description], ...Object.entries(filters).map(([key, value]) => [key, value ?? '']), [], ['Summary'], ...data.metrics.map(metric => [metric.label, metric.value])];
  for (const table of data.tables) csvRows.push([], [table.title], table.columns.map(column => column.label), ...table.rows.map(row => table.columns.map(column => row[column.key] ?? '')));
  return { kind, title, description, dateBasis, generatedAt: now.toISOString(), filters, metrics: data.metrics, tables: data.tables,
    options: { branches, users: [...users].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)), paymentModes: data.paymentModes, categories: data.categories },
    csv: { filename: `${kind}-report-${financialDay(now)}.csv`, headers: ['Report Metadata and Data'], rows: csvRows } };
}
