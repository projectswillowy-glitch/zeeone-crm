import assert from 'node:assert/strict';
import test from 'node:test';
import type { Prisma, PrismaClient } from '@prisma/client';
import { SiteSurveyAlertRepository } from './site-survey-alerts.repository.js';
import { SiteSurveyAlertService } from './site-survey-alerts.service.js';
import type { SurveyAlertEnquiry } from './site-survey-alerts.types.js';

interface SavedAlert {
  id: string;
  userId: string;
  surveyEnquiryId: string;
  surveyAlertCycle: Date;
  resolvedAt: Date | null;
  isRead: boolean;
}

function fixture() {
  const completedAt = new Date('2026-12-01T10:00:00Z');
  const dueAt = new Date('2026-12-04T10:00:00Z');
  const enquiry: SurveyAlertEnquiry = {
    id: 'lead', candidateName: 'Example', status: 'COMPLETED',
    assignedToUserId: 'employee', branchId: 'branch-a',
    completedAt, surveyDueAt: dueAt, admissions: [], surveyAlerts: [],
  };
  const alerts: SavedAlert[] = [];
  const state = {
    now: dueAt,
    locked: false,
    users: [
      { id: 'employee', role: 'telecaller', branch: 'branch-a' },
      { id: 'manager', role: 'branch manager', branch: 'branch-a' },
      { id: 'admin', role: 'admin', branch: null },
      { id: 'other-manager', role: 'manager', branch: 'branch-b' },
      { id: 'other-employee', role: 'telecaller', branch: 'branch-a' },
    ],
  };
  const transaction = {
    notification: {
      async findUnique(query: Prisma.NotificationFindUniqueArgs) {
        const key = query.where.surveyEnquiryId_surveyAlertCycle_userId!;
        return alerts.find(alert => alert.userId === key.userId &&
          alert.surveyAlertCycle.getTime() === new Date(key.surveyAlertCycle).getTime()) || null;
      },
      async create(query: { data: SavedAlert }) {
        const alert = { ...query.data, id: `alert-${alerts.length}`, resolvedAt: null, isRead: false };
        alerts.push(alert);
        return alert;
      },
      async update(query: { where: { id: string }; data: Partial<SavedAlert> }) {
        const alert = alerts.find(item => item.id === query.where.id)!;
        Object.assign(alert, query.data);
        return alert;
      },
      async updateMany(query: { where: { id: string }; data: Partial<SavedAlert> }) {
        const alert = alerts.find(item => item.id === query.where.id && !item.resolvedAt);
        if (!alert) {
          return { count: 0 };
        }
        Object.assign(alert, query.data);
        return { count: 1 };
      },
    },
  } as unknown as Prisma.TransactionClient;
  const databaseRepository = new SiteSurveyAlertRepository({} as PrismaClient);
  const repository = {
    async getDatabaseTime() { return state.now; },
    async findEnquiryIds(_now: Date, afterId?: string) {
      if (afterId) {
        return [];
      }
      return [{ id: enquiry.id }];
    },
    async transaction(work: (tx: Prisma.TransactionClient) => Promise<unknown>) {
      return work(transaction);
    },
    async lockEnquiry() { return !state.locked; },
    async getEnquiry() {
      return { ...enquiry, surveyAlerts: alerts.filter(alert => !alert.resolvedAt) };
    },
    async findActiveUsers() { return state.users; },
    saveAlert: databaseRepository.saveAlert.bind(databaseRepository),
    resolveAlert: databaseRepository.resolveAlert.bind(databaseRepository),
  } as unknown as SiteSurveyAlertRepository;
  const service = new SiteSurveyAlertService(repository);
  return { service, state, enquiry, alerts };
}

test('worker waits for 72 hours and notifies the assignee, branch manager and admin', async () => {
  const f = fixture();
  f.state.now = new Date('2026-12-04T09:59:59.999Z');
  assert.equal((await f.service.processAlerts()).notified, 0);
  f.state.now = new Date('2026-12-04T10:00:00Z');
  assert.equal((await f.service.processAlerts()).notified, 3);
  assert.deepEqual(f.alerts.map(alert => alert.userId), ['employee', 'manager', 'admin']);
});

test('repeated checks do not resend notifications or reset their read state', async () => {
  const f = fixture();
  await f.service.processAlerts();
  f.alerts[0].isRead = true;
  assert.equal((await f.service.processAlerts()).notified, 0);
  assert.equal(f.alerts.length, 3);
  assert.equal(f.alerts[0].isRead, true);
});

test('one enquiry can be checked without running the full queue', async () => {
  const f = fixture();
  const result = await f.service.processAlerts('lead');
  assert.equal(result.notified, 3);
  assert.deepEqual(f.alerts.map(alert => alert.userId), ['employee', 'manager', 'admin']);
});

test('submitted surveys resolve alerts; cancelled surveys reactivate the same alerts', async () => {
  const f = fixture();
  await f.service.processAlerts();
  f.enquiry.admissions = [{ status: 'PENDING', additionalNotes: '{"timelineStep":"SURVEY_COMPLETED"}' }];
  assert.equal((await f.service.processAlerts()).resolved, 3);
  assert.ok(f.alerts.every(alert => alert.resolvedAt && alert.isRead));
  f.enquiry.admissions[0].status = 'CANCELLED';
  assert.equal((await f.service.processAlerts()).notified, 3);
  assert.equal(f.alerts.length, 3);
  assert.ok(f.alerts.every(alert => !alert.resolvedAt && !alert.isRead));
});

test('reassignment resolves the old employee alert and notifies the current employee', async () => {
  const f = fixture();
  await f.service.processAlerts();
  f.enquiry.assignedToUserId = 'other-employee';
  const result = await f.service.processAlerts();
  assert.equal(result.resolved, 1);
  assert.equal(result.notified, 1);
  assert.ok(f.alerts.find(alert => alert.userId === 'employee')?.resolvedAt);
  assert.equal(f.alerts.find(alert => alert.userId === 'other-employee')?.resolvedAt, null);
});

test('leaving Completed resolves alerts and a new completion cycle creates new alerts', async () => {
  const f = fixture();
  await f.service.processAlerts();
  f.enquiry.status = 'FOLLOW_UP';
  assert.equal((await f.service.processAlerts()).resolved, 3);
  f.enquiry.status = 'COMPLETED';
  f.enquiry.completedAt = new Date('2026-12-02T10:00:00Z');
  f.enquiry.surveyDueAt = new Date('2026-12-05T10:00:00Z');
  f.state.now = new Date('2026-12-05T10:00:00Z');
  assert.equal((await f.service.processAlerts()).notified, 3);
  assert.equal(f.alerts.length, 6);
});

test('a manager who is also the assignee receives only one notification', async () => {
  const f = fixture();
  f.enquiry.assignedToUserId = 'manager';
  assert.equal((await f.service.processAlerts()).notified, 2);
});

test('missing branches do not select unrelated managers', async () => {
  const f = fixture();
  f.enquiry.branchId = null;
  assert.equal((await f.service.processAlerts()).notified, 2);
  assert.equal(f.alerts[0].userId, 'employee');
});

test('admins receive alerts across branches, including uppercase admin roles', async () => {
  const f = fixture();
  f.state.users.push({ id: 'admin-other-branch', role: 'ADMIN', branch: 'branch-b' });
  assert.equal((await f.service.processAlerts()).notified, 4);
  assert.ok(f.alerts.some(alert => alert.userId === 'admin-other-branch'));
  assert.ok(!f.alerts.some(alert => alert.userId === 'other-manager'));
});

test('admins receive alerts even when the enquiry has no branch or assigned employee', async () => {
  const f = fixture();
  f.enquiry.branchId = null;
  f.enquiry.assignedToUserId = null;
  assert.equal((await f.service.processAlerts()).notified, 1);
  assert.equal(f.alerts[0].userId, 'admin');
});

test('an admin who is also assigned the enquiry receives only one alert', async () => {
  const f = fixture();
  f.enquiry.assignedToUserId = 'admin';
  assert.equal((await f.service.processAlerts()).notified, 2);
  assert.equal(f.alerts.filter(alert => alert.userId === 'admin').length, 1);
});

test('locked enquiries are skipped without creating notifications', async () => {
  const f = fixture();
  f.state.locked = true;
  assert.deepEqual(await f.service.processAlerts(), { notified: 0, resolved: 0, skipped: true });
  assert.equal(f.alerts.length, 0);
});

test('repository limits each page and scopes recipients to active users', async () => {
  const reads: unknown[] = [];
  const prisma = {
    enquiry: { async findMany(query: unknown) { reads.push(query); return []; } },
  } as unknown as PrismaClient;
  const transaction = {
    user: { async findMany(query: unknown) { reads.push(query); return []; } },
  } as unknown as Prisma.TransactionClient;
  const repository = new SiteSurveyAlertRepository(prisma);
  await repository.findEnquiryIds(new Date('2026-12-04T10:00:00Z'), 'previous-id');
  await repository.findActiveUsers(transaction, fixture().enquiry);
  assert.deepEqual(reads[0], {
    where: {
      id: { gt: 'previous-id' },
      OR: [
        { status: 'COMPLETED', surveyDueAt: { lte: new Date('2026-12-04T10:00:00Z') } },
        { surveyAlerts: { some: { resolvedAt: null } } },
      ],
    },
    select: { id: true },
    orderBy: { id: 'asc' },
    take: 100,
  });
  assert.deepEqual(reads[1], {
    where: {
      isActive: true,
      AND: [
        { OR: [{ banned: false }, { banned: null }] },
        { OR: [{ role: { equals: 'admin', mode: 'insensitive' } }, { id: 'employee' }, { branch: 'branch-a' }] },
      ],
    },
    select: { id: true, role: true, branch: true },
  });
});
