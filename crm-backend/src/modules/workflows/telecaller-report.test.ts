import assert from 'node:assert/strict';
import test from 'node:test';
import type { PrismaClient } from '@prisma/client';
import type { WorkflowUser } from './workflow-user.js';
import { exportTelecallerCSV, getTelecallerReport } from './telecaller-report.service.js';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import jwt from '@fastify/jwt';
import { workflowRoutes } from './workflow.routes.js';
import { errorHandler } from '../../middleware/error.middleware.js';

const date = (value: string) => new Date(value);
const range = { from: date('2026-12-01T00:00:00+05:30'), to: date('2026-12-02T00:00:00+05:30') };
const end = date('2026-12-02T23:59:59.999+05:30');
const user = (role = 'admin', extra: object = {}) => ({ id: 'a', role, branch: 'north', permissions: role === 'admin' ? ['*'] : ['reports'], ...extra } as WorkflowUser);

function fixture() {
  const callers = [{ id: 'a', name: 'Alice, "A"', role: 'telecaller', branch: 'north' }, { id: 'b', name: 'Bob', role: 'telecaller', branch: 'south' }];
  const calls = [
    { enquiryId: 'old', createdByUserId: 'a', callDate: date('2026-12-01T08:00:00+05:30'), duration: 120 },
    { enquiryId: 'old', createdByUserId: 'b', callDate: date('2026-12-01T09:00:00+05:30'), duration: 600 },
    { enquiryId: 'old', createdByUserId: 'a', callDate: end, duration: 60 },
    { enquiryId: 'old', createdByUserId: 'a', callDate: date('2026-12-03T00:00:00+05:30'), duration: 900 },
    { enquiryId: 'old', createdByUserId: 'a', callDate: date('2026-11-01T10:00:00+05:30'), duration: 60 },
  ];
  const survey = (status: string, stage: string, submitted = '2026-12-01T10:00:00+05:30') => ({
    status, additionalNotes: JSON.stringify({ timelineStep: stage, surveyDate: submitted }), createdAt: date(submitted),
  });
  const leads = [
    { id: 'old', branchId: 'north', assignedToUserId: 'a', status: 'COMPLETED', createdAt: date('2026-11-01T08:00:00+05:30'),
      admissions: [survey('PENDING', 'SURVEY_COMPLETED'), survey('COMPLETED', 'INSTALLED')] },
    { id: 'untouched', branchId: 'north', assignedToUserId: 'a', status: 'NEW', createdAt: date('2026-12-01T08:00:00+05:30'),
      admissions: [survey('CANCELLED', 'INSTALLED'), survey('PENDING', 'DRAFT')] },
    { id: 'south', branchId: 'south', assignedToUserId: 'b', status: 'CONTACTED', createdAt: date('2026-12-01T08:00:00+05:30'),
      admissions: [survey('COMPLETED', 'INSTALLED', '2026-11-01T10:00:00+05:30')] },
    { id: 'future', branchId: 'north', assignedToUserId: 'a', status: 'NEW', createdAt: date('2026-12-03T00:00:00+05:30'), admissions: [] },
  ];
  const followUps = [
    { enquiryId: 'old', createdByUserId: 'a', scheduledAt: date('2026-12-01T09:00:00+05:30'), status: 'COMPLETED', updatedAt: date('2026-12-01T10:00:00+05:30') },
    { enquiryId: 'old', createdByUserId: 'a', scheduledAt: end, status: 'PENDING', updatedAt: end },
    { enquiryId: 'old', createdByUserId: 'b', scheduledAt: end, status: 'COMPLETED', updatedAt: end },
    { enquiryId: 'old', createdByUserId: 'a', scheduledAt: date('2026-11-01'), status: 'COMPLETED', updatedAt: date('2026-11-01') },
  ];
  const queries: Record<string, any> = {};
  const inRange = (value: Date, filter: any) => (!filter?.gte || value >= filter.gte) && (!filter?.lte || value <= filter.lte);
  const matchesLead = (lead: typeof leads[number], where: any) => inRange(lead.createdAt, where.createdAt)
    && (!where.branchId || lead.branchId === where.branchId) && (!where.status || lead.status === where.status)
    && (!where.assignedToUserId || where.assignedToUserId.in.includes(lead.assignedToUserId));
  const prisma = {
    branch: { findMany: async ({ where }: any) => [{ id: 'north', name: 'North' }, { id: 'south', name: 'South' }].filter(branch => !where.id || branch.id === where.id) },
    user: { findMany: async ({ where }: any) => {
      queries.user = where;
      return callers.filter(caller => (!where.id || caller.id === where.id) && (!where.branch || caller.branch === where.branch)
        && (!where.name || caller.name.toLowerCase().includes(where.name.contains.toLowerCase())));
    } },
    enquiry: { findMany: async ({ where, select }: any) => {
      queries.enquiry = where;
      return leads.filter(lead => matchesLead(lead, where)).map(lead => ({ ...lead,
        callLogs: calls.filter(call => call.enquiryId === lead.id && select.callLogs.where.createdByUserId.in.includes(call.createdByUserId)
          && inRange(call.callDate, select.callLogs.where.callDate)).sort((a, b) => a.callDate.getTime() - b.callDate.getTime()),
      }));
    } },
    callLog: { findMany: async ({ where }: any) => {
      queries.calls = where;
      return calls.filter(call => where.createdByUserId.in.includes(call.createdByUserId) && inRange(call.callDate, where.callDate)
        && matchesLead(leads.find(lead => lead.id === call.enquiryId)!, where.enquiry));
    } },
    followUp: { findMany: async ({ where }: any) => followUps.filter(item => where.createdByUserId.in.includes(item.createdByUserId)
      && inRange(item.scheduledAt, where.scheduledAt) && matchesLead(leads.find(lead => lead.id === item.enquiryId)!, where.enquiry)) },
  } as unknown as PrismaClient;
  return { prisma, queries };
}

test('counts own period activity on older leads, full end day, distinct submitted surveys, and real response time', async () => {
  const { prisma, queries } = fixture();
  const report = await getTelecallerReport(prisma, user(), { dateRange: range });
  const alice = report.performance.find(row => row.telecallerId === 'a')!;
  assert.equal(alice.totalEnquiries, 2);
  assert.equal(alice.callsMade, 2);
  assert.equal(alice.averageCallDuration, 1.5);
  assert.equal(alice.conversions, 1); // Two surveys on the same lead count once.
  assert.equal(alice.conversionRate, 50);
  assert.equal(alice.followUpCompletion, 50);
  assert.equal(alice.responseTime, 2); // Earliest own call, not the later December call.
  assert.equal(alice.uncontactedEnquiries, 1);
  assert.equal(report.performance.find(row => row.telecallerId === 'b')!.callsMade, 1);
  assert.equal(report.performance.find(row => row.telecallerId === 'b')!.responseTime, null);
  assert.equal(report.performance.find(row => row.telecallerId === 'b')!.conversions, 0);
  assert.deepEqual(queries.calls.callDate, { gte: range.from, lte: end });
  assert.equal(report.enquiryStats[0].statusDistribution.reduce((sum, row) => sum + row.count, 0), 2);
});

test('branch and case-insensitive caller search apply to the report and clearing search restores rows', async () => {
  const { prisma, queries } = fixture();
  const report = await getTelecallerReport(prisma, user(), { dateRange: range, branchId: 'north', search: ' ALICE ' });
  assert.deepEqual(report.performance.map(row => row.telecallerId), ['a']);
  assert.equal(queries.enquiry.branchId, 'north');
  assert.equal(queries.user.name.contains, 'ALICE');
  assert.deepEqual(report.branches.map(branch => branch.id), ['north', 'south']);
  assert.equal((await getTelecallerReport(prisma, user(), { dateRange: range, search: '' })).totalTelecallers, 2);
  assert.equal((await getTelecallerReport(prisma, user(), { dateRange: range, search: 'no match' })).topPerformer, 'None');
});

test('telecallers cannot override their identity and managers cannot escape branch scope', async () => {
  const { prisma } = fixture();
  const own = await getTelecallerReport(prisma, user('telecaller'), { dateRange: range, userId: 'b' });
  assert.deepEqual(own.performance.map(row => row.telecallerId), ['a']);
  const managed = await getTelecallerReport(prisma, user('manager'), { dateRange: range });
  assert.deepEqual(managed.performance.map(row => row.telecallerId), ['a']);
  assert.deepEqual(managed.branches.map(branch => branch.id), ['north']);
  await assert.rejects(getTelecallerReport(prisma, user('manager'), { branchId: 'south' }), /only view your branch/);
  await assert.rejects(getTelecallerReport(prisma, user('manager', { branch: null }), {}), /branch is required/);
  await assert.rejects(getTelecallerReport(prisma, user('custom', { permissions: [] }), {}), /Reports access required/);
});

test('CSV uses identical filtered, sorted metrics and blanks for unavailable response time', async () => {
  const { prisma } = fixture();
  const filters = { dateRange: range, sortBy: 'name', sortOrder: 'desc' };
  const report = await getTelecallerReport(prisma, user(), filters);
  const csv = await exportTelecallerCSV(prisma, user(), filters);
  assert.deepEqual(csv.rows.map(row => row[0]), report.performance.map(row => row.telecallerName));
  assert.equal(csv.rows[0][7], '');
  assert.deepEqual(csv.rows[1].slice(1), ['2', '2', '1', '50', '1.5', '50', '2', '1']);
  assert.equal(csv.filename, 'telecaller-report-2026-12-01.csv');
  const scoped = await exportTelecallerCSV(prisma, user('telecaller'), { ...filters, userId: 'b' });
  assert.equal(scoped.rows.length, 1);
  assert.equal(scoped.rows[0][0], 'Alice, "A"');
});

test('rejects invalid dates and uses a visible inclusive default of 30 India calendar days', async () => {
  const { prisma } = fixture();
  await assert.rejects(getTelecallerReport(prisma, user(), { dateRange: { from: 'invalid', to: '2026-12-01' } }));
  await assert.rejects(getTelecallerReport(prisma, user(), { dateRange: { from: '2026-12-05', to: '2026-12-01' } }), /Start date/);
  const report = await getTelecallerReport(prisma, user(), {});
  assert.equal(report.filters.dateRange!.to.getTime() - report.filters.dateRange!.from.getTime() + 1, 30 * 86400000);
});

test('authenticated report and export routes serialize the same own-user metrics and reject branch escape', async t => {
  const { prisma } = fixture();
  let current = user('telecaller');
  Object.assign(prisma.user, { findUnique: async () => ({ ...current, email: 'caller@example.com', userRole: null, isActive: true, banned: false }) });
  const app = Fastify();
  t.after(() => app.close());
  app.decorate('prisma', prisma);
  await app.register(cookie);
  await app.register(jwt, { secret: 'telecaller-report-test-secret' });
  app.setErrorHandler(errorHandler);
  await app.register(workflowRoutes, { prefix: '/api/v1/workflows' });
  await app.ready();
  const headers = { authorization: `Bearer ${app.jwt.sign({ id: 'a', email: 'caller@example.com', name: 'Alice', role: 'telecaller', branch: 'north' })}` };
  const payload = { input: { dateRange: range, userId: 'b' } };
  const report = await app.inject({ method: 'POST', url: '/api/v1/workflows/report-actions/getTelecallerPerformanceReport', headers, payload });
  assert.equal(report.statusCode, 200, report.body);
  assert.deepEqual(report.json().performance.map((row: { telecallerId: string }) => row.telecallerId), ['a']);
  assert.equal(report.json().performance[0].averageCallDuration, 1.5);
  const csv = await app.inject({ method: 'POST', url: '/api/v1/workflows/report-actions/exportTelecallerReportCSV', headers, payload });
  assert.equal(csv.statusCode, 200, csv.body);
  assert.equal(csv.json().rows[0][5], String(report.json().performance[0].averageCallDuration));
  assert.equal(csv.json().rows.length, 1);
  current = user('manager');
  const forbidden = await app.inject({ method: 'POST', url: '/api/v1/workflows/report-actions/exportTelecallerReportCSV', headers, payload: { input: { branchId: 'south' } } });
  assert.equal(forbidden.statusCode, 403);
});
