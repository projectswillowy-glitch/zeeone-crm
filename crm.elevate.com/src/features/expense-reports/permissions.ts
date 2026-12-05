import { hasFeatureAccess, type UserPermissionContext } from '@/lib/permissions';

export function canViewExpenseAnalysis(user: UserPermissionContext): boolean {
  return hasFeatureAccess(user, 'reports') && hasFeatureAccess(user, 'expenses');
}
