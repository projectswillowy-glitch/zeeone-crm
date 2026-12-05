import type { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { decimal } from '../../shared/utils/money.js';
import { ForbiddenError } from '../../errors/app-error.js';
import { hasFeatureAccess } from './support/lib/permissions.js';
import type { WorkflowUser } from './workflow-user.js';
import type { SiteSurveyReport, SiteSurveyReportRow, SurveyStage } from './support/types/site-survey-report.js';

export const surveyStages = ['SURVEY_PENDING', 'SURVEY_COMPLETED', 'DOCUMENTS_VERIFIED', 'MATERIAL_DISPATCHED', 'INSTALLATION_IN_PROGRESS', 'INSTALLED', 'CANCELLED'] as const;
const dayMs = 86400000;
const indiaOffset = 19800000;
const dayKey = (date: Date): string => new Date(date.getTime() + indiaOffset).toISOString().slice(0, 10);
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, 'Enter a valid date');
const filterSchema = z.object({
  from: dateSchema.optional(), to: dateSchema.optional(),
  dateRange: z.object({ from: z.coerce.date(), to: z.coerce.date() }).optional(),
  dateBasis: z.enum(['survey', 'payment']).default('survey'),
  search: z.string().trim().optional(), branchId: z.string().optional(), userId: z.string().optional(), capacityId: z.string().optional(),
  stage: z.enum(surveyStages).optional(),
  documentStatus: z.enum(['pending', 'uploaded', 'verified']).optional(),
  paymentStatus: z.enum(['fully_paid', 'partially_paid', 'overdue', 'pending']).optional(),
});

const baseDocuments = [
  ['aadhaar', 'Aadhaar'], ['panCard', 'PAN card'], ['bankPassbook', 'Bank passbook'], ['ksebBill', 'KSEB bill'],
  ['landTax', 'Land tax'], ['buildingTax', 'Building tax'], ['vendorAgreement', 'Vendor agreement'],
  ['geoTag', 'Geo tag'], ['feasibilityPaidReceipt', 'Feasibility payment receipt'],
];

function notesObject(notes: string | null): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(notes || '{}');
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch { /* Legacy notes may be plain text. */ }
  return {};
}

function currentStage(status: string, notes: Record<string, unknown>): SurveyStage {
  if (status === 'CANCELLED') return 'CANCELLED';
  if (status === 'COMPLETED') return 'INSTALLED';
  const stage = notes.timelineStep;
  if (typeof stage === 'string' && surveyStages.includes(stage as SurveyStage) && stage !== 'CANCELLED') return stage as SurveyStage;
  return 'SURVEY_PENDING';
}

function documentReadiness(notes: Record<string, unknown>, stage: SurveyStage): Pick<SiteSurveyReportRow, 'documentStatus' | 'uploadedDocuments' | 'expectedDocuments' | 'missingDocuments'> {
  const expected = [...baseDocuments];
  if (notes.residenceType === 'flat') expected.push(['flatNoc', 'Flat association NOC'], ['roofRights', 'Roof rights']);
  const documents = notes.documents && typeof notes.documents === 'object' ? notes.documents as Record<string, unknown> : {};
  const missingDocuments = expected.filter(([key]) => typeof documents[key] !== 'string' || !(documents[key] as string).trim()).map(([, label]) => label);
  const verified = ['DOCUMENTS_VERIFIED', 'MATERIAL_DISPATCHED', 'INSTALLATION_IN_PROGRESS', 'INSTALLED'].includes(stage);
  let documentStatus: SiteSurveyReportRow['documentStatus'] = 'pending';
  if (missingDocuments.length === 0) documentStatus = 'uploaded';
  if (verified) documentStatus = 'verified';
  return { documentStatus, uploadedDocuments: expected.length - missingDocuments.length, expectedDocuments: expected.length, missingDocuments };
}

function visibility(user: WorkflowUser): Prisma.AdmissionWhereInput {
  if (!hasFeatureAccess(user, 'reports') || !hasFeatureAccess(user, 'projects')) throw new ForbiddenError('Reports and Site Surveys access required');
  const role = (user.role || '').toLowerCase().trim();
  if (role === 'admin' || role === 'super admin') return {};
  if (['manager', 'branch manager'].includes(role)) {
    if (!user.branch) throw new ForbiddenError('A branch is required to view this report');
    return { OR: [{ enquiry: { branchId: user.branch } }, { enquiryId: null, createdBy: { branch: user.branch } }] };
  }
  return { assignedToUserId: user.id };
}

const surveySelect = {
  id: true, admissionNumber: true, candidateName: true, mobileNumber: true, address: true, additionalNotes: true,
  status: true, createdAt: true, balance: true, agentCommission: true, nextDueDate: true, courseId: true,
  assignedToUserId: true, assignedTo: { select: { id: true, name: true } },
  course: { select: { id: true, name: true } },
  createdBy: { select: { branch: true } },
  enquiry: { select: { branchId: true } },
  receipts: { select: { receiptNumber: true, amountCollected: true, paymentDate: true, paymentMode: true }, orderBy: [{ paymentDate: 'desc' }, { id: 'asc' }] },
} satisfies Prisma.AdmissionSelect;
type SurveyRecord = Prisma.AdmissionGetPayload<{ select: typeof surveySelect }>;
const money = (value: Prisma.Decimal): string => value.toFixed(Math.max(2, value.decimalPlaces()));

function reportRow(record: SurveyRecord, branches: Map<string, string>, period: { from: Date; to: Date }, now: Date): SiteSurveyReportRow {
  const notes = notesObject(record.additionalNotes);
  const date = typeof notes.surveyDate === 'string' ? new Date(notes.surveyDate) : null;
  const dateInferred = !date || !Number.isFinite(date.getTime());
  const surveyDate = dateInferred ? record.createdAt : date!;
  const stage = currentStage(record.status, notes);
  const paid = record.receipts.reduce((sum, receipt) => sum.plus(receipt.amountCollected), decimal(0));
  const rawBalance = decimal(record.balance);
  const outstanding = rawBalance.greaterThan(0) ? rawBalance : decimal(0);
  const discount = decimal(record.agentCommission);
  const overdue = outstanding.greaterThan(0) && record.nextDueDate && dayKey(record.nextDueDate) < dayKey(now);
  let paymentStatus: SiteSurveyReportRow['paymentStatus'] = 'pending';
  if (outstanding.isZero()) paymentStatus = 'fully_paid';
  else if (overdue) paymentStatus = 'overdue';
  else if (paid.greaterThan(0)) paymentStatus = 'partially_paid';
  const branchId = record.enquiry ? record.enquiry.branchId : record.createdBy.branch;
  const payments = record.receipts.map(receipt => ({
    receiptNumber: receipt.receiptNumber, amount: money(decimal(receipt.amountCollected)),
    paymentDate: receipt.paymentDate.toISOString(), paymentMode: receipt.paymentMode || 'Unspecified',
    inPeriod: receipt.paymentDate >= period.from && receipt.paymentDate <= period.to,
  }));
  return {
    id: record.id, surveyNumber: record.admissionNumber, customerName: record.candidateName, phone: record.mobileNumber,
    address: record.address, branchId: branchId || null, branchName: branches.get(branchId || '') || 'Unassigned',
    assignedToId: record.assignedToUserId, assignedToName: record.assignedTo?.name || 'Unassigned',
    capacityId: record.courseId, capacityName: record.course.name, surveyDate: surveyDate.toISOString(), dateInferred, stage,
    ...documentReadiness(notes, stage), discount: money(discount), paidAmount: money(paid),
    grossValue: money(rawBalance.plus(paid).plus(discount)), netValue: money(rawBalance.plus(paid)),
    collectedInPeriod: money(payments.filter(payment => payment.inPeriod).reduce((sum, payment) => sum.plus(payment.amount), decimal(0))),
    outstandingAmount: money(outstanding), creditAmount: money(rawBalance.lessThan(0) ? rawBalance.negated() : decimal(0)),
    nextDueDate: record.nextDueDate?.toISOString() ?? null, paymentStatus, payments,
  };
}

function summarize(rows: SiteSurveyReportRow[]): SiteSurveyReport['summary'] {
  const sum = (field: 'collectedInPeriod' | 'paidAmount' | 'outstandingAmount'): string => money(rows.reduce((total, row) => total.plus(row[field]), decimal(0)));
  return {
    totalSurveys: rows.length, documentsPending: rows.filter(row => row.stage !== 'CANCELLED' && row.documentStatus === 'pending').length,
    installationInProgress: rows.filter(row => row.stage === 'INSTALLATION_IN_PROGRESS').length,
    installed: rows.filter(row => row.stage === 'INSTALLED').length, cancelled: rows.filter(row => row.stage === 'CANCELLED').length,
    collectedInPeriod: sum('collectedInPeriod'), totalPaid: sum('paidAmount'), outstanding: sum('outstandingAmount'),
    overdue: money(rows.filter(row => row.paymentStatus === 'overdue').reduce((total, row) => total.plus(row.outstandingAmount), decimal(0))),
  };
}

function csvData(rows: SiteSurveyReportRow[], from: string, to: string): SiteSurveyReport['csv'] {
  return {
    filename: `site-survey-report-${from}-${to}.csv`,
    headers: ['Survey ID', 'Customer', 'Phone', 'Site Address', 'Branch', 'Assigned Staff', 'Capacity', 'Survey Date (India)', 'Date Source', 'Current Stage', 'Document Status', 'Uploaded Documents', 'Expected Documents', 'Missing Documents', 'Recorded Gross Value', 'Agent Discount', 'Recorded Net Value', 'Paid to Date', 'Collected in Period', 'Current Outstanding', 'Credit Balance', 'Due Date (India)', 'Payment Status', 'Receipt History'],
    rows: rows.map(row => [row.surveyNumber, row.customerName, row.phone, row.address, row.branchName, row.assignedToName, row.capacityName,
      dayKey(new Date(row.surveyDate)), row.dateInferred ? 'Record creation (legacy/pending)' : 'Recorded survey date', row.stage,
      row.documentStatus, String(row.uploadedDocuments), String(row.expectedDocuments), row.missingDocuments.join('; '),
      row.grossValue, row.discount, row.netValue, row.paidAmount, row.collectedInPeriod, row.outstandingAmount, row.creditAmount,
      row.nextDueDate ? dayKey(new Date(row.nextDueDate)) : '', row.paymentStatus,
      row.payments.map(payment => `${payment.receiptNumber}: ${payment.amount} on ${dayKey(new Date(payment.paymentDate))} (${payment.paymentMode}; ${payment.inPeriod ? 'in period' : 'outside period'})`).join('; ')]),
  };
}

function options(rows: SiteSurveyReportRow[]): SiteSurveyReport['options'] {
  const unique = (values: { id: string | null; name: string }[]): { id: string; name: string }[] => {
    const map = new Map<string, string>();
    for (const value of values) if (value.id) map.set(value.id, value.name);
    return [...map].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  };
  return {
    branches: unique(rows.map(row => ({ id: row.branchId, name: row.branchName }))),
    staff: unique(rows.map(row => ({ id: row.assignedToId, name: row.assignedToName }))),
    capacities: unique(rows.map(row => ({ id: row.capacityId, name: row.capacityName }))),
  };
}

export async function getSiteSurveyReport(prisma: PrismaClient, user: WorkflowUser, input: unknown, now = new Date()): Promise<SiteSurveyReport> {
  const scope = visibility(user);
  const parsed = filterSchema.parse(input ?? {});
  const today = dayKey(now);
  const from = parsed.from ?? (parsed.dateRange ? dayKey(parsed.dateRange.from) : `${today.slice(0, 7)}-01`);
  const to = parsed.to ?? (parsed.dateRange ? dayKey(parsed.dateRange.to) : today);
  if (from > to) throw new z.ZodError([{ code: 'custom', path: ['from'], message: 'Start date must be on or before end date' }]);
  const period = { from: new Date(`${from}T00:00:00+05:30`), to: new Date(new Date(`${to}T00:00:00+05:30`).getTime() + dayMs - 1) };
  const [records, branches] = await Promise.all([
    // Backdated surveys/receipts can be entered later; apply event dates below, not record creation dates here.
    prisma.admission.findMany({ where: { AND: [scope] }, select: surveySelect, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }] }),
    prisma.branch.findMany({ select: { id: true, name: true } }),
  ]);
  const names = new Map(branches.map(branch => [branch.id, branch.name]));
  const accessible = records.map(record => reportRow(record, names, period, now));
  const search = parsed.search?.toLowerCase();
  const rows = accessible.filter(row => {
    if (parsed.branchId && parsed.branchId !== 'all' && row.branchId !== parsed.branchId) return false;
    if (parsed.userId && parsed.userId !== 'all' && row.assignedToId !== parsed.userId) return false;
    if (parsed.capacityId && parsed.capacityId !== 'all' && row.capacityId !== parsed.capacityId) return false;
    if (parsed.stage && row.stage !== parsed.stage) return false;
    if (parsed.documentStatus && row.documentStatus !== parsed.documentStatus) return false;
    if (parsed.paymentStatus && row.paymentStatus !== parsed.paymentStatus) return false;
    if (search && ![row.customerName, row.phone, row.surveyNumber, row.id, row.address].some(value => value.toLowerCase().includes(search))) return false;
    if (parsed.dateBasis === 'payment') return row.payments.some(payment => payment.inPeriod);
    const date = new Date(row.surveyDate);
    return date >= period.from && date <= period.to;
  });
  const { dateRange: _legacy, ...filters } = parsed;
  return {
    rows, filters: { ...filters, from, to }, options: options(accessible), summary: summarize(rows),
    stageCounts: surveyStages.map(stage => ({ stage, count: rows.filter(row => row.stage === stage).length })),
    csv: csvData(rows, from, to),
  };
}
