import { hasFeatureAccess, type UserPermissionContext } from '@/lib/permissions';
import type { FinancialReportKind } from './types';

export function canViewFinancialReport(user: UserPermissionContext, kind: FinancialReportKind): boolean {
  return hasFeatureAccess(user, 'reports') && hasFeatureAccess(user, kind === 'pending-payment' ? 'projects' : 'invoices');
}
