import 'server-only';
import { backendPost } from '@/lib/api/backend-server';
import type { BranchReport, ReportFilters } from '@/types/reports';

export function getBranchAnalytics(filters: ReportFilters): Promise<BranchReport> {
  return backendPost<BranchReport>('/workflows/report-actions/getBranchReport', { input: filters });
}
