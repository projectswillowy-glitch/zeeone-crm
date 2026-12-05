export type SurveyStage = 'SURVEY_PENDING' | 'SURVEY_COMPLETED' | 'DOCUMENTS_VERIFIED' | 'MATERIAL_DISPATCHED' | 'INSTALLATION_IN_PROGRESS' | 'INSTALLED' | 'CANCELLED';
export type SurveyPaymentStatus = 'fully_paid' | 'partially_paid' | 'overdue' | 'pending';
export type SurveyDocumentStatus = 'pending' | 'uploaded' | 'verified';

export interface SiteSurveyReportFilters {
  from: string;
  to: string;
  dateBasis: 'survey' | 'payment';
  search?: string;
  branchId?: string;
  userId?: string;
  capacityId?: string;
  stage?: SurveyStage;
  documentStatus?: SurveyDocumentStatus;
  paymentStatus?: SurveyPaymentStatus;
}

export interface SiteSurveyReportRow {
  id: string;
  surveyNumber: string;
  customerName: string;
  phone: string;
  address: string;
  branchId: string | null;
  branchName: string;
  assignedToId: string | null;
  assignedToName: string;
  capacityId: string;
  capacityName: string;
  surveyDate: string;
  dateInferred: boolean;
  stage: SurveyStage;
  documentStatus: SurveyDocumentStatus;
  uploadedDocuments: number;
  expectedDocuments: number;
  missingDocuments: string[];
  grossValue: string;
  netValue: string;
  discount: string;
  paidAmount: string;
  collectedInPeriod: string;
  outstandingAmount: string;
  creditAmount: string;
  nextDueDate: string | null;
  paymentStatus: SurveyPaymentStatus;
  payments: { receiptNumber: string; amount: string; paymentDate: string; paymentMode: string; inPeriod: boolean }[];
}

export interface SiteSurveyReport {
  filters: SiteSurveyReportFilters;
  rows: SiteSurveyReportRow[];
  options: {
    branches: { id: string; name: string }[];
    staff: { id: string; name: string }[];
    capacities: { id: string; name: string }[];
  };
  summary: {
    totalSurveys: number;
    documentsPending: number;
    installationInProgress: number;
    installed: number;
    cancelled: number;
    collectedInPeriod: string;
    totalPaid: string;
    outstanding: string;
    overdue: string;
  };
  stageCounts: { stage: SurveyStage; count: number }[];
  csv: { filename: string; headers: string[]; rows: string[][] };
}
