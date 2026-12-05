export type FinancialReportKind = 'invoice' | 'income' | 'pending-payment';
export interface FinancialFilters {
  from?: string;
  to?: string;
  search?: string;
  status?: string;
  branchId?: string;
  userId?: string;
  priority?: 'high' | 'medium' | 'low';
  paymentState?: 'overdue' | 'upcoming' | 'no_due_date';
  paymentMode?: string;
  category?: string;
  sortBy: 'date' | 'amount' | 'name' | 'daysOverdue';
  sortOrder: 'asc' | 'desc';
}
export interface FinancialTable {
  title: string;
  columns: { key: string; label: string; money?: boolean }[];
  rows: Record<string, string>[];
}
export interface FinancialAnalysisReport {
  kind: FinancialReportKind;
  title: string;
  description: string;
  generatedAt: string;
  dateBasis: string;
  filters: FinancialFilters;
  metrics: { label: string; value: string; money?: boolean }[];
  tables: FinancialTable[];
  options: { branches: { id: string; name: string }[]; users: { id: string; name: string }[]; paymentModes: string[]; categories: string[] };
  csv: { filename: string; headers: string[]; rows: string[][] };
}
