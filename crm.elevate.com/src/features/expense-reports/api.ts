import 'server-only';
import { backendPost } from '@/lib/api/backend-server';
import type { ExpenseAnalysisFilters, ExpenseAnalysisReport } from './types';

export function getExpenseAnalysis(filters: ExpenseAnalysisFilters): Promise<ExpenseAnalysisReport> {
  return backendPost<ExpenseAnalysisReport>('/workflows/report-actions/getExpenseReport', { input: filters });
}
