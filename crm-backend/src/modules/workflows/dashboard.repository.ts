import { Prisma, type PrismaClient } from '@prisma/client';

export interface DashboardMetrics {
    totalEnquiries: number;
    newEnquiries: number;
    interestedLeads: number;
    enrolledEnquiries: number;
    totalCalls: number;
    recentCallLogs: number;
    overdueFollowUps: number;
    todayFollowUps: number;
}

export async function getDashboardMetrics(
    prisma: PrismaClient,
    userId?: string,
    userRole?: string,
    userBranch?: string,
    now = new Date(),
): Promise<DashboardMetrics> {
    const today = new Date(now);
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const sevenDaysAgo = new Date(now);
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

    let enquiryScope = Prisma.empty;
    if (userRole === 'telecaller' && userId) {
        enquiryScope = Prisma.sql`WHERE "assignedToUserId" = ${userId}`;
    } else if (userRole === 'executive' && userBranch) {
        enquiryScope = Prisma.sql`WHERE "branchId" = ${userBranch}`;
    }
    const activityScope = enquiryScope === Prisma.empty
        ? Prisma.empty
        : Prisma.sql`AND "enquiryId" IN (SELECT id FROM scoped_enquiries)`;

    // Each table is aggregated once; scope values remain bound SQL parameters.
    const [metrics] = await prisma.$queryRaw<DashboardMetrics[]>(Prisma.sql`
        WITH scoped_enquiries AS (
            SELECT id, status, "createdAt", "updatedAt" FROM "enquiry" ${enquiryScope}
        )
        SELECT * FROM (
            SELECT COUNT(*)::int AS "totalEnquiries",
                COUNT(*) FILTER (WHERE "createdAt" >= ${sevenDaysAgo})::int AS "newEnquiries",
                COUNT(*) FILTER (WHERE status = 'CONFIRMED')::int AS "interestedLeads",
                COUNT(*) FILTER (WHERE status = 'CONFIRMED' AND "updatedAt" >= ${sevenDaysAgo})::int AS "enrolledEnquiries"
            FROM scoped_enquiries
        ) enquiries
        CROSS JOIN (
            SELECT COUNT(*)::int AS "totalCalls",
                COUNT(*) FILTER (WHERE "createdAt" >= ${sevenDaysAgo})::int AS "recentCallLogs"
            FROM "call_log" WHERE TRUE ${activityScope}
        ) calls
        CROSS JOIN (
            SELECT COUNT(*) FILTER (WHERE "scheduledAt" < ${today})::int AS "overdueFollowUps",
                COUNT(*) FILTER (WHERE "scheduledAt" >= ${today} AND "scheduledAt" < ${tomorrow})::int AS "todayFollowUps"
            FROM "follow_up" WHERE status = 'PENDING' ${activityScope}
        ) follow_ups
    `);
    return metrics;
}
