import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import jwt from '@fastify/jwt';
import type { PrismaClient } from '@prisma/client';
import { invoiceRoutes } from './invoice.routes.js';
import { errorHandler } from '../../middleware/error.middleware.js';

async function fixture(status: string | null = 'CANCELLED', role = 'admin') {
  let deleted = false;
  let locked = false;
  const tx = {
    $queryRaw: async () => { locked = true; return []; },
    invoice: {
      findUnique: async () => {
        assert.equal(locked, true);
        return status ? { status } : null;
      },
      delete: async ({ where }: { where: { id: string } }) => {
        assert.equal(where.id, 'invoice-1');
        deleted = true;
      },
    },
  };
  const user = { id: 'admin-1', name: 'Test', email: 'test@example.com', role, branch: 'branch-1', userRole: { permissions: ['invoices'] } };
  const app = Fastify();
  app.decorate('prisma', {
    user: { findUnique: async () => user },
    $transaction: async (run: (client: typeof tx) => Promise<unknown>) => run(tx),
  } as unknown as PrismaClient);
  await app.register(cookie);
  await app.register(jwt, { secret: 'invoice-delete-test-secret' });
  app.setErrorHandler(errorHandler);
  await app.register(invoiceRoutes, { prefix: '/api/v1/invoices' });
  await app.ready();
  const headers = { authorization: `Bearer ${app.jwt.sign({ id: user.id, email: user.email, name: user.name, role, branch: user.branch })}` };
  return { app, headers, deleted: () => deleted };
}

test('admin can permanently delete a cancelled invoice', async (t) => {
  const { app, headers, deleted } = await fixture();
  t.after(() => app.close());
  const response = await app.inject({ method: 'DELETE', url: '/api/v1/invoices/invoice-1/permanent', headers });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), { success: true, data: null, message: 'Invoice permanently deleted' });
  assert.equal(deleted(), true);
});

for (const status of ['DRAFT', 'SENT', 'PAID', 'PARTIALLY_PAID', 'OVERDUE']) {
  test(`permanent deletion rejects ${status} invoices`, async (t) => {
    const { app, headers, deleted } = await fixture(status);
    t.after(() => app.close());
    const response = await app.inject({ method: 'DELETE', url: '/api/v1/invoices/invoice-1/permanent', headers });
    assert.equal(response.statusCode, 409);
    assert.equal(deleted(), false);
  });
}

test('permanent deletion returns 404 for a missing invoice', async (t) => {
  const { app, headers, deleted } = await fixture(null);
  t.after(() => app.close());
  const response = await app.inject({ method: 'DELETE', url: '/api/v1/invoices/invoice-1/permanent', headers });
  assert.equal(response.statusCode, 404);
  assert.equal(deleted(), false);
});

test('permanent deletion requires authentication', async (t) => {
  const { app, deleted } = await fixture();
  t.after(() => app.close());
  const response = await app.inject({ method: 'DELETE', url: '/api/v1/invoices/invoice-1/permanent' });
  assert.equal(response.statusCode, 401);
  assert.equal(deleted(), false);
});

test('non-admin users cannot permanently delete invoices', async (t) => {
  const { app, headers, deleted } = await fixture('CANCELLED', 'telecaller');
  t.after(() => app.close());
  const response = await app.inject({ method: 'DELETE', url: '/api/v1/invoices/invoice-1/permanent', headers });
  assert.equal(response.statusCode, 403);
  assert.equal(deleted(), false);
});
