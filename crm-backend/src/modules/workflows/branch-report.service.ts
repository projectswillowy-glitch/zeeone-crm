import type { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { decimal } from '../../shared/utils/money.js';
import { ForbiddenError } from '../../errors/app-error.js';
import { isSiteSurveyDone } from '../site-survey-alerts/site-survey.js';
import { hasFeatureAccess } from './support/lib/permissions.js';
import type { BranchReport, BranchPerformanceMetrics } from './support/types/reports.js';
import type { WorkflowUser } from './workflow-user.js';

const filtersSchema = z.object({
  dateRange: z.object({ from: z.coerce.date(), to: z.coerce.date() }).optional(),
  search: z.string().trim().optional(),
  branchId: z.string().optional(),
});
const dayMs = 86400000;
const indiaOffsetMs = 19800000;

function indiaDay(date: Date): Date {
  const key = new Date(date.getTime() + indiaOffsetMs).toISOString().slice(0, 10);
  return new Date(`${key}T00:00:00+05:30`);
}

function reportPeriod(range?: { from: Date; to: Date }): { from: Date; to: Date } {
  const today = indiaDay(new Date());
  const monthStart = new Date(new Date(today.getTime() + indiaOffsetMs).toISOString().slice(0, 7) + '-01T00:00:00+05:30');
  const from = range ? indiaDay(range.from) : monthStart;
  const to = new Date(indiaDay(range?.to ?? today).getTime() + dayMs - 1);
  if (from > to) {
    throw new z.ZodError([{ code: 'custom', path: ['dateRange'], message: 'Start date must be on or before end date' }]);
  }
  return { from, to };
}

function scopedBranch(user: WorkflowUser, requested?: string): string | undefined {
  const role = (user.role || '').toLowerCase().trim();
  if (!hasFeatureAccess(user, 'reports') || role === 'telecaller') {
    throw new ForbiddenError('Branch reporting access required');
  }
  if (!['executive', 'manager', 'branch manager'].includes(role)) {
    return requested && requested !== 'all' ? requested : undefined;
  }
  if (!user.branch) throw new ForbiddenError('A branch is required to view this report');
  if (requested && requested !== 'all' && requested !== user.branch) {
    throw new ForbiddenError('You can only view your branch');
  }
  return user.branch;
}

function submissionDate(survey: { additionalNotes: string | null; createdAt: Date }): Date {
  try {
    const value: unknown = JSON.parse(survey.additionalNotes || '{}').surveyDate;
    if (typeof value === 'string' && Number.isFinite(new Date(value).getTime())) return new Date(value);
  } catch { /* Legacy surveys have only their record creation date. */ }
  return survey.createdAt;
}

function ratio(count: number, total: number): number {
  return total ? Math.round(count / total * 1000) / 10 : 0;
}

function moneyString(value: Prisma.Decimal): string {
  // Receipts allow four decimal places; retain them so branch totals reconcile.
  return value.toFixed(Math.max(2, value.decimalPlaces()));
}

function activeProject(survey: { status: string; additionalNotes: string | null }): boolean {
  if (survey.status === 'COMPLETED' || !isSiteSurveyDone(survey)) return false;
  try {
    return JSON.parse(survey.additionalNotes || '{}').timelineStep !== 'INSTALLED';
  } catch {
    return true;
  }
}

export async function getBranchAnalytics(prisma: PrismaClient, user: WorkflowUser, input: unknown): Promise<BranchReport> {
  const parsed = filtersSchema.parse(input ?? {});
  const branchId = scopedBranch(user, parsed.branchId);
  const period = reportPeriod(parsed.dateRange);
  const branches = await prisma.branch.findMany({
    where: {
      isActive: true,
      ...(branchId ? { id: branchId } : {}),
      ...(parsed.search ? { name: { contains: parsed.search, mode: 'insensitive' } } : {}),
    },
    select: { id: true, name: true },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  });
  const ids = branches.map(branch => branch.id);
  const leadWhere: Prisma.EnquiryWhereInput = { branchId: { in: ids }, createdAt: { lte: period.to } };
  const [leads, receipts] = ids.length ? await Promise.all([
    prisma.enquiry.findMany({
      where: leadWhere,
      select: {
        id: true, branchId: true, createdAt: true,
        preferredCourse: { select: { id: true, name: true } },
        admissions: { select: { status: true, additionalNotes: true, createdAt: true } },
      },
    }),
    prisma.receipt.findMany({
      // Collection dates must not depend on when a lead or project was created.
      where: { paymentDate: { gte: period.from, lte: period.to }, admission: { enquiry: { branchId: { in: ids } } } },
      select: { amountCollected: true, admission: { select: { enquiry: { select: { branchId: true } } } } },
    }),
  ]) : [[], []];
  const performance: BranchPerformanceMetrics[] = branches.map(branch => {
    const branchLeads = leads.filter(lead => lead.branchId === branch.id);
    const newEnquiries = branchLeads.filter(lead => lead.createdAt >= period.from).length;
    const converted = branchLeads.filter(lead => lead.admissions.some(survey => {
      const submitted = submissionDate(survey);
      return isSiteSurveyDone(survey) && submitted >= period.from && submitted <= period.to;
    })).length;
    const activeProjects = branchLeads.flatMap(lead => lead.admissions).filter(survey =>
      survey.createdAt <= period.to && activeProject(survey),
    ).length;
    const revenue = receipts.filter(receipt => receipt.admission.enquiry?.branchId === branch.id)
      .reduce((sum, receipt) => sum.plus(receipt.amountCollected), decimal(0));
    return {
      branchId: branch.id, branchName: branch.name,
      totalEnquiries: branchLeads.length, newEnquiries, totalAdmissions: converted,
      conversionRate: ratio(converted, branchLeads.length),
      totalRevenue: moneyString(revenue), activeStudents: activeProjects,
      averageEnquiryValue: branchLeads.length ? revenue.div(branchLeads.length).toFixed(2) : '0.00',
      period,
    };
  });
  const totalEnquiries = performance.reduce((sum, branch) => sum + branch.totalEnquiries, 0);
  const totalSurveys = performance.reduce((sum, branch) => sum + branch.totalAdmissions, 0);
  const totalRevenue = performance.reduce((sum, branch) => sum.plus(branch.totalRevenue), decimal(0));
  const enquiryDistribution = performance.map(branch => {
    const preferences = new Map<string, { courseId: string; courseName: string; count: number }>();
    for (const lead of leads.filter(lead => lead.branchId === branch.branchId)) {
      const capacity = lead.preferredCourse;
      if (!capacity) continue;
      const entry = preferences.get(capacity.id) ?? { courseId: capacity.id, courseName: capacity.name, count: 0 };
      entry.count += 1;
      preferences.set(capacity.id, entry);
    }
    return { branchId: branch.branchId, branchName: branch.branchName, enquiryCount: branch.totalEnquiries,
      percentage: ratio(branch.totalEnquiries, totalEnquiries), coursePreferences: [...preferences.values()] };
  });
  const top = [...performance].sort((a, b) => decimal(b.totalRevenue).comparedTo(a.totalRevenue)
    || b.conversionRate - a.conversionRate || a.branchName.localeCompare(b.branchName) || a.branchId.localeCompare(b.branchId))[0];
  return {
    performance, enquiryDistribution, totalBranches: branches.length,
    topPerformingBranch: top && (decimal(top.totalRevenue).greaterThan(0) || top.totalAdmissions > 0) ? top.branchName : 'None',
    topPerformingBranchId: top && (decimal(top.totalRevenue).greaterThan(0) || top.totalAdmissions > 0) ? top.branchId : null,
    summary: {
      totalEnquiries, newEnquiries: performance.reduce((sum, branch) => sum + branch.newEnquiries, 0),
      totalSurveys, totalRevenue: moneyString(totalRevenue), conversionRate: ratio(totalSurveys, totalEnquiries),
    },
    filters: { dateRange: period, branchId, search: parsed.search || undefined },
  };
}
