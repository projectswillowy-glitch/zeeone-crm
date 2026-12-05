import type { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { ForbiddenError } from '../../errors/app-error.js';
import { isSiteSurveyDone } from '../site-survey-alerts/site-survey.js';
import { hasFeatureAccess } from './support/lib/permissions.js';
import type { WorkflowUser } from './workflow-user.js';
import type { CSVExportData, TelecallerReport } from './support/types/reports.js';

const schema = z.object({
  dateRange: z.object({ from: z.coerce.date(), to: z.coerce.date() }).optional(),
  branchId: z.string().optional(),
  userId: z.string().optional(),
  courseId: z.string().optional(),
  status: z.enum(['NEW', 'CONTACTED', 'CONFIRMED', 'NOT_INTERESTED', 'NOT_ATTENDING', 'FOLLOW_UP', 'DROPPED', 'INVALID', 'COMPLETED']).optional(),
  search: z.string().trim().optional(),
  sortBy: z.enum(['name', 'enquiries', 'conversion']).default('conversion'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

// Reports use India calendar days regardless of the backend host timezone.
function dayStart(date: Date): Date {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const value = (type: string) => parts.find(part => part.type === type)!.value;
  return new Date(`${value('year')}-${value('month')}-${value('day')}T00:00:00+05:30`);
}

const round = (value: number) => Math.round(value * 10) / 10;

function surveyDate(survey: { additionalNotes: string | null; createdAt: Date }): Date {
  try {
    const value: unknown = JSON.parse(survey.additionalNotes || '{}').surveyDate;
    const date = typeof value === 'string' ? new Date(value) : null;
    if (date && Number.isFinite(date.getTime())) return date;
  } catch { /* Legacy records use their creation date. */ }
  return survey.createdAt;
}

export async function getTelecallerReport(prisma: PrismaClient, user: WorkflowUser, input: unknown): Promise<TelecallerReport> {
  if (!hasFeatureAccess(user, 'reports')) throw new ForbiddenError('Reports access required');
  const parsed = schema.parse(input ?? {});
  const to = new Date(dayStart(parsed.dateRange?.to ?? new Date()).getTime() + 86400000 - 1);
  const from = parsed.dateRange ? dayStart(parsed.dateRange.from) : new Date(dayStart(to).getTime() - 29 * 86400000);
  if (from > to) throw new z.ZodError([{ code: 'custom', path: ['dateRange'], message: 'Start date must be on or before end date' }]);
  const dateFilter = { gte: from, lte: to };
  const role = (user.role || '').toLowerCase().trim();
  const branchScoped = ['executive', 'manager', 'branch manager'].includes(role);
  if (branchScoped && !user.branch) throw new ForbiddenError('A branch is required to view this report');
  if (branchScoped && parsed.branchId && parsed.branchId !== 'all' && parsed.branchId !== user.branch) {
    throw new ForbiddenError('You can only view your branch');
  }
  const branchId = branchScoped ? user.branch! : parsed.branchId === 'all' ? undefined : parsed.branchId;
  const userId = role === 'telecaller' ? user.id : parsed.userId;
  const filters = { ...parsed, dateRange: { from, to }, branchId, userId };
  const enquiryWhere: Prisma.EnquiryWhereInput = {
    createdAt: { lte: to },
    ...(branchId ? { branchId } : {}),
    ...(parsed.courseId ? { preferredCourseId: parsed.courseId } : {}),
    ...(parsed.status ? { status: parsed.status } : {}),
  };
  const [branches, callers] = await Promise.all([
    prisma.branch.findMany({
      where: { isActive: true, ...(branchScoped ? { id: branchId } : {}) },
      select: { id: true, name: true }, orderBy: { name: 'asc' },
    }),
    prisma.user.findMany({
      where: {
        role: 'telecaller', ...(userId ? { id: userId } : {}),
        ...(branchId ? { branch: branchId } : {}),
        ...(parsed.search ? { name: { contains: parsed.search, mode: 'insensitive' } } : {}),
      },
      select: { id: true, name: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }],
    }),
  ]);
  const ids = callers.map(caller => caller.id);
  const [enquiries, calls, followUps] = ids.length ? await Promise.all([
    prisma.enquiry.findMany({
      where: { ...enquiryWhere, assignedToUserId: { in: ids } },
      select: {
        id: true, assignedToUserId: true, createdAt: true, status: true,
        admissions: { select: { status: true, additionalNotes: true, createdAt: true } },
        callLogs: {
          where: { createdByUserId: { in: ids }, callDate: { lte: to } },
          select: { createdByUserId: true, callDate: true }, orderBy: { callDate: 'asc' },
        },
      },
    }),
    prisma.callLog.findMany({
      where: { createdByUserId: { in: ids }, callDate: dateFilter, enquiry: enquiryWhere },
      select: { createdByUserId: true, duration: true },
    }),
    prisma.followUp.findMany({
      where: { createdByUserId: { in: ids }, scheduledAt: dateFilter, enquiry: enquiryWhere },
      select: { createdByUserId: true, status: true, updatedAt: true },
    }),
  ]) : [[], [], []];
  const performance = callers.map(caller => {
    const leads = enquiries.filter(enquiry => enquiry.assignedToUserId === caller.id);
    const ownCalls = calls.filter(call => call.createdByUserId === caller.id);
    const ownFollowUps = followUps.filter(followUp => followUp.createdByUserId === caller.id);
    const conversions = leads.filter(lead => lead.admissions.some(survey => {
      const submitted = surveyDate(survey);
      return isSiteSurveyDone(survey) && submitted >= from && submitted <= to;
    })).length;
    const responseHours: number[] = [];
    for (const lead of leads) {
      const firstCall = lead.callLogs.find(call => call.createdByUserId === caller.id && call.callDate >= lead.createdAt);
      if (firstCall) responseHours.push((firstCall.callDate.getTime() - lead.createdAt.getTime()) / 3600000);
    }
    return {
      telecallerId: caller.id, telecallerName: caller.name || 'Unknown', totalEnquiries: leads.length,
      callsMade: ownCalls.length, conversions,
      conversionRate: leads.length ? round(conversions / leads.length * 100) : 0,
      averageCallDuration: ownCalls.length ? round(ownCalls.reduce((sum, call) => sum + Math.max(0, call.duration || 0), 0) / ownCalls.length / 60) : 0,
      followUpCompletion: ownFollowUps.length ? round(ownFollowUps.filter(item => item.status === 'COMPLETED' && item.updatedAt <= to).length / ownFollowUps.length * 100) : 0,
      responseTime: responseHours.length ? round(responseHours.reduce((sum, hours) => sum + hours, 0) / responseHours.length) : null,
      uncontactedEnquiries: leads.length - responseHours.length,
      period: { from, to },
    };
  });
  performance.sort((a, b) => {
    const comparison = parsed.sortBy === 'name' ? a.telecallerName.localeCompare(b.telecallerName)
      : parsed.sortBy === 'enquiries' ? a.totalEnquiries - b.totalEnquiries : a.conversionRate - b.conversionRate;
    return (parsed.sortOrder === 'asc' ? comparison : -comparison) || a.telecallerName.localeCompare(b.telecallerName) || a.telecallerId.localeCompare(b.telecallerId);
  });
  const enquiryStats = performance.map(caller => {
    const leads = enquiries.filter(enquiry => enquiry.assignedToUserId === caller.telecallerId);
    const counts = new Map<string, number>();
    for (const lead of leads) counts.set(lead.status, (counts.get(lead.status) || 0) + 1);
    return {
      telecallerId: caller.telecallerId, telecallerName: caller.telecallerName,
      newEnquiries: counts.get('NEW') || 0, contactedEnquiries: counts.get('CONTACTED') || 0,
      interestedEnquiries: counts.get('CONFIRMED') || 0, enrolledEnquiries: caller.conversions,
      droppedEnquiries: counts.get('DROPPED') || 0,
      statusDistribution: [...counts].map(([status, count]) => ({
        status: status.replaceAll('_', ' '), count, percentage: leads.length ? round(count / leads.length * 100) : 0, color: '#3b82f6',
      })),
    };
  });
  const top = [...performance].sort((a, b) => b.conversionRate - a.conversionRate || b.conversions - a.conversions || a.telecallerName.localeCompare(b.telecallerName))[0];
  return { performance, enquiryStats, branches, totalTelecallers: callers.length, topPerformer: top?.conversions ? top.telecallerName : 'None', filters };
}

export async function exportTelecallerCSV(prisma: PrismaClient, user: WorkflowUser, input: unknown): Promise<CSVExportData> {
  const report = await getTelecallerReport(prisma, user, input);
  return {
    filename: `telecaller-report-${new Date(report.filters.dateRange!.from.getTime() + 19800000).toISOString().slice(0, 10)}.csv`,
    headers: ['Telecaller Name', 'Assigned Leads', 'Calls Made', 'Site Survey Conversions', 'Conversion Rate (%)', 'Average Call Duration (min)', 'Follow-up Completion (%)', 'First Response (hrs)', 'Uncontacted Leads'],
    rows: report.performance.map(caller => [
      caller.telecallerName, caller.totalEnquiries, caller.callsMade, caller.conversions, caller.conversionRate,
      caller.averageCallDuration, caller.followUpCompletion, caller.responseTime ?? '', caller.uncontactedEnquiries,
    ].map(String)),
  };
}
