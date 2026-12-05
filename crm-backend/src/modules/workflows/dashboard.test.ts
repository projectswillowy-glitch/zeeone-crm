import assert from 'node:assert/strict';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { Prisma, type PrismaClient } from '@prisma/client';
import { getDashboardMetrics } from './dashboard.repository.js';
import { createDashboardService } from './dashboard.service.js';
import { cacheService } from './support/lib/cache/cache-service.js';
import { invalidateDashboardCache } from './support/lib/cache/cache-invalidation.js';
import type { WorkflowUser } from './workflow-user.js';

test('dashboard aggregates preserve totals, boundaries, and authenticated scopes in PostgreSQL', async t => {
    const db = await PGlite.create();
    t.after(() => db.close());
    const now = new Date(2026, 11, 4, 12);
    const today = new Date(2026, 11, 4);
    const tomorrow = new Date(2026, 11, 5);
    const week = new Date(now);
    week.setDate(week.getDate() - 7);
    const old = new Date(week.getTime() - 1);
    await db.exec(`
        CREATE TABLE enquiry (id TEXT PRIMARY KEY, status TEXT, "assignedToUserId" TEXT,
            "branchId" TEXT, "createdAt" TIMESTAMP, "updatedAt" TIMESTAMP);
        CREATE TABLE call_log (id TEXT PRIMARY KEY, "enquiryId" TEXT, "createdAt" TIMESTAMP);
        CREATE TABLE follow_up (id TEXT PRIMARY KEY, "enquiryId" TEXT, status TEXT, "scheduledAt" TIMESTAMP);
    `);
    for (const [id, assignee, branch, status, created, updated] of [
        ['a', 'caller-a', 'north', 'NEW', now, now],
        ['b', 'caller-a', 'north', 'CONFIRMED', old, now],
        ['c', 'caller-b', 'north', 'CONFIRMED', week, week],
        ['d', 'caller-c', 'south', 'CONFIRMED', old, old],
        ['e', null, 'north', 'NEW', old, old],
        ['f', 'caller-a', 'north', 'CONFIRMED', old, old],
    ]) {
        await db.query('INSERT INTO enquiry VALUES ($1, $2, $3, $4, $5, $6)', [id, status, assignee, branch, created, updated]);
    }
    for (const [id, enquiry, created] of [
        ['1', 'a', old], ['2', 'b', week], ['3', 'c', now], ['4', 'd', now], ['5', null, now],
    ]) {
        await db.query('INSERT INTO call_log VALUES ($1, $2, $3)', [id, enquiry, created]);
    }
    for (const [id, enquiry, status, scheduled] of [
        ['1', 'a', 'PENDING', new Date(today.getTime() - 1)],
        ['2', 'b', 'PENDING', today],
        ['3', 'c', 'PENDING', new Date(tomorrow.getTime() - 1)],
        ['4', 'd', 'PENDING', old],
        ['5', 'a', 'PENDING', tomorrow],
        ['6', 'a', 'COMPLETED', old],
        ['7', null, 'PENDING', today],
    ]) {
        await db.query('INSERT INTO follow_up VALUES ($1, $2, $3, $4)', [id, enquiry, status, scheduled]);
    }
    let lastQuery: Prisma.Sql;
    const prisma = {
        $queryRaw: async (query: Prisma.Sql) => {
            lastQuery = query;
            return (await db.query(query.text, query.values)).rows;
        },
    } as unknown as PrismaClient;
    const base = { totalEnquiries: 0, newEnquiries: 0, interestedLeads: 0, enrolledEnquiries: 0,
        totalCalls: 0, recentCallLogs: 0, overdueFollowUps: 0, todayFollowUps: 0 };

    await t.test('admin includes all records, including activities without an enquiry', async () => {
        assert.deepEqual(await getDashboardMetrics(prisma, 'admin', 'admin', undefined, now), {
            totalEnquiries: 6, newEnquiries: 2, interestedLeads: 4, enrolledEnquiries: 2,
            totalCalls: 5, recentCallLogs: 4, overdueFollowUps: 2, todayFollowUps: 3,
        });
    });
    await t.test('telecaller counts only assigned enquiries and their activities', async () => {
        assert.deepEqual(await getDashboardMetrics(prisma, 'caller-a', 'telecaller', 'south', now), {
            totalEnquiries: 3, newEnquiries: 1, interestedLeads: 2, enrolledEnquiries: 1,
            totalCalls: 2, recentCallLogs: 1, overdueFollowUps: 1, todayFollowUps: 1,
        });
    });
    await t.test('executive counts only their branch', async () => {
        assert.deepEqual(await getDashboardMetrics(prisma, 'executive', 'executive', 'north', now), {
            totalEnquiries: 5, newEnquiries: 2, interestedLeads: 3, enrolledEnquiries: 2,
            totalCalls: 3, recentCallLogs: 2, overdueFollowUps: 1, todayFollowUps: 2,
        });
    });
    await t.test('empty scopes return zero and SQL metacharacters remain bound values', async () => {
        assert.deepEqual(await getDashboardMetrics(prisma, "caller' OR TRUE --", 'telecaller', undefined, now), base);
        assert.ok(!lastQuery.text.includes("caller' OR TRUE --"));
        assert.ok(lastQuery.values.includes("caller' OR TRUE --"));
        assert.deepEqual(await getDashboardMetrics(prisma, 'executive', 'executive', 'empty', now), base);
    });
    await t.test('query plans scan each source table once for global and scoped metrics', async () => {
        for (const role of ['admin', 'telecaller']) {
            await getDashboardMetrics(prisma, 'caller-a', role, undefined, now);
            const result = await db.query(`EXPLAIN (FORMAT JSON) ${lastQuery.text}`, lastQuery.values);
            const scans: Record<string, number> = {};
            const visit = (node: unknown) => {
                if (!node || typeof node !== 'object') return;
                const relation = (node as Record<string, unknown>)['Relation Name'];
                if (typeof relation === 'string') scans[relation] = (scans[relation] || 0) + 1;
                Object.values(node).forEach(visit);
            };
            visit(result.rows);
            assert.deepEqual(scans, { enquiry: 1, call_log: 1, follow_up: 1 });
        }
    });
});

test('dashboard cache reuses successful loads, isolates scopes, and invalidates on mutation', async t => {
    await cacheService.clear();
    t.after(() => cacheService.clear());
    let queries = 0;
    const prisma = { $queryRaw: async () => {
        queries++;
        return [{ totalEnquiries: 10, newEnquiries: 2, interestedLeads: 5, enrolledEnquiries: 1,
            totalCalls: 20, recentCallLogs: 3, overdueFollowUps: 2, todayFollowUps: 4 }];
    } } as unknown as PrismaClient;
    const service = createDashboardService(prisma, {} as WorkflowUser);
    const [first, concurrent] = await Promise.all([
        service.getDashboardData('a', 'telecaller'), service.getDashboardData('a', 'telecaller'),
    ]);
    assert.equal(queries, 1);
    assert.deepEqual(first, concurrent);
    assert.equal(first.stats.pendingFollowUps, 6);
    assert.equal(first.performanceMetrics.interestRate, 50);
    assert.equal(first.performanceMetrics.conversionRate, 10);
    await service.getDashboardData('a', 'telecaller');
    assert.equal(queries, 1);
    await service.getDashboardData('b', 'telecaller');
    await service.getDashboardData('boss', 'executive', 'north');
    await service.getDashboardData('boss', 'executive', 'south');
    assert.equal(queries, 4);
    await invalidateDashboardCache();
    await service.getDashboardData('a', 'telecaller');
    assert.equal(queries, 5);
});

test('a failed dashboard load does not cache fallback zeroes', async t => {
    await cacheService.clear();
    t.after(() => cacheService.clear());
    let fail = true;
    const prisma = { $queryRaw: async () => {
        if (fail) throw new Error('Simulated database failure');
        return [{ totalEnquiries: 7, newEnquiries: 0, interestedLeads: 0, enrolledEnquiries: 0,
            totalCalls: 0, recentCallLogs: 0, overdueFollowUps: 0, todayFollowUps: 0 }];
    } } as unknown as PrismaClient;
    const service = createDashboardService(prisma, {} as WorkflowUser);
    assert.equal((await service.getDashboardData('a', 'telecaller')).stats.totalEnquiries, 0);
    fail = false;
    assert.equal((await service.getDashboardData('a', 'telecaller')).stats.totalEnquiries, 7);
});
