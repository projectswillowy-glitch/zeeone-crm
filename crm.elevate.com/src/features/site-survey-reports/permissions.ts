import { hasFeatureAccess, type UserPermissionContext } from '@/lib/permissions';

export function canViewSiteSurveyReports(user: UserPermissionContext): boolean {
  return hasFeatureAccess(user, 'reports') && hasFeatureAccess(user, 'projects');
}
