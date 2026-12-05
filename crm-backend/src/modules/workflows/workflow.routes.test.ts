import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import jwt from '@fastify/jwt';
import type { PrismaClient } from '@prisma/client';
import { workflowRoutes } from './workflow.routes.js';
import { uiRoutes } from './ui.routes.js';
import { userRoutes } from '../users/user.routes.js';
import { errorHandler } from '../../middleware/error.middleware.js';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

async function fixture(role = 'admin', banned = false, surveyAssignee: string | null = 'user-1', savedDiscount = 0) {
  const app = Fastify();
  const calls: any[] = [];
  const user = { id: 'user-1', name: 'Test User', email: 'test@example.com', role, branch: 'branch-1', banned, password: 'private-hash', userRole: null };
  app.decorate('prisma', {
    user: { findUnique: async () => user, findMany: async () => [user] },
    branch: { findMany: async () => [{ id: 'branch-1', name: 'Main branch' }] },
    admission: {
      findMany: async (query: any) => { calls.push(query); return []; },
      count: async () => 0,
      findUnique: async ({ where }: { where: { id: string; assignedToUserId?: string } }) => {
        if (where.assignedToUserId && where.assignedToUserId !== surveyAssignee) return null;
        return { id: where.id, assignedToUserId: surveyAssignee, balance: 1000, agentCommission: savedDiscount };
      },
      update: async (query: unknown) => { calls.push(query); return { id: 'survey-1' }; },
    },
    notification: { updateMany: async (query: any) => { calls.push(query); return { count: 1 }; } },
    expense: { create: async (query: any) => { calls.push(query); return { id: 'expense-1', ...query.data }; } },
  } as unknown as PrismaClient);
  await app.register(cookie);
  await app.register(jwt, { secret: 'test-secret-for-migration', cookie: { cookieName: 'auth_token', signed: false } });
  app.setErrorHandler(errorHandler);
  await app.register(workflowRoutes, { prefix: '/api/v1/workflows' });
  await app.register(uiRoutes, { prefix: '/api/v1/ui' });
  await app.register(userRoutes, { prefix: '/api/v1/users' });
  await app.ready();
  const token = app.jwt.sign({ id: user.id, email: user.email, name: user.name, role: user.role, branch: user.branch });
  return { app, calls, headers: { authorization: `Bearer ${token}` } };
}

test('migrated endpoints require a verified token, including server page data', async t => {
  const { app } = await fixture();
  t.after(() => app.close());
  for (const [method, url] of [
    ['POST', '/api/v1/workflows/admission-actions/getAdmissions'],
    ['POST', '/api/v1/workflows/auth/getAllUsers'],
    ['POST', '/api/v1/workflows/service-actions/listServiceBilling'],
    ['POST', '/api/v1/workflows/proposal-proposal-actions/getProposals'],
    ['GET', '/api/v1/ui/sidebar-counts'],
  ] as const) {
    for (const headers of [{}, { authorization: 'Bearer forged-token' }, { cookie: 'user=%7B%22id%22%3A%22user-1%22%7D' }]) {
      const response = await app.inject({ method, url, headers, ...(method === 'POST' ? { payload: {} } : {}) });
      assert.equal(response.statusCode, 401, url);
    }
  }
});

test('banned users cannot call migrated endpoints', async t => {
  const { app, headers } = await fixture('admin', true);
  t.after(() => app.close());
  const response = await app.inject({ method: 'POST', url: '/api/v1/workflows/auth/getAllUsers', headers, payload: {} });
  assert.equal(response.statusCode, 401);
});

test('user administration and master-data mutations remain protected on the backend', async t => {
  const { app, headers } = await fixture('telecaller');
  t.after(() => app.close());
  for (const url of ['/api/v1/workflows/auth/createUserAction', '/api/v1/workflows/data-management/deleteBranch']) {
    const response = await app.inject({ method: 'POST', url, headers, payload: { input: {} } });
    assert.equal(response.statusCode, 403);
  }
});

test('report access is denied by Fastify without the reports feature', async t => {
  const { app, headers } = await fixture('custom');
  t.after(() => app.close());
  const response = await app.inject({ method: 'POST', url: '/api/v1/workflows/report-actions/getTelecallerPerformanceReport', headers, payload: { input: {} } });
  assert.equal(response.statusCode, 403);
});

test('API responses exclude stored passwords even in relation data', async t => {
  const { app, headers } = await fixture();
  t.after(() => app.close());
  const response = await app.inject({ method: 'POST', url: '/api/v1/workflows/auth/getAllUsers', headers, payload: {} });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json()[0].name, 'Test User');
  assert.equal(response.json()[0].password, undefined);
  assert.equal(response.body.includes('private-hash'), false);
});

test('lookup actions accept the no-argument UI call and validate mutation input', async t => {
  const { app, headers } = await fixture();
  t.after(() => app.close());
  const branches = await app.inject({ method: 'POST', url: '/api/v1/workflows/enquiry-action/getBranches', headers, payload: {} });
  assert.equal(branches.statusCode, 200);
  assert.equal(branches.json().data[0].id, 'branch-1');
  const invalid = await app.inject({ method: 'POST', url: '/api/v1/workflows/admission-actions/createAdmission', headers, payload: { input: { candidateName: 'Incomplete' } } });
  assert.equal(invalid.statusCode, 400);
});

test('notifications are scoped to the authenticated user', async t => {
  const { app, headers, calls } = await fixture('telecaller');
  t.after(() => app.close());
  const response = await app.inject({ method: 'POST', url: '/api/v1/workflows/notification/markAllAsRead', headers, payload: { userId: 'another-user' } });
  assert.equal(response.statusCode, 200);
  assert.equal(calls[0].where.userId, 'user-1');
});

test('authorized survey editors can save, retain and clear the agent discount', async t => {
  for (const role of ['admin', 'telecaller']) {
    for (const discount of [100, 150, 0]) {
      const { app, headers, calls } = await fixture(role, false, 'user-1', 100);
      t.after(() => app.close());
      const response = await app.inject({
        method: 'POST', url: '/api/v1/workflows/admission-actions/updateAdmission', headers,
        payload: { input: { id: 'survey-1', agentName: 'Agent', agentCommission: discount } },
      });
      assert.equal(response.statusCode, 200, `${role}: ${discount}`);
      assert.equal(calls[0].data.agentCommission.toString(), String(discount));
      assert.equal(calls[0].data.agentName, 'Agent');
      assert.equal(calls[0].data.balance.toString(), String(1100 - discount));
    }
  }
});

test('telecallers cannot change discounts on another employee\'s survey', async t => {
  const { app, headers, calls } = await fixture('telecaller', false, 'another-user');
  t.after(() => app.close());
  const response = await app.inject({
    method: 'POST', url: '/api/v1/workflows/admission-actions/updateAdmission', headers,
    payload: { input: { id: 'survey-1', agentCommission: 100 } },
  });
  assert.equal(response.statusCode, 403);
  assert.equal(calls.length, 0);
});

for (const operation of ['updateAdmission', 'deleteAdmission']) {
  test(`telecallers can ${operation} only for their assigned site surveys`, async t => {
    for (const assignee of ['user-1', 'another-user', null]) {
      const { app, headers, calls } = await fixture('telecaller', false, assignee);
      t.after(() => app.close());
      const response = await app.inject({
        method: 'POST', url: `/api/v1/workflows/admission-actions/${operation}`, headers,
        payload: { input: { id: 'survey-1', candidateName: 'Updated customer', assignedToUserId: 'user-1' } },
      });
      assert.equal(response.statusCode, assignee === 'user-1' ? 200 : 403);
      if (assignee === 'user-1') {
        assert.deepEqual(calls[0].where, { id: 'survey-1', assignedToUserId: 'user-1' });
        assert.equal(calls[0].data.assignedToUserId, undefined);
        if (operation === 'deleteAdmission') assert.equal(calls[0].data.status, 'CANCELLED');
      } else {
        assert.equal(calls.length, 0);
      }
    }
  });

  test(`admin access and other staff restrictions remain unchanged for ${operation}`, async t => {
    for (const role of ['admin', 'manager', 'executive']) {
      const { app, headers, calls } = await fixture(role, false, 'another-user');
      t.after(() => app.close());
      const response = await app.inject({
        method: 'POST', url: `/api/v1/workflows/admission-actions/${operation}`, headers,
        payload: { input: { id: 'survey-1', candidateName: 'Updated customer' } },
      });
      assert.equal(response.statusCode, role === 'admin' ? 200 : 403);
      if (role === 'admin') assert.deepEqual(calls[0].where, { id: 'survey-1' });
      else assert.equal(calls.length, 0);
    }
  });
}

test('the self-service password route exists and rejects incomplete input', async t => {
  const { app, headers } = await fixture('telecaller');
  t.after(() => app.close());
  const response = await app.inject({ method: 'POST', url: '/api/v1/users/change-password', headers, payload: {} });
  assert.equal(response.statusCode, 400);
});

test('expense dates sent as JSON are validated and converted before database writes', async t => {
  const { app, headers, calls } = await fixture();
  t.after(() => app.close());
  const response = await app.inject({ method: 'POST', url: '/api/v1/workflows/expense-actions/createExpenseAction', headers,
    payload: { input: { title: 'Travel', amount: 100, category: 'TRAVEL', expenseDate: '2026-10-30T00:00:00.000Z' } } });
  assert.equal(response.statusCode, 200, response.body);
  assert.ok(calls[0].data.expenseDate instanceof Date);
});

test('every migrated frontend action calls an endpoint registered in Fastify', async t => {
  const { app } = await fixture();
  t.after(() => app.close());
  const sourceRoot = fileURLToPath(new URL('../../../../crm.elevate.com/src/', import.meta.url));
  function files(folder: string): string[] {
    return readdirSync(folder, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? files(path.join(folder, entry.name)) : [path.join(folder, entry.name)]);
  }
  const endpoints = new Set<string>();
  for (const file of [...files(path.join(sourceRoot, 'server/actions')), ...files(path.join(sourceRoot, 'lib/actions'))]) {
    for (const match of readFileSync(file, 'utf8').matchAll(/['"](\/workflows\/[^'"]+)['"]/g)) endpoints.add(match[1]);
  }
  assert.ok(endpoints.size > 100);
  for (const endpoint of endpoints) assert.equal(app.hasRoute({ method: 'POST', url: '/api/v1' + endpoint }), true, endpoint);
});

test('enquiry import routes queue an owned batch and reject invalid or unowned requests', async t => {
  const { app, headers } = await fixture();
  t.after(() => app.close());

  const job = {
    id: 'job-1', status: 'UPLOADING', totalRows: 1, totalBatches: 1, savedRows: 0, error: null,
  };
  type Batch = { number: number; digest: string; rows: { candidateName: string; phone: string }[] };
  const batches = new Map<number, Batch>();
  let insertedRows = 0;
  const transaction = {
    $queryRaw: async (query: TemplateStringsArray, id: string, userId: string) => {
      if (query.join('').includes('SKIP LOCKED')) return job.status === 'QUEUED' ? [{ id }] : [];
      return id === job.id && userId === 'user-1' ? [{ id }] : [];
    },
    enquiry: {
      createMany: async ({ data }: { data: Batch['rows'] }) => {
        insertedRows += data.length;
        return { count: data.length };
      },
    },
    enquiryImportJob: {
      findUniqueOrThrow: async () => job,
      update: async ({ data }: { data: Partial<typeof job> }) => Object.assign(job, data),
    },
    enquiryImportBatch: {
      findUnique: async ({ where }: { where: { jobId_number: { number: number } } }) =>
        batches.get(where.jobId_number.number) ?? null,
      create: async ({ data }: { data: Batch }) => {
        batches.set(data.number, data);
      },
      findFirstOrThrow: async () => batches.get(1),
      update: async () => undefined,
      aggregate: async () => ({ _count: batches.size, _sum: { rowCount: batches.size } }),
    },
  };
  Object.assign(app.prisma, {
    $transaction: async (callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction),
    branch: { findUnique: async () => ({ id: 'branch-1' }) },
    enquiryImportJob: {
      create: async () => job,
      findUniqueOrThrow: async () => job,
      findFirst: async ({ where }: { where: { id: string; userId: string } }) =>
        where.id === job.id && where.userId === 'user-1' ? job : null,
    },
  });

  const base = '/api/v1/workflows/enquiry/importJobs';
  const post = (path: string, payload: object) =>
    app.inject({ method: 'POST', url: base + path, headers, payload });
  assert.equal((await post('', { branchId: 'branch-1', totalRows: 0, totalBatches: 1 })).statusCode, 400);
  assert.equal((await post('', { branchId: 'branch-1', totalRows: 1, totalBatches: 1 })).json().id, job.id);
  assert.equal((await post('/job-1/start', {})).statusCode, 400);

  const row = { candidateName: 'Test Lead', phone: '0123456789' };
  const batch = { number: 1, rows: [row] };
  assert.equal((await post('/job-1/batches', { number: 1, rows: Array(501).fill(row) })).statusCode, 400);
  assert.equal((await post('/job-1/batches', batch)).statusCode, 200);
  assert.equal((await post('/job-1/batches', batch)).statusCode, 200);
  assert.equal((await post('/job-1/batches', { number: 1, rows: [{ ...row, phone: '123' }] })).statusCode, 409);
  assert.equal(batches.size, 1);
  assert.equal((await post('/job-1/start', {})).json().status, 'QUEUED');
  assert.equal((await post('/other-job/progress', {})).statusCode, 404);
  const completed = await post('/job-1/progress', {});
  assert.equal(completed.statusCode, 200);
  assert.equal(completed.json().status, 'COMPLETED');
  assert.equal(completed.json().savedRows, 1);
  assert.equal((await post('/job-1/progress', {})).json().savedRows, 1);
  assert.equal(insertedRows, 1);
});
