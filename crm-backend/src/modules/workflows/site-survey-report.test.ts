import assert from 'node:assert/strict';
import test from 'node:test';
import type { PrismaClient } from '@prisma/client';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import jwt from '@fastify/jwt';
import { getSiteSurveyReport, surveyStages } from './site-survey-report.service.js';
import { createReportActionsService } from './report-actions.service.js';
import { workflowRoutes } from './workflow.routes.js';
import { errorHandler } from '../../middleware/error.middleware.js';
import type { WorkflowUser } from './workflow-user.js';

const from = '2026-12-01';
const to = '2026-12-02';
const now = new Date('2026-12-03T10:00:00+05:30');
const input = { from, to };
const user = (role = 'admin', extra: object = {}) => ({ id: 'staff-a', role, branch: 'north', permissions: ['reports', 'projects'], ...extra } as WorkflowUser);
const documentKeys = ['aadhaar', 'panCard', 'bankPassbook', 'ksebBill', 'landTax', 'buildingTax', 'vendorAgreement', 'geoTag', 'feasibilityPaidReceipt'];
const note = (stage: string, extra: object = {}) => JSON.stringify({ timelineStep: stage, surveyDate: '2026-12-01T08:00:00+05:30', ...extra });
const receipt = (receiptNumber: string, amountCollected: string, paymentDate: string) => ({ receiptNumber, amountCollected, paymentDate: new Date(paymentDate), paymentMode: 'Bank Transfer' });

function record(id: string, status = 'PENDING', additionalNotes: string | null = note('SURVEY_COMPLETED')) {
  return {
    id, admissionNumber: `SUR-${id}`, candidateName: `Customer ${id}`, mobileNumber: '09876543210', address: `Site ${id}, Kerala`,
    status, additionalNotes, createdAt: new Date('2026-12-01T08:00:00+05:30'), balance: '600.00', agentCommission: '100.00',
    nextDueDate: new Date('2026-12-01T00:00:00+05:30') as Date | null, courseId: 'capacity-3',
    assignedToUserId: 'staff-a', assignedTo: { id: 'staff-a', name: 'Staff A' },
    createdBy: { branch: 'north' }, enquiry: { branchId: 'north' } as { branchId: string } | null,
    course: { id: 'capacity-3', name: '3 kW', courseFee: '999999.00' },
    receipts: [receipt('R-old', '300.00', '2026-11-29T09:00:00+05:30'), receipt('R-period', '100.00', '2026-12-02T23:59:59.999+05:30')],
  };
}
type RecordRow = ReturnType<typeof record>;
type Scope = { AND?: Scope[]; OR?: Scope[]; assignedToUserId?: string; enquiry?: { branchId: string }; enquiryId?: null; createdBy?: { branch: string }; createdAt?: { lte: Date } };

function fixture() {
  const paid = record('paid', 'PENDING', note('DOCUMENTS_VERIFIED', {
    residenceType: 'flat', documents: Object.fromEntries([...documentKeys, 'flatNoc', 'roofRights'].map(key => [key, `/private/${key}`])),
  }));
  paid.balance = '0.00'; paid.agentCommission = '0.00'; paid.receipts = [receipt('R-paid', '1000.00', '2026-12-01T10:00:00+05:30')];
  const south = record('south', 'COMPLETED', note('INSTALLED'));
  south.enquiry = { branchId: 'south' }; south.createdBy.branch = 'south'; south.assignedToUserId = 'staff-b'; south.assignedTo = { id: 'staff-b', name: 'Staff B' };
  const orphan = record('orphan'); orphan.enquiry = null; orphan.assignedToUserId = 'staff-b'; orphan.assignedTo = { id: 'staff-b', name: 'Staff B' };
  const old = record('older', 'PENDING', note('SURVEY_COMPLETED', { surveyDate: '2026-11-01T08:00:00+05:30' }));
  old.createdAt = new Date('2026-11-01'); old.nextDueDate = new Date('2026-12-03T00:00:00+05:30');
  const cancelled = record('cancelled', 'CANCELLED', note('INSTALLATION_IN_PROGRESS'));
  const pending = record('pending', 'CONFIRMED', '{bad json'); pending.receipts = []; pending.nextDueDate = new Date('2026-12-03T00:00:00+05:30');
  const records = [record('main'), paid, south, orphan, old, cancelled, pending];
  function matches(row: RecordRow, where: Scope): boolean {
    if (where.AND && !where.AND.every(item => matches(row, item))) return false;
    if (where.OR && !where.OR.some(item => matches(row, item))) return false;
    if (where.assignedToUserId && row.assignedToUserId !== where.assignedToUserId) return false;
    if (where.enquiry && row.enquiry?.branchId !== where.enquiry.branchId) return false;
    if ('enquiryId' in where && row.enquiry !== null) return false;
    if (where.createdBy && row.createdBy.branch !== where.createdBy.branch) return false;
    return !where.createdAt || row.createdAt <= where.createdAt.lte;
  }
  let lastWhere: Scope | undefined;
  const prisma = {
    admission: { findMany: async ({ where }: { where: Scope }) => { lastWhere = where; return records.filter(row => matches(row, where)); } },
    branch: { findMany: async () => [{ id: 'north', name: 'North' }, { id: 'south', name: 'South' }] },
  } as unknown as PrismaClient;
  return { prisma, records, lastWhere: () => lastWhere };
}

test('stage precedence follows survey workflow and does not treat paid CONFIRMED records as submitted surveys', async () => {
  const { prisma, records } = fixture();
  for (const stage of surveyStages.filter(stage => stage !== 'CANCELLED')) records.push(record(stage, 'PENDING', note(stage)));
  const report = await getSiteSurveyReport(prisma, user(), input, now);
  assert.equal(report.rows.find(row => row.id === 'cancelled')!.stage, 'CANCELLED');
  assert.equal(report.rows.find(row => row.id === 'pending')!.stage, 'SURVEY_PENDING');
  assert.equal(report.rows.find(row => row.id === 'south')!.stage, 'INSTALLED');
  assert.equal(report.stageCounts.reduce((sum, item) => sum + item.count, 0), report.rows.length);
  for (const stage of surveyStages) {
    const selected = await getSiteSurveyReport(prisma, user(), { ...input, stage }, now);
    assert.ok(selected.rows.length > 0);
    assert.ok(selected.rows.every(row => row.stage === stage));
  }
});

test('payments use stored balance, apply discount once, and classify partially paid overdue balances correctly', async () => {
  const { prisma } = fixture();
  const report = await getSiteSurveyReport(prisma, user(), { ...input, search: 'SUR-main' }, now);
  const row = report.rows[0];
  assert.equal(row.grossValue, '1100.00');
  assert.equal(row.netValue, '1000.00');
  assert.equal(row.discount, '100.00');
  assert.equal(row.paidAmount, '400.00');
  assert.equal(row.collectedInPeriod, '100.00');
  assert.equal(row.outstandingAmount, '600.00');
  assert.equal(row.paymentStatus, 'overdue');
  assert.equal(report.summary.overdue, '600.00');
  assert.equal(row.payments[0].paymentDate, '2026-11-29T03:30:00.000Z');
  assert.equal(report.csv.rows[0][14], row.grossValue);
  assert.ok(report.csv.rows[0].at(-1)!.includes('2026-12-02'));
});

test('document counts respect flat requirements without leaking document links', async () => {
  const { prisma, records } = fixture();
  records.push(record('uploaded', 'PENDING', note('SURVEY_COMPLETED', { documents: Object.fromEntries(documentKeys.map(key => [key, '/private/document'])) })));
  const report = await getSiteSurveyReport(prisma, user(), input, now);
  const flat = report.rows.find(row => row.id === 'paid')!;
  assert.equal(flat.expectedDocuments, 11); assert.equal(flat.uploadedDocuments, 11); assert.equal(flat.documentStatus, 'verified');
  assert.equal(report.rows.find(row => row.id === 'uploaded')!.documentStatus, 'uploaded');
  assert.equal(report.rows.find(row => row.id === 'main')!.missingDocuments.length, 9);
  assert.equal(JSON.stringify(report).includes('/private/'), false);
  assert.equal((await getSiteSurveyReport(prisma, user(), { ...input, documentStatus: 'uploaded' }, now)).rows.length, 1);
});

test('survey and payment dates are distinct, include the full end day, and handle missing due dates', async () => {
  const { prisma, records } = fixture();
  const surveyReport = await getSiteSurveyReport(prisma, user(), input, now);
  assert.equal(surveyReport.rows.some(row => row.id === 'older'), false);
  const payments = await getSiteSurveyReport(prisma, user(), { ...input, dateBasis: 'payment', search: 'SUR-older' }, now);
  assert.equal(payments.rows.length, 1);
  assert.equal(payments.rows[0].collectedInPeriod, '100.00');
  assert.equal(payments.rows[0].paymentStatus, 'partially_paid'); // Due today is not overdue.
  const main = records.find(row => row.id === 'main')!;
  main.receipts.push(receipt('R-future', '10.00', '2026-12-03T00:00:00+05:30'));
  const filtered = await getSiteSurveyReport(prisma, user(), { ...input, search: 'SUR-main' }, now);
  assert.equal(filtered.rows[0].collectedInPeriod, '100.00');
  assert.equal(filtered.rows[0].paidAmount, '410.00');
});

test('manager visibility includes orphan records in their branch; staff cannot override assignment scope', async () => {
  const { prisma, lastWhere } = fixture();
  const manager = await getSiteSurveyReport(prisma, user('manager'), input, now);
  assert.equal(manager.rows.some(row => row.id === 'south'), false);
  assert.equal(manager.rows.some(row => row.id === 'orphan'), true);
  assert.deepEqual(manager.options.branches.map(branch => branch.id), ['north']);
  assert.deepEqual((await getSiteSurveyReport(prisma, user('manager'), { ...input, branchId: 'south' }, now)).rows, []);
  assert.deepEqual((await getSiteSurveyReport(prisma, user('telecaller'), { ...input, userId: 'staff-b' }, now)).rows, []);
  assert.equal(lastWhere()!.AND![0].assignedToUserId, 'staff-a');
  const staff = await getSiteSurveyReport(prisma, user('telecaller'), input, now);
  assert.equal(staff.rows.some(row => row.assignedToId !== 'staff-a'), false);
  assert.deepEqual(staff.options.staff.map(person => person.id), ['staff-a']);
  await assert.rejects(getSiteSurveyReport(prisma, user('manager', { branch: null }), input, now), /branch is required/);
  await assert.rejects(getSiteSurveyReport(prisma, user('custom', { permissions: ['reports'] }), input, now), /Reports and Site Surveys/);
});

test('search, staff, capacity, document, payment and stage filters apply together and clearing restores rows', async () => {
  const { prisma } = fixture();
  const filters = { ...input, search: ' CUSTOMER MAIN ', userId: 'staff-a', capacityId: 'capacity-3', branchId: 'north', stage: 'SURVEY_COMPLETED', paymentStatus: 'overdue', documentStatus: 'pending' };
  const report = await getSiteSurveyReport(prisma, user(), filters, now);
  assert.deepEqual(report.rows.map(row => row.id), ['main']);
  assert.equal(report.csv.rows.length, 1);
  assert.equal((await getSiteSurveyReport(prisma, user(), { ...input, search: '09876543210' }, now)).rows.length > 1, true);
  assert.equal((await getSiteSurveyReport(prisma, user(), { ...filters, search: '', stage: undefined, paymentStatus: undefined, documentStatus: undefined }, now)).rows.length > 1, true);
  assert.deepEqual((await getSiteSurveyReport(prisma, user(), { ...input, search: 'no such survey' }, now)).rows, []);
});

test('credit balances are not negative outstanding and decimal precision is preserved', async () => {
  const { prisma, records } = fixture();
  const credit = record('credit'); credit.balance = '-20.0005'; credit.agentCommission = '0.00'; credit.receipts = [receipt('R-credit', '120.0005', '2026-12-01')]; records.push(credit);
  const report = await getSiteSurveyReport(prisma, user(), { ...input, search: 'SUR-credit' }, now);
  assert.equal(report.rows[0].creditAmount, '20.0005');
  assert.equal(report.rows[0].outstandingAmount, '0.00');
  assert.equal(report.rows[0].netValue, '100.00');
  assert.equal(report.rows[0].paymentStatus, 'fully_paid');
  assert.equal(report.summary.collectedInPeriod, '120.0005');
});

test('missing due dates do not invent overdue balances and fully paid rows are not overdue', async () => {
  const { prisma, records } = fixture();
  const noDue = record('no-due'); noDue.nextDueDate = null; records.push(noDue);
  const result = await getSiteSurveyReport(prisma, user(), { ...input, search: 'SUR-no-due' }, now);
  assert.equal(result.rows[0].nextDueDate, null);
  assert.equal(result.rows[0].paymentStatus, 'partially_paid');
  assert.equal(result.summary.overdue, '0.00');
  const paid = await getSiteSurveyReport(prisma, user(), { ...input, search: 'SUR-paid' }, now);
  assert.equal(paid.rows[0].paymentStatus, 'fully_paid');
  assert.equal(paid.summary.overdue, '0.00');
});

test('records entered after the period still appear under their actual survey or payment dates', async () => {
  const { prisma, records } = fixture();
  const later = record('posted-later', 'PENDING', note('SURVEY_COMPLETED', { surveyDate: '2026-12-02T09:00:00+05:30' }));
  later.createdAt = new Date('2026-12-03T09:00:00+05:30');
  later.receipts = [receipt('R-backdated', '100.00', '2026-12-02T10:00:00+05:30')];
  records.push(later);
  for (const dateBasis of ['survey', 'payment']) {
    const result = await getSiteSurveyReport(prisma, user(), { ...input, dateBasis, search: 'SUR-posted-later' }, now);
    assert.equal(result.rows.length, 1);
    assert.equal(result.rows[0].collectedInPeriod, '100.00');
  }
});

test('invalid filters fail explicitly and legacy report/export aliases use the same scoped calculations', async () => {
  const { prisma } = fixture();
  await assert.rejects(getSiteSurveyReport(prisma, user(), { from: '2026-02-30', to }, now));
  await assert.rejects(getSiteSurveyReport(prisma, user(), { from: '2026-12-05', to }, now), /Start date/);
  await assert.rejects(getSiteSurveyReport(prisma, user(), { ...input, stage: 'BOGUS' }, now));
  const service = createReportActionsService(prisma, user());
  const filters = { ...input, search: 'SUR-main', stage: 'SURVEY_COMPLETED' };
  const legacy = await service.getAdmissionPaymentReport(filters);
  const exported = await service.exportFinancialReportCSV({ reportType: 'admission-payment', filters });
  assert.deepEqual(exported, legacy.csv);
});

test('authenticated new and legacy endpoints both enforce assigned-record access', async t => {
  const { prisma } = fixture();
  Object.assign(prisma, { user: { findUnique: async () => ({ ...user('telecaller'), userRole: null, isActive: true, name: 'Staff A', email: 'staff@example.com' }) } });
  const app = Fastify(); t.after(() => app.close()); app.decorate('prisma', prisma);
  await app.register(cookie); await app.register(jwt, { secret: 'site-survey-report-test-secret' }); app.setErrorHandler(errorHandler);
  await app.register(workflowRoutes, { prefix: '/api/v1/workflows' }); await app.ready();
  const headers = { authorization: `Bearer ${app.jwt.sign({ id: 'staff-a', name: 'Staff A', email: 'staff@example.com', role: 'telecaller', branch: 'north' })}` };
  for (const action of ['getSiteSurveyReport', 'getAdmissionPaymentReport']) {
    const response = await app.inject({ method: 'POST', url: `/api/v1/workflows/report-actions/${action}`, headers, payload: { input } });
    assert.equal(response.statusCode, 200, response.body);
    assert.ok(response.json().rows.every((row: { assignedToId: string }) => row.assignedToId === 'staff-a'));
    assert.equal(JSON.stringify(response.json()).includes('/private/'), false);
  }
});
