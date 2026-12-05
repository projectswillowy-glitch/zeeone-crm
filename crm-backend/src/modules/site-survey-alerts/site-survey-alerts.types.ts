export interface SurveyAlertResult {
  notified: number;
  resolved: number;
  skipped: boolean;
}

export interface SurveyAlertEnquiry {
  id: string;
  candidateName: string;
  status: string;
  assignedToUserId: string | null;
  branchId: string | null;
  completedAt: Date | null;
  surveyDueAt: Date | null;
  admissions: Array<{ status: string; additionalNotes: string | null }>;
  surveyAlerts: Array<{
    id: string;
    userId: string;
    surveyAlertCycle: Date | null;
  }>;
}
