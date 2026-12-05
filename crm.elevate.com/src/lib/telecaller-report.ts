import type { DateRangeFilter, ReportFilters } from '@/types/reports';

export type TelecallerSort = 'name' | 'enquiries' | 'conversion';
export type TelecallerFilters = ReportFilters & { sortBy?: TelecallerSort; sortOrder?: 'asc' | 'desc' };

export function defaultTelecallerRange(now = new Date()): DateRangeFilter {
  const from = new Date(now);
  from.setDate(from.getDate() - 29);
  from.setHours(0, 0, 0, 0);
  const to = new Date(now);
  to.setHours(0, 0, 0, 0);
  return { from, to };
}

export function telecallerFilters(dateRange: DateRangeFilter | undefined, branch: string, search: string, staff = 'all'): TelecallerFilters {
  return { dateRange, branchId: branch === 'all' ? undefined : branch, search: search.trim() || undefined,
    ...(staff === 'all' ? {} : { userId: staff }) };
}

export function telecallerCSV(headers: string[], rows: string[][]): string {
  const escape = (value: string) => {
    // Names are user-entered text; spreadsheets must not execute them as formulas.
    const text = /^[\s]*[=+\-@]/.test(value) ? `'${value}` : value;
    return `"${text.replace(/"/g, '""')}"`;
  };
  return '\uFEFF' + [headers, ...rows].map(row => row.map(escape).join(',')).join('\r\n');
}
