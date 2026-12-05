import { z } from 'zod';
import type { BranchReport, ReportFilters } from '@/types/reports';

const dateKeySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, 'Enter a valid date');

export type BranchQuery = { search?: string; from?: string; to?: string; branchId?: string };

export function indiaDateKey(date = new Date()): string {
  return new Date(date.getTime() + 19800000).toISOString().slice(0, 10);
}

export function parseBranchQuery(query: BranchQuery): ReportFilters {
  const today = indiaDateKey();
  const parsed = z.object({
    search: z.string().trim().default(''),
    from: dateKeySchema.default(`${today.slice(0, 7)}-01`),
    to: dateKeySchema.default(today),
    branchId: z.string().optional(),
  }).refine(value => value.from <= value.to, 'Start date must be on or before end date').parse(query);
  return {
    search: parsed.search || undefined,
    branchId: parsed.branchId,
    dateRange: {
      from: new Date(`${parsed.from}T00:00:00+05:30`),
      to: new Date(`${parsed.to}T00:00:00+05:30`),
    },
  };
}

export function branchMoney(value: string): string {
  const [whole, fraction = '00'] = value.split('.');
  const negative = whole.startsWith('-');
  const digits = negative ? whole.slice(1) : whole;
  return `${negative ? '-' : ''}₹${new Intl.NumberFormat('en-IN').format(BigInt(digits))}.${fraction.padEnd(2, '0')}`;
}

export function branchReportCSV(report: BranchReport): string {
  const period = report.filters.dateRange;
  const rows = [
    ['Branch Analytics Report'],
    ['From (India)', period ? indiaDateKey(new Date(period.from)) : ''],
    ['To (India)', period ? indiaDateKey(new Date(period.to)) : ''],
    ['Branch search', report.filters.search || ''],
    ['Branch filter', report.filters.branchId || 'all'],
    [],
    ['Branch', 'Eligible Leads', 'New Leads', 'Site Survey Conversions', 'Conversion Rate (%)', 'Collections (INR)', 'Active Projects', 'Collection per Lead (INR)'],
    ...report.performance.map(branch => [
      branch.branchName, branch.totalEnquiries, branch.newEnquiries, branch.totalAdmissions,
      branch.conversionRate, branch.totalRevenue, branch.activeStudents, branch.averageEnquiryValue,
    ]),
    ['Total', report.summary.totalEnquiries, report.summary.newEnquiries, report.summary.totalSurveys,
      report.summary.conversionRate, report.summary.totalRevenue, report.performance.reduce((sum, branch) => sum + branch.activeStudents, 0), ''],
    [],
    ['Lead Distribution'],
    ['Branch', 'Lead Count', 'Share (%)'],
    ...report.enquiryDistribution.map(branch => [branch.branchName, branch.enquiryCount, branch.percentage]),
  ];
  const escape = (value: string | number): string => {
    let text = String(value);
    if (typeof value === 'string' && /^\s*[=+\-@]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  return '\uFEFF' + rows.map(row => row.map(escape).join(',')).join('\r\n');
}
