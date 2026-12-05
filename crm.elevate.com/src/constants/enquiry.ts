import { EnquiryStatus, FollowUpStatus, FeasibilityStatus } from '@/types/enquiry';

export const ENQUIRY_STATUS_OPTIONS = [
  { value: EnquiryStatus.NEW, label: 'New', color: 'blue' },
  { value: EnquiryStatus.CONTACTED, label: 'Contacted', color: 'yellow' },
  { value: EnquiryStatus.CONFIRMED, label: 'Confirmed', color: 'green' },
  { value: EnquiryStatus.NOT_INTERESTED, label: 'Not Interested', color: 'red' },
  { value: EnquiryStatus.NOT_ATTENDING, label: 'Not Attending', color: 'gray' },
  { value: EnquiryStatus.FOLLOW_UP, label: 'Follow Up', color: 'orange' },
  { value: EnquiryStatus.DROPPED, label: 'Dropped', color: 'gray' },
  { value: EnquiryStatus.INVALID, label: 'Invalid', color: 'red' },
  { value: EnquiryStatus.COMPLETED, label: 'Completed', color: 'green' },
] as const;

export const FOLLOW_UP_STATUS_OPTIONS = [
  { value: FollowUpStatus.PENDING, label: 'Pending', color: 'yellow' },
  { value: FollowUpStatus.COMPLETED, label: 'Completed', color: 'green' },
  { value: FollowUpStatus.CANCELLED, label: 'Cancelled', color: 'red' },
  { value: FollowUpStatus.RESCHEDULED, label: 'Rescheduled', color: 'blue' },
] as const;

export const CALL_OUTCOME_OPTIONS = [
  { value: 'ANSWERED', label: 'Answered', color: 'green' },
  { value: 'NOT_ANSWERED', label: 'Not Answered', color: 'red' },
  { value: 'BUSY', label: 'Busy', color: 'yellow' },
  { value: 'SWITCHED_OFF', label: 'Switched Off', color: 'gray' },
  { value: 'INVALID_NUMBER', label: 'Invalid Number', color: 'red' },
] as const;

export const FEASIBILITY_STATUS_OPTIONS = [
  { value: FeasibilityStatus.FEASIBILITY_PAID, label: 'Feasibility Paid' },
  { value: FeasibilityStatus.DOCUMENTS_COLLECTED, label: 'Documents Collected' },
  { value: FeasibilityStatus.MNRE_REGISTRATION, label: 'MNRE Registration' },
  { value: FeasibilityStatus.LOAN_PROCESSING, label: 'Loan Processing' },
  { value: FeasibilityStatus.INSTALLATION, label: 'Installation' },
  { value: FeasibilityStatus.RF_PAID, label: 'RF Paid' },
  { value: FeasibilityStatus.COMPLETION_CERTIFICATE, label: 'Completion Certificate' },
] as const;
