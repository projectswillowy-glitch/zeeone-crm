import { hasFeatureAccess, type UserPermissionContext } from '@/lib/permissions';

export function canViewBranchAnalytics(user: UserPermissionContext): boolean {
  return hasFeatureAccess(user, 'reports') && (user.role || '').toLowerCase().trim() !== 'telecaller';
}
