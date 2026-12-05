import type { Prisma, PrismaClient } from '@prisma/client';
import type { SurveyAlertEnquiry, SurveyAlertResult } from './site-survey-alerts.types.js';

export class SiteSurveyAlertRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async getDatabaseTime(): Promise<Date> {
    const rows = await this.prisma.$queryRaw<Array<{ now: Date }>>`
      SELECT timezone('UTC', clock_timestamp()) AS now
    `;
    return rows[0].now;
  }

  async findEnquiryIds(checkTime: Date, afterId?: string): Promise<Array<{ id: string }>> {
    return this.prisma.enquiry.findMany({
      where: {
        id: afterId ? { gt: afterId } : undefined,
        OR: [
          { status: 'COMPLETED', surveyDueAt: { lte: checkTime } },
          { surveyAlerts: { some: { resolvedAt: null } } },
        ],
      },
      select: { id: true },
      orderBy: { id: 'asc' },
      take: 100,
    });
  }

  async transaction(
    work: (transaction: Prisma.TransactionClient) => Promise<SurveyAlertResult>,
  ): Promise<SurveyAlertResult> {
    return this.prisma.$transaction(work, { maxWait: 10_000, timeout: 30_000 });
  }

  async lockEnquiry(transaction: Prisma.TransactionClient, id: string): Promise<boolean> {
    // Skip in-flight edits and other workers. The next scheduled run retries them.
    const rows = await transaction.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM enquiry WHERE id = ${id} FOR UPDATE SKIP LOCKED
    `;
    return rows.length > 0;
  }

  async getEnquiry(transaction: Prisma.TransactionClient, id: string): Promise<SurveyAlertEnquiry | null> {
    return transaction.enquiry.findUnique({
      where: { id },
      select: {
        id: true,
        candidateName: true,
        status: true,
        assignedToUserId: true,
        branchId: true,
        completedAt: true,
        surveyDueAt: true,
        admissions: { select: { status: true, additionalNotes: true } },
        surveyAlerts: {
          where: { resolvedAt: null },
          select: { id: true, userId: true, surveyAlertCycle: true },
        },
      },
    });
  }

  async findActiveUsers(
    transaction: Prisma.TransactionClient,
    enquiry: SurveyAlertEnquiry,
  ): Promise<Array<{ id: string; role: string | null; branch: string | null }>> {
    const possibleRecipients: Prisma.UserWhereInput[] = [
      { role: { equals: 'admin', mode: 'insensitive' } },
    ];
    if (enquiry.assignedToUserId) {
      possibleRecipients.push({ id: enquiry.assignedToUserId });
    }
    if (enquiry.branchId) {
      possibleRecipients.push({ branch: enquiry.branchId });
    }
    return transaction.user.findMany({
      where: {
        isActive: true,
        AND: [
          { OR: [{ banned: false }, { banned: null }] },
          { OR: possibleRecipients },
        ],
      },
      select: { id: true, role: true, branch: true },
    });
  }

  async resolveAlert(transaction: Prisma.TransactionClient, id: string, now: Date): Promise<number> {
    const result = await transaction.notification.updateMany({
      where: { id, resolvedAt: null },
      data: { resolvedAt: now, isRead: true },
    });
    return result.count;
  }

  async saveAlert(
    transaction: Prisma.TransactionClient,
    enquiry: SurveyAlertEnquiry,
    completedAt: Date,
    userId: string,
    now: Date,
  ): Promise<boolean> {
    const existing = await transaction.notification.findUnique({
      where: {
        surveyEnquiryId_surveyAlertCycle_userId: {
          surveyEnquiryId: enquiry.id,
          surveyAlertCycle: completedAt,
          userId,
        },
      },
      select: { id: true, resolvedAt: true },
    });
    if (existing && !existing.resolvedAt) {
      return false;
    }
    const message = `No completed site survey has been recorded for ${enquiry.candidateName} within 3 days of enquiry completion.`;
    if (existing) {
      await transaction.notification.update({
        where: { id: existing.id },
        data: { resolvedAt: null, isRead: false, createdAt: now, message },
      });
    } else {
      await transaction.notification.create({
        data: {
          userId,
          title: 'Site survey overdue',
          message,
          type: 'GENERAL',
          link: `/enquiries/${enquiry.id}`,
          surveyEnquiryId: enquiry.id,
          surveyAlertCycle: completedAt,
          createdAt: now,
        },
      });
    }
    return true;
  }
}
