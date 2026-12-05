import type { PrismaClient } from '@prisma/client';
import type { WorkflowUser } from './workflow-user.js';
import { withPrismaRetry } from './database-retry.js';
import { getDashboardMetrics } from './dashboard.repository.js';
import { DashboardData } from './support/types/dashboard.js';
import { cacheService } from './support/lib/cache/cache-service.js';
import { CACHE_KEYS, CACHE_TTL } from './support/lib/cache/cache-keys.js';
export function createDashboardService(prisma: PrismaClient, _currentUser: WorkflowUser) {
    async function getDashboardData(userId?: string, userRole?: string, userBranch?: string): Promise<DashboardData> {
        // Determine isolated cache scope
        let scope = 'admin';
        if (userRole === 'telecaller' && userId) {
            scope = `telecaller:${userId}`;
        }
        else if (userRole === 'executive' && userBranch) {
            scope = `executive:${userBranch}`;
        }
        const cacheKey = CACHE_KEYS.dashboardSummary(scope);
        try {
            return await cacheService.getOrSet(cacheKey, CACHE_TTL.DASHBOARD, async () => {
                const metrics = await withPrismaRetry(
                    () => getDashboardMetrics(prisma, userId, userRole, userBranch), 2, 400,
                );
                const { totalEnquiries, newEnquiries: newEnquiriesCount, interestedLeads, enrolledEnquiries, totalCalls, recentCallLogs, overdueFollowUps, todayFollowUps, } = metrics;
                // Calculate performance metrics
                const interestRate = totalEnquiries > 0 ? (interestedLeads / totalEnquiries) * 100 : 0;
                const conversionRate = totalEnquiries > 0 ? (enrolledEnquiries / totalEnquiries) * 100 : 0;
                return {
                    stats: {
                        totalEnquiries,
                        newEnquiries: newEnquiriesCount,
                        pendingFollowUps: overdueFollowUps + todayFollowUps,
                        totalCalls,
                    },
                    followUpStats: {
                        overdueCount: overdueFollowUps,
                        todayCount: todayFollowUps,
                        interestedLeadsCount: interestedLeads,
                    },
                    recentActivity: {
                        newEnquiries: {
                            count: newEnquiriesCount,
                            description: `${newEnquiriesCount} new leads`,
                        },
                        callsMade: {
                            count: recentCallLogs,
                            description: `${recentCallLogs} calls completed`,
                        },
                        enrollments: {
                            count: enrolledEnquiries,
                            description: `${enrolledEnquiries} successful conversions`,
                        },
                    },
                    performanceMetrics: {
                        totalEnquiries,
                        interestRate: Math.round(interestRate),
                        conversionRate: Math.round(conversionRate),
                        totalCalls,
                    },
                };
            });
        }
        catch (error: unknown) {
            console.warn('[Dashboard] Transient DB connection notice, returning fallback metrics:', error instanceof Error ? error.message : error);
            return {
                stats: {
                    totalEnquiries: 0,
                    newEnquiries: 0,
                    pendingFollowUps: 0,
                    totalCalls: 0,
                },
                followUpStats: {
                    overdueCount: 0,
                    todayCount: 0,
                    interestedLeadsCount: 0,
                },
                recentActivity: {
                    newEnquiries: { count: 0, description: '0 new leads' },
                    callsMade: { count: 0, description: '0 calls completed' },
                    enrollments: { count: 0, description: '0 successful conversions' },
                },
                performanceMetrics: {
                    totalEnquiries: 0,
                    interestRate: 0,
                    conversionRate: 0,
                    totalCalls: 0,
                },
            };
        }
    }
    return { getDashboardData };
}
