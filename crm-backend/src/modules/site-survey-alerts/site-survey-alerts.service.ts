import type { Prisma } from '@prisma/client';
import { SiteSurveyAlertRepository } from './site-survey-alerts.repository.js';
import { isSiteSurveyDone } from './site-survey.js';
import type { SurveyAlertEnquiry, SurveyAlertResult } from './site-survey-alerts.types.js';

export class SiteSurveyAlertService {
  constructor(private readonly repository: SiteSurveyAlertRepository) {}

  async processAlerts(enquiryId?: string): Promise<SurveyAlertResult> {
    const now = await this.repository.getDatabaseTime();
    if (enquiryId) {
      return this.processEnquiry(enquiryId, now);
    }
    const result = { notified: 0, resolved: 0, skipped: false };
    let afterId: string | undefined;

    while (true) {
      const enquiries = await this.repository.findEnquiryIds(now, afterId);
      if (enquiries.length === 0) {
        return result;
      }
      for (const enquiry of enquiries) {
        const counts = await this.processEnquiry(enquiry.id, now);
        result.notified += counts.notified;
        result.resolved += counts.resolved;
        if (counts.skipped) {
          result.skipped = true;
        }
      }
      afterId = enquiries[enquiries.length - 1].id;
    }
  }

  private async processEnquiry(id: string, now: Date): Promise<SurveyAlertResult> {
    return this.repository.transaction(async transaction => {
      const counts = { notified: 0, resolved: 0, skipped: false };
      if (!await this.repository.lockEnquiry(transaction, id)) {
        counts.skipped = true;
        return counts;
      }
      const enquiry = await this.repository.getEnquiry(transaction, id);
      if (!enquiry) {
        return counts;
      }
      const recipientIds = await this.getRecipientIds(transaction, enquiry);
      const overdue = this.isSurveyOverdue(enquiry, now);
      counts.resolved = await this.resolveOldAlerts(transaction, enquiry, recipientIds, overdue, now);
      if (overdue && enquiry.completedAt) {
        for (const userId of recipientIds) {
          const saved = await this.repository.saveAlert(transaction, enquiry, enquiry.completedAt, userId, now);
          if (saved) {
            counts.notified++;
          }
        }
      }
      return counts;
    });
  }

  private isSurveyOverdue(enquiry: SurveyAlertEnquiry, now: Date): boolean {
    if (enquiry.status !== 'COMPLETED' || !enquiry.completedAt || !enquiry.surveyDueAt) {
      return false;
    }
    if (enquiry.surveyDueAt > now) {
      return false;
    }
    return !enquiry.admissions.some(isSiteSurveyDone);
  }

  private async getRecipientIds(
    transaction: Prisma.TransactionClient,
    enquiry: SurveyAlertEnquiry,
  ): Promise<string[]> {
    const users = await this.repository.findActiveUsers(transaction, enquiry);
    const recipientIds: string[] = [];
    for (const user of users) {
      const role = (user.role || '').trim().toLowerCase();
      const isAssignedEmployee = user.id === enquiry.assignedToUserId;
      const isAdmin = role === 'admin';
      const isManager = role === 'manager' || role === 'branch manager';
      const isSameBranch = Boolean(enquiry.branchId) && user.branch === enquiry.branchId;
      if (isAdmin || isAssignedEmployee || (isManager && isSameBranch)) {
        recipientIds.push(user.id);
      }
    }
    return recipientIds;
  }

  private async resolveOldAlerts(
    transaction: Prisma.TransactionClient,
    enquiry: SurveyAlertEnquiry,
    recipientIds: string[],
    overdue: boolean,
    now: Date,
  ): Promise<number> {
    let resolved = 0;
    for (const alert of enquiry.surveyAlerts) {
      const isCurrentCycle = alert.surveyAlertCycle?.getTime() === enquiry.completedAt?.getTime();
      const isCurrentRecipient = recipientIds.includes(alert.userId);
      if (!overdue || !isCurrentCycle || !isCurrentRecipient) {
        resolved += await this.repository.resolveAlert(transaction, alert.id, now);
      }
    }
    return resolved;
  }
}
