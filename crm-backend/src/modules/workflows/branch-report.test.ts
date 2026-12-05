import assert from 'node:assert/strict';
import test from 'node:test';
import type { PrismaClient } from '@prisma/client';
import { getBranchAnalytics } from './branch-report.service.js';
import type { WorkflowUser } from './workflow-user.js';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import jwt from '@fastify/jwt';
import { workflowRoutes } from './workflow.routes.js';
import { errorHandler } from '../../middleware/error.middleware.js';

const from = new Date('2026-12-01T00:00:00+05:30');
const to = new Date('2026-12-02T00:00:00+05:30');
const end = new Date('2026-12-02T23:59:59.999+05:30');
const input = { dateRange: { from, to } };
const user = (role = 'admin', extra: object = {}) => ({ id: 'user-1', role, branch: 'north', permissions: ['reports'], ...extra } as WorkflowUser);
type Survey = { status: string; createdAt: Date; additionalNotes: string | null };
type BranchWhere = { id?: string; name?: { contains: string }; isActive?: boolean };
type LeadWhere = { branchId: { in: string[] }; createdAt: { lte: Date } };
type ReceiptWhere = { paymentDate: { gte: Date; lte: Date }; admission: { enquiry: { branchId: { in: string[] } } } };

function fixture() {
  const survey = (status = 'PENDING', stage = 'SURVEY_COMPLETED', date = from): Survey => ({
    status, createdAt: date, additionalNotes: JSON.stringify({ timelineStep: stage, surveyDate: date.toISOString() }),
  });
  const lead = (id: string, branchId: string, admissions: Survey[] = [], createdAt = new Date('2026-11-01')) => ({
    id, branchId, admissions, createdAt, preferredCourse: { id: 'capacity-1', name: '3 kW' },
  });
  const branches = [{ id: 'north', name: 'North, "Main"', isActive: true }, { id: 'south', name: 'South', isActive: true }, { id: 'closed', name: 'Closed', isActive: false }];
  const leads = [
    lead('old', 'north', [survey()]),
    lead('duplicate', 'north', [survey(), survey('COMPLETED', 'INSTALLED')], from),
    lead('draft', 'north', [survey('PENDING', 'DRAFT'), survey('CANCELLED')], from),
    lead('south-survey', 'south', [survey('PENDING', 'INSTALLED')]),
    ...Array.from({ length: 8 }, (_, index) => lead(`south-${index}`, 'south')),
    lead('future', 'north', [survey()], new Date('2026-12-03T00:00:00+05:30')),
  ];
  const receipt = (branchId: string, amountCollected: string, paymentDate: Date) => ({ amountCollected, paymentDate, admission: { enquiry: { branchId } } });
  const receipts = [receipt('north', '0.10', from), receipt('north', '0.20', end), receipt('south', '10.10', from),
    receipt('north', '999.00', new Date('2026-11-30T23:59:59+05:30')), receipt('north', '999.00', new Date('2026-12-03T00:00:00+05:30'))];
  let receiptQuery: ReceiptWhere | undefined;
  const prisma = {
    branch: { findMany: async ({ where }: { where: BranchWhere }) => branches.filter(branch => (!where.isActive || branch.isActive)
      && (!where.id || branch.id === where.id) && (!where.name || branch.name.toLowerCase().includes(where.name.contains.toLowerCase()))) },
    enquiry: { findMany: async ({ where }: { where: LeadWhere }) => leads.filter(row => where.branchId.in.includes(row.branchId) && row.createdAt <= where.createdAt.lte) },
    receipt: { findMany: async ({ where }: { where: ReceiptWhere }) => {
      receiptQuery = where;
      return receipts.filter(row => where.admission.enquiry.branchId.in.includes(row.admission.enquiry.branchId)
        && row.paymentDate >= where.paymentDate.gte && row.paymentDate <= where.paymentDate.lte);
    } },
  } as unknown as PrismaClient;
  return { prisma, leads, receipts, getReceiptQuery: () => receiptQuery };
}

test('collections include older leads, use exact decimal totals and include the full India end date', async () => {
  const { prisma, getReceiptQuery } = fixture();
  const report = await getBranchAnalytics(prisma, user(), input);
  assert.equal(report.performance[0].totalRevenue, '0.30');
  assert.equal(report.summary.totalRevenue, '10.40');
  assert.equal(report.performance[0].averageEnquiryValue, '0.10');
  assert.deepEqual(getReceiptQuery()!.paymentDate, { gte: from, lte: end });
  assert.deepEqual(Object.keys(getReceiptQuery()!.admission.enquiry), ['branchId']);
  assert.equal(report.topPerformingBranchId, 'south');
  assert.equal(report.totalBranches, 2);
});

test('distinct submitted survey conversions exclude drafts/cancellations/future leads and use weighted totals', async () => {
  const { prisma } = fixture();
  const report = await getBranchAnalytics(prisma, user(), input);
  assert.equal(report.performance[0].totalAdmissions, 2);
  assert.equal(report.performance[0].conversionRate, 66.7);
  assert.equal(report.performance[0].activeStudents, 2);
  assert.equal(report.performance[1].activeStudents, 0);
  assert.equal(report.summary.totalEnquiries, 12);
  assert.equal(report.summary.newEnquiries, 2);
  assert.equal(report.summary.totalSurveys, 3);
  assert.equal(report.summary.conversionRate, 25);
  assert.equal(report.enquiryDistribution[0].percentage, 25);
  assert.equal(report.enquiryDistribution[1].percentage, 75);
});

test('four-decimal receipt amounts reconcile between branch totals and the overall total', async () => {
  const { prisma, receipts } = fixture();
  receipts.push({ amountCollected: '1.0005', paymentDate: from, admission: { enquiry: { branchId: 'north' } } });
  receipts.push({ amountCollected: '1.0005', paymentDate: from, admission: { enquiry: { branchId: 'south' } } });
  const report = await getBranchAnalytics(prisma, user(), input);
  assert.equal(report.performance[0].totalRevenue, '1.3005');
  assert.equal(report.performance[1].totalRevenue, '11.1005');
  assert.equal(report.summary.totalRevenue, '12.401');
});

test('branch search no longer filters customer names and clearing search restores results', async () => {
  const { prisma } = fixture();
  const searched = await getBranchAnalytics(prisma, user(), { ...input, search: ' NORTH ' });
  assert.equal(searched.performance.length, 1);
  assert.equal(searched.summary.totalEnquiries, 3);
  assert.equal(searched.summary.totalRevenue, '0.30');
  assert.equal((await getBranchAnalytics(prisma, user(), { ...input, search: '' })).performance.length, 2);
  const empty = await getBranchAnalytics(prisma, user(), { ...input, search: 'Missing branch' });
  assert.equal(empty.topPerformingBranch, 'None');
  assert.equal(empty.summary.totalRevenue, '0.00');
  assert.deepEqual(empty.performance, []);
});

test('manager/executive scope is enforced in backend queries and cannot be overridden', async () => {
  const { prisma } = fixture();
  for (const role of ['manager', 'branch manager', 'executive']) {
    const report = await getBranchAnalytics(prisma, user(role), input);
    assert.deepEqual(report.performance.map(branch => branch.branchId), ['north']);
    assert.equal(report.summary.totalRevenue, '0.30');
    await assert.rejects(getBranchAnalytics(prisma, user(role), { ...input, branchId: 'south' }), /only view your branch/);
    await assert.rejects(getBranchAnalytics(prisma, user(role, { branch: null }), input), /branch is required/);
  }
  await assert.rejects(getBranchAnalytics(prisma, user('telecaller'), input), /Branch reporting access/);
  await assert.rejects(getBranchAnalytics(prisma, user('custom', { permissions: [] }), input), /Branch reporting access/);
});

test('invalid dates are rejected and legacy completed surveys use creation dates', async () => {
  const { prisma, leads } = fixture();
  await assert.rejects(getBranchAnalytics(prisma, user(), { dateRange: { from: 'invalid', to } }));
  await assert.rejects(getBranchAnalytics(prisma, user(), { dateRange: { from: '2026-12-05', to } }), /Start date/);
  leads[2].admissions.push({ status: 'COMPLETED', additionalNotes: null, createdAt: end });
  assert.equal((await getBranchAnalytics(prisma, user(), input)).performance[0].totalAdmissions, 3);
});

test('authenticated branch report endpoints share real calculations and reject cross-branch access', async t => {
  const { prisma } = fixture();
  const app = Fastify();
  t.after(() => app.close());
  Object.assign(prisma, { user: { findUnique: async () => ({ ...user('manager'), email: 'manager@example.com', name: 'Manager', userRole: null, isActive: true }) } });
  app.decorate('prisma', prisma);
  await app.register(cookie);
  await app.register(jwt, { secret: 'branch-report-test-secret' });
  app.setErrorHandler(errorHandler);
  await app.register(workflowRoutes, { prefix: '/api/v1/workflows' });
  await app.ready();
  const headers = { authorization: `Bearer ${app.jwt.sign({ id: 'user-1', name: 'Manager', email: 'manager@example.com', role: 'manager', branch: 'north' })}` };
  for (const action of ['getBranchReport', 'getBranchPerformanceReport', 'getBranchAdmissionStats']) {
    const response = await app.inject({ method: 'POST', url: `/api/v1/workflows/report-actions/${action}`, headers, payload: { input } });
    assert.equal(response.statusCode, 200, response.body);
    const data = response.json();
    const rows = Array.isArray(data) ? data : data.performance;
    assert.equal(rows.length, 1);
    assert.equal(rows[0].totalRevenue, '0.30');
    const denied = await app.inject({ method: 'POST', url: `/api/v1/workflows/report-actions/${action}`, headers, payload: { input: { ...input, branchId: 'south' } } });
    assert.equal(denied.statusCode, 403);
  }
});
