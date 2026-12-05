import 'server-only';
import { backendPost } from '@/lib/api/backend-server';
import type { SiteSurveyReport, SiteSurveyReportFilters } from './types';

export function getSiteSurveyReport(filters: SiteSurveyReportFilters): Promise<SiteSurveyReport> {
  return backendPost<SiteSurveyReport>('/workflows/report-actions/getSiteSurveyReport', { input: filters });
}
