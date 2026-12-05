import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import jwt from '@fastify/jwt';
import type { PrismaClient } from '@prisma/client';
import { customerRoutes } from './customer.routes.js';
import { errorHandler } from '../../middleware/error.middleware.js';

async function fixture() {
  const calls: unknown[][] = [];
  const user = { id: 'user-1', name: 'Test', email: 'test@example.com', role: 'admin', branch: 'branch-1' };
  const app = Fastify();
  app.decorate('prisma', {
    user: { findUnique: async () => user },
    $queryRaw: async (_sql: TemplateStringsArray, ...values: unknown[]) => {
      calls.push(values);
      const [search, offset] = values as [string, number];
      const size = search === 'Missing' ? 0 : Math.min(11, 25 - offset);
      return Array.from({ length: Math.max(0, size) }, (_, index) => ({
        id: `customer-${offset + index + 1}`, name: `Customer ${offset + index + 1}`,
        email: '', phone: '', address: '', state: '', gstin: '',
        savedCustomer: true, sourceType: null, internalField: 'must not leak',
      }));
    },
  } as unknown as PrismaClient);
  await app.register(cookie);
  await app.register(jwt, { secret: 'customer-pagination-test-secret' });
  app.setErrorHandler(errorHandler);
  await app.register(customerRoutes, { prefix: '/api/v1/customers' });
  await app.ready();
  const headers = { authorization: `Bearer ${app.jwt.sign(user)}` };
  return { app, headers, calls };
}

test('customer pages return ten records, preserve order, and stop at the last page', async (t) => {
  const { app, headers, calls } = await fixture();
  t.after(() => app.close());
  for (const [page, count, hasMore] of [[1, 10, true], [2, 10, true], [3, 5, false], [4, 0, false]] as const) {
    const response = await app.inject({ url: `/api/v1/customers/invoice-options/page?page=${page}`, headers });
    assert.equal(response.statusCode, 200);
    const body = response.json();
    assert.equal(body.success, true);
    assert.equal(body.data.page, page);
    assert.equal(body.data.hasMore, hasMore);
    assert.equal(body.data.customers.length, count);
    if (count) {
      assert.equal(body.data.customers[0].id, `customer-${(page - 1) * 10 + 1}`);
      assert.equal('sourceType' in body.data.customers[0], false);
      assert.equal('internalField' in body.data.customers[0], false);
    }
  }
  assert.deepEqual(calls, [['', 0], ['', 10], ['', 20], ['', 30]]);
});

test('customer search defaults to page one and binds literal search text', async (t) => {
  const { app, headers, calls } = await fixture();
  t.after(() => app.close());
  const search = "  O'Brien_%  ";
  const response = await app.inject({
    url: `/api/v1/customers/invoice-options/page?search=${encodeURIComponent(search)}`, headers,
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().data.page, 1);
  assert.deepEqual(calls, [[search.trim(), 0]]);
  const empty = await app.inject({ url: '/api/v1/customers/invoice-options/page?search=Missing', headers });
  assert.deepEqual(empty.json().data, { customers: [], page: 1, hasMore: false });
});

test('invalid customer page/search queries are rejected before querying the database', async (t) => {
  const { app, headers, calls } = await fixture();
  t.after(() => app.close());
  for (const query of ['page=0', 'page=-1', 'page=1.5', 'page=abc', 'page=1000001', `search=${'x'.repeat(161)}`]) {
    const response = await app.inject({ url: `/api/v1/customers/invoice-options/page?${query}`, headers });
    assert.equal(response.statusCode, 400, query);
  }
  assert.equal(calls.length, 0);
});

test('customer pagination requires authentication', async (t) => {
  const { app, calls } = await fixture();
  t.after(() => app.close());
  const response = await app.inject({ url: '/api/v1/customers/invoice-options/page' });
  assert.equal(response.statusCode, 401);
  assert.equal(calls.length, 0);
});
