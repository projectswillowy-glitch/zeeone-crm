import assert from 'node:assert/strict';
import test from 'node:test';
import { authClient } from '../src/lib/auth-client';
import { fetchEnquiries } from '../src/lib/api/enquiry-api';

test('enquiry loading supports cookie sessions and preserves bearer authentication', async t => {
  const originalFetch = globalThis.fetch;
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let token: string | null = null;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true, value: { getItem: () => token },
  });
  t.after(() => {
    globalThis.fetch = originalFetch;
    if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  globalThis.fetch = async (url, options) => {
    assert.ok(String(url).endsWith('/enquiries?page=1&limit=10'));
    assert.equal(options?.credentials, 'include');
    assert.equal(new Headers(options?.headers).get('Authorization'), token ? `Bearer ${token}` : null);
    return Response.json({ success: true, data: [{ id: 'enquiry-1', createdAt: '2026-12-08T00:00:00Z', updatedAt: '2026-12-08T00:00:00Z' }], pagination: { page: 1, limit: 10, total: 1, totalPages: 1 } });
  };
  for (const savedToken of [null, 'stored-token']) {
    token = savedToken;
    const result = await fetchEnquiries({ page: 1, limit: 10 });
    assert.equal(result.data[0].id, 'enquiry-1');
    assert.ok(result.data[0].createdAt instanceof Date);
    assert.equal(result.pagination?.pages, 1);
  }
  globalThis.fetch = async () => Response.json({ success: false, error: { message: 'Session expired' } }, { status: 401 });
  await assert.rejects(fetchEnquiries(), /Session expired/);
  globalThis.fetch = async () => new Response('Bad gateway', { status: 502 });
  await assert.rejects(fetchEnquiries(), /Unable to load enquiries \(HTTP 502\)/);
});

test('session reads normalize saved roles without losing user details', async t => {
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let stored: string | null = null;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true, value: { getItem: () => stored },
  });
  t.after(() => {
    if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  const cases: [unknown, string][] = [
    [' ADMIN ', 'admin'], [{ name: 'Manager' }, 'manager'],
    [null, ''], [undefined, ''], [42, ''], [true, ''],
    [[], ''], [{}, ''], [{ name: 42 }, ''],
  ];
  for (const [role, expected] of cases) {
    stored = JSON.stringify({ id: 'user-1', name: 'Test', email: 'test@example.com', role, branch: 'branch-1', permissions: ['enquiries'] });
    const result = await authClient.getSession();
    assert.equal(result.data?.user.role, expected);
    assert.equal(result.data?.user.role.toLowerCase(), expected);
    assert.deepEqual(result.data?.user, {
      id: 'user-1', name: 'Test', email: 'test@example.com', role: expected,
      branch: 'branch-1', permissions: ['enquiries'],
    });
  }
  for (const value of ['null', '[]', '42', '"admin"', '{invalid', null]) {
    stored = value;
    assert.equal((await authClient.getSession()).data, null);
  }
});

test('browser login uses the same-origin Fastify proxy and stores the returned session', async t => {
  const originalFetch = globalThis.fetch;
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const stored = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (key: string) => stored.get(key), setItem: (key: string, value: string) => stored.set(key, value) } });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { cookie: '' } });
  t.after(() => {
    globalThis.fetch = originalFetch;
    if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage); else Reflect.deleteProperty(globalThis, 'localStorage');
    if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument); else Reflect.deleteProperty(globalThis, 'document');
  });
  globalThis.fetch = async (url, options) => {
    assert.equal(url, '/api/v1/auth/login');
    assert.equal(options?.method, 'POST');
    assert.deepEqual(JSON.parse(String(options?.body)), { email: 'test@example.com', password: 'password' });
    return Response.json({ success: true, data: { user: { id: 'user-1', name: 'Test User' }, token: 'verified-token' } });
  };
  const result = await authClient.signIn.email({ email: 'test@example.com', password: 'password' });
  assert.equal(result.error, null);
  assert.equal(stored.get('token'), 'verified-token');
  assert.equal(JSON.parse(stored.get('user')!).id, 'user-1');
  globalThis.fetch = async () => Response.json({ success: false, message: 'Invalid credentials' }, { status: 401 });
  assert.equal((await authClient.signIn.email({ email: 'test@example.com', password: 'wrong' })).error?.message, 'Invalid credentials');
});
