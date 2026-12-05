import { z } from 'zod';
import type { SiteSurveyReport, SiteSurveyReportFilters } from './types';

export const stageLabels = {
  SURVEY_PENDING: 'Survey Pending', SURVEY_COMPLETED: 'Survey Completed', DOCUMENTS_VERIFIED: 'Documents Verified',
  MATERIAL_DISPATCHED: 'Material Dispatched', INSTALLATION_IN_PROGRESS: 'Installation in Progress', INSTALLED: 'Installed', CANCELLED: 'Cancelled',
} as const;
export const paymentLabels = { fully_paid: 'Fully Paid', partially_paid: 'Partially Paid', overdue: 'Overdue', pending: 'Pending' } as const;
export const documentLabels = { pending: 'Uploads Pending', uploaded: 'Uploads Complete', verified: 'Verified in Workflow' } as const;
export type SurveyQuery = Partial<Record<keyof SiteSurveyReportFilters, string>>;

export function indiaDate(date: Date | string = new Date()): string {
  return new Date(new Date(date).getTime() + 19800000).toISOString().slice(0, 10);
}

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, 'Enter a valid date');

export function parseSurveyQuery(query: SurveyQuery): SiteSurveyReportFilters {
  const today = indiaDate();
  const optional = z.string().trim().optional().transform(value => value && value !== 'all' ? value : undefined);
  return z.object({
    from: dateSchema.default(`${today.slice(0, 7)}-01`), to: dateSchema.default(today),
    dateBasis: z.enum(['survey', 'payment']).default('survey'),
    search: optional, branchId: optional, userId: optional, capacityId: optional,
    stage: z.enum(['SURVEY_PENDING', 'SURVEY_COMPLETED', 'DOCUMENTS_VERIFIED', 'MATERIAL_DISPATCHED', 'INSTALLATION_IN_PROGRESS', 'INSTALLED', 'CANCELLED']).optional(),
    documentStatus: z.enum(['pending', 'uploaded', 'verified']).optional(),
    paymentStatus: z.enum(['fully_paid', 'partially_paid', 'overdue', 'pending']).optional(),
  }).refine(value => value.from <= value.to, 'Start date must be on or before end date').parse({
    ...query, stage: query.stage || undefined, documentStatus: query.documentStatus || undefined, paymentStatus: query.paymentStatus || undefined,
  });
}

export function surveyMoney(value: string): string {
  const [whole, fraction = '00'] = value.split('.');
  const negative = whole.startsWith('-');
  const digits = negative ? whole.slice(1) : whole;
  return `${negative ? '-' : ''}₹${new Intl.NumberFormat('en-IN').format(BigInt(digits))}.${fraction.padEnd(2, '0')}`;
}

export function surveyCSV(report: SiteSurveyReport): string {
  const filters = report.filters;
  const metadata = [
    ['Site Survey Reports'], ['From (India)', filters.from], ['To (India)', filters.to], ['Date Basis', filters.dateBasis],
    ['Search', filters.search || ''], ['Branch', filters.branchId || 'all'], ['Staff', filters.userId || 'all'],
    ['Capacity', filters.capacityId || 'all'], ['Stage', filters.stage || 'all'], ['Documents', filters.documentStatus || 'all'],
    ['Payment Status', filters.paymentStatus || 'all'],
    ['Collected in Period', report.summary.collectedInPeriod], ['Current Outstanding', report.summary.outstanding], [],
  ];
  const escape = (value: string, phone = false): string => {
    let text = value;
    if (phone || (/^\s*[=+\-@]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text))) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const csvRows = report.csv.rows.map(row => row.map((value, index) => escape(value, report.csv.headers[index] === 'Phone')).join(','));
  const headingRows = [...metadata, report.csv.headers].map(row => row.map(value => escape(value)).join(','));
  return '\uFEFF' + [...headingRows, ...csvRows].join('\r\n');
}
