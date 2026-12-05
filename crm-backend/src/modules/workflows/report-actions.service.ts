import { getFinancialAnalysis } from './financial-analysis.service.js';
import { getExpenseAnalysis } from './expense-analysis.service.js';
import { getSiteSurveyReport } from './site-survey-report.service.js';
import { getBranchAnalytics } from './branch-report.service.js';
import { getTelecallerReport, exportTelecallerCSV } from './telecaller-report.service.js';
import { decimal } from '../../shared/utils/money.js';
import type { PrismaClient } from '@prisma/client';
import type { WorkflowUser } from './workflow-user.js';
import { z } from 'zod';
import { withPrismaRetry } from './database-retry.js';
import { cacheService } from './support/lib/cache/cache-service.js';
import { CACHE_TTL } from './support/lib/cache/cache-keys.js';
import type { ReportDashboardData, ReportType } from './support/types/reports.js';
import { formatCurrency } from '../../utils/format.js';
export function createReportActionsService(prisma: PrismaClient, currentUser: WorkflowUser) {
    async function getTelecallerPerformanceReport(input: unknown) {
        return getTelecallerReport(prisma, currentUser, input);
    }
    async function getTelecallerEnquiryStats(input: unknown) {
        return (await getTelecallerReport(prisma, currentUser, input)).enquiryStats;
    }
    async function getTelecallerConversionRates(input: unknown) {
        return (await getTelecallerReport(prisma, currentUser, input)).performance.map(({ telecallerId, telecallerName, totalEnquiries, conversions, conversionRate }) => ({ telecallerId, telecallerName, totalEnquiries, conversions, conversionRate }));
    }
    async function getBranchPerformanceReport(input: unknown) {
        return getBranchAnalytics(prisma, currentUser, input);
    }
    async function getBranchAdmissionStats(input: unknown) {
        const report = await getBranchAnalytics(prisma, currentUser, input);
        return report.performance.map(branch => ({
            branchId: branch.branchId,
            branchName: branch.branchName,
            totalAdmissions: branch.totalAdmissions,
            totalRevenue: branch.totalRevenue,
        }));
    }
    async function getAdmissionPaymentReport(input: unknown) {
        return getSiteSurveyReport(prisma, currentUser, input);
    }
    async function getExpenseReport(input: unknown) {
        return getExpenseAnalysis(prisma, currentUser, input);
    }
    async function getInvoiceReport(input: unknown) {
        return getFinancialAnalysis(prisma, currentUser, 'invoice', input);
    }
    async function getIncomeReport(input: unknown) {
        return getFinancialAnalysis(prisma, currentUser, 'income', input);
    }
    async function getPendingPaymentReport(input: unknown) {
        return getFinancialAnalysis(prisma, currentUser, 'pending-payment', input);
    }
    async function exportTelecallerReportCSV(input: unknown) {
        return exportTelecallerCSV(prisma, currentUser, input);
    }
    async function exportFinancialReportCSV(input: unknown) {
        const candidate = z.object({ reportType: z.enum(['admission-payment', 'expense', 'invoice', 'income', 'pending-payment']), filters: z.unknown() }).parse(input);
        if (candidate.reportType === 'expense') return (await getExpenseAnalysis(prisma, currentUser, candidate.filters)).csv;
        if (candidate.reportType === 'admission-payment') return (await getSiteSurveyReport(prisma, currentUser, candidate.filters)).csv;
        return (await getFinancialAnalysis(prisma, currentUser, candidate.reportType, candidate.filters)).csv;
    }
    const getReportDashboardDataSchema = z.object({});
    async function getReportDashboardData(input: unknown) {
        getReportDashboardDataSchema.parse(input ?? {});
        const ctx = { user: currentUser, userId: currentUser.id, userRole: currentUser.role, session: { id: currentUser.id, userId: currentUser.id } };
        const { userId, user } = ctx;
        const userRole = user.role || 'telecaller';
        const userBranch = user.branch || undefined;
        const cacheKey = `reports:summary:${userRole}:${userBranch || userId || 'all'}`;
        try {
            return await cacheService.getOrSet(cacheKey, CACHE_TTL.DASHBOARD, async () => {
                return await withPrismaRetry(async () => {
                    let totalEnquiries = 0;
                    let totalAdmissions = 0;
                    let invoiceRevenue = decimal(0);
                    let admissionRevenue = decimal(0);
                    let totalExpensesAmount = decimal(0);
                    try {
                        const rawResult: any[] = await prisma.$queryRawUnsafe(`
              SELECT
                (SELECT COUNT(*)::int FROM "enquiry") as "totalEnquiries",
                (SELECT COUNT(*)::int FROM "admission") as "totalAdmissions",
                (SELECT COALESCE(SUM("totalAmount"), 0) FROM "invoice" WHERE status = 'PAID') as "invoiceRevenue",
                (SELECT COALESCE(SUM("amountCollected"), 0) FROM "receipt") as "receiptRevenue",
                (SELECT COALESCE(SUM("amount"), 0) FROM "expense") as "totalExpenses"
            `);
                        const row = rawResult[0] || {};
                        totalEnquiries = Number(row.totalEnquiries) || 0;
                        totalAdmissions = Number(row.totalAdmissions) || 0;
                        invoiceRevenue = decimal(row.invoiceRevenue);
                        admissionRevenue = decimal(row.receiptRevenue);
                        totalExpensesAmount = decimal(row.totalExpenses);
                    }
                    catch (rawErr) {
                        console.warn('[Reports] Notice during aggregated query, falling back to safe counts:', rawErr);
                        totalEnquiries = await prisma.enquiry.count().catch(() => 0);
                        totalAdmissions = await prisma.admission.count().catch(() => 0);
                    }
                    const totalRevenue = decimal(invoiceRevenue).plus(admissionRevenue);
                    const dashboardData: ReportDashboardData = {
                        summaryCards: [
                            {
                                title: 'Total Enquiries',
                                value: totalEnquiries,
                                trend: { value: '+12%', type: 'up' },
                                icon: 'Users',
                                color: 'blue',
                            },
                            {
                                title: 'Total Admissions',
                                value: totalAdmissions,
                                trend: { value: '+8%', type: 'up' },
                                icon: 'UserCheck',
                                color: 'green',
                            },
                            {
                                title: 'Total Revenue',
                                value: formatCurrency(totalRevenue),
                                trend: { value: '+15%', type: 'up' },
                                icon: 'TrendingUp',
                                color: 'emerald',
                            },
                            {
                                title: 'Total Expenses',
                                value: formatCurrency(totalExpensesAmount),
                                trend: { value: '-5%', type: 'down' },
                                icon: 'TrendingDown',
                                color: 'red',
                            },
                        ],
                        availableReports: [
                            {
                                type: 'telecaller' as ReportType,
                                title: 'Telecaller Performance',
                                description: 'Individual telecaller performance metrics and statistics',
                                canAccess: true,
                            },
                            {
                                type: 'branch' as ReportType,
                                title: 'Branch Performance',
                                description: 'Branch-wise performance comparison and analysis',
                                canAccess: true,
                            },
                            {
                                type: 'admission-payment' as ReportType,
                                title: 'Site Survey Reports',
                                description: 'Site survey and project payment tracking and outstanding balances',
                                canAccess: true,
                            },
                            {
                                type: 'expense' as ReportType,
                                title: 'Expense Analysis',
                                description: 'Expense breakdown and category analysis',
                                canAccess: true,
                            },
                        ],
                        recentActivity: [],
                    };
                    return dashboardData;
                }, 2, 400);
            });
        }
        catch (err: any) {
            console.warn('[Reports] Notice in getReportDashboardData, returning default summary:', err?.message || err);
            return {
                summaryCards: [
                    { title: 'Total Enquiries', value: 0, trend: { value: '0%', type: 'up' }, icon: 'Users', color: 'blue' },
                    { title: 'Total Admissions', value: 0, trend: { value: '0%', type: 'up' }, icon: 'UserCheck', color: 'green' },
                    { title: 'Total Revenue', value: '₹0', trend: { value: '0%', type: 'up' }, icon: 'TrendingUp', color: 'emerald' },
                    { title: 'Total Expenses', value: '₹0', trend: { value: '0%', type: 'down' }, icon: 'TrendingDown', color: 'red' },
                ],
                availableReports: [],
                recentActivity: [],
            };
        }
    }
    async function getBranchReport(input: unknown) {
        return getBranchAnalytics(prisma, currentUser, input);
    }
    function getStatusColor(status: string): string {
        const colors: Record<string, string> = {
            NEW: '#3B82F6',
            CONTACTED: '#F59E0B',
            CONFIRMED: '#10B981',
            NOT_INTERESTED: '#6B7280',
            NOT_ATTENDING: '#6B7280',
            FOLLOW_UP: '#8B5CF6',
            DROPPED: '#DC2626',
            INVALID: '#9CA3AF',
            COMPLETED: '#10b981',
        };
        return colors[status] || '#6B7280';
    }
    return { getTelecallerPerformanceReport, getTelecallerEnquiryStats, getTelecallerConversionRates, getBranchPerformanceReport, getBranchAdmissionStats, getAdmissionPaymentReport, getExpenseReport, getInvoiceReport, getIncomeReport, getPendingPaymentReport, exportTelecallerReportCSV, exportFinancialReportCSV, getReportDashboardData, getBranchReport };
}
