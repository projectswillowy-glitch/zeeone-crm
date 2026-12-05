import 'server-only';
import { backendPost } from '@/lib/api/backend-server';
import type { FinancialAnalysisReport, FinancialFilters, FinancialReportKind } from './types';

const operations = { invoice: 'getInvoiceReport', income: 'getIncomeReport', 'pending-payment': 'getPendingPaymentReport' } as const;
export function getFinancialReport(kind: FinancialReportKind, filters: FinancialFilters): Promise<FinancialAnalysisReport> {
  return backendPost<FinancialAnalysisReport>(`/workflows/report-actions/${operations[kind]}`, { input: filters });
}
