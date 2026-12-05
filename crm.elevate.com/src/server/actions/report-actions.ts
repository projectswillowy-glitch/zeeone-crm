'use server';

import type { FinancialAnalysisReport } from '@/features/financial-reports/types';

import type { ExpenseAnalysisReport } from '@/features/expense-reports/types';

import type { SiteSurveyReport } from '@/features/site-survey-reports/types';
import type { GetReportDashboardDataResponse } from '@/types/api-responses/report-actions';

import { backendPost } from '@/lib/api/backend-server';

import { z } from 'zod';

import { authActionClient, allRolesActionClient } from '@/lib/safe-action';

import { TelecallerReport, BranchReport, CSVExportData, TelecallerEnquiryStats } from '@/types/reports';

const dateRangeSchema = z.object({
  from: z.date(),
  to: z.date(),
});

const reportFiltersSchema = z.object({
  dateRange: dateRangeSchema.optional(),
  branchId: z.string().optional(),
  courseId: z.string().optional(),
  userId: z.string().optional(),
  status: z.string().optional(),
  search: z.string().optional(),
});

const telecallerFiltersSchema = reportFiltersSchema.extend({
  sortBy: z.enum(['name', 'enquiries', 'conversion']).optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
});

export const getTelecallerPerformanceReport = authActionClient
  .schema(telecallerFiltersSchema)
  .action(async ({ parsedInput }) => {
    return backendPost<TelecallerReport>('/workflows/report-actions/getTelecallerPerformanceReport', { input: parsedInput ?? {} });
  });

export const getTelecallerEnquiryStats = authActionClient
  .schema(telecallerFiltersSchema)
  .action(async ({ parsedInput }) => {
    return backendPost<TelecallerEnquiryStats[]>('/workflows/report-actions/getTelecallerEnquiryStats', { input: parsedInput ?? {} });
  });

export const getTelecallerConversionRates = authActionClient
  .schema(telecallerFiltersSchema)
  .action(async ({ parsedInput }) => {
    return backendPost<{ telecallerId: string; telecallerName: string; totalEnquiries: number; conversions: number; conversionRate: number; }[]>('/workflows/report-actions/getTelecallerConversionRates', { input: parsedInput ?? {} });
  });

export const getBranchPerformanceReport = authActionClient
  .schema(reportFiltersSchema)
  .action(async ({ parsedInput }) => {
    return backendPost<BranchReport>('/workflows/report-actions/getBranchPerformanceReport', { input: parsedInput ?? {} });
  });

export const getBranchAdmissionStats = authActionClient
  .schema(reportFiltersSchema)
  .action(async ({ parsedInput }) => {
    return backendPost<{ branchId: string; branchName: string; totalAdmissions: number; totalRevenue: string; }[]>('/workflows/report-actions/getBranchAdmissionStats', { input: parsedInput ?? {} });
  });

export const getAdmissionPaymentReport = authActionClient
  .schema(reportFiltersSchema.passthrough())
  .action(async ({ parsedInput }) => {
    return backendPost<SiteSurveyReport>('/workflows/report-actions/getAdmissionPaymentReport', { input: parsedInput ?? {} });
  });

export const getExpenseReport = authActionClient
  .schema(reportFiltersSchema.passthrough())
  .action(async ({ parsedInput }) => {
    return backendPost<ExpenseAnalysisReport>('/workflows/report-actions/getExpenseReport', { input: parsedInput ?? {} });
  });

export const getInvoiceReport = authActionClient
  .schema(reportFiltersSchema.passthrough())
  .action(async ({ parsedInput }) => {
    return backendPost<FinancialAnalysisReport>('/workflows/report-actions/getInvoiceReport', { input: parsedInput ?? {} });
  });

export const getIncomeReport = authActionClient
  .schema(reportFiltersSchema.passthrough())
  .action(async ({ parsedInput }) => {
    return backendPost<FinancialAnalysisReport>('/workflows/report-actions/getIncomeReport', { input: parsedInput ?? {} });
  });

export const getPendingPaymentReport = authActionClient
  .schema(reportFiltersSchema.passthrough())
  .action(async ({ parsedInput }) => {
    return backendPost<FinancialAnalysisReport>('/workflows/report-actions/getPendingPaymentReport', { input: parsedInput ?? {} });
  });

export const exportTelecallerReportCSV = authActionClient
  .schema(telecallerFiltersSchema)
  .action(async ({ parsedInput }) => {
    return backendPost<CSVExportData>('/workflows/report-actions/exportTelecallerReportCSV', { input: parsedInput ?? {} });
  });

export const exportFinancialReportCSV = authActionClient
  .schema(
    z.object({
      reportType: z.enum(['admission-payment', 'expense', 'invoice', 'income', 'pending-payment']),
      filters: reportFiltersSchema.passthrough(),
    })
  )
  .action(async ({ parsedInput }) => {
    return backendPost<CSVExportData>('/workflows/report-actions/exportFinancialReportCSV', { input: parsedInput ?? {} });
  });

export const getReportDashboardData = allRolesActionClient
  .schema(z.object({}))
  .action(async ({ parsedInput }) => {
    return backendPost<GetReportDashboardDataResponse>('/workflows/report-actions/getReportDashboardData', { input: parsedInput ?? {} });
  });

export const getBranchReport = authActionClient
  .schema(reportFiltersSchema)
  .action(async ({ parsedInput }) => {
    return backendPost<BranchReport>('/workflows/report-actions/getBranchReport', { input: parsedInput ?? {} });
  });
