import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchInvoiceCustomersPage } from '../src/lib/api/invoice-api';

test('customer pages send backend search, page, authentication and cancellation', async (t) => {
  const originalFetch = globalThis.fetch;
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => 'test-token' } });
  t.after(() => {
    globalThis.fetch = originalFetch;
    if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  const controller = new AbortController();
  globalThis.fetch = async (url, options) => {
    const parsed = new URL(String(url));
    assert.equal(parsed.pathname, '/api/v1/customers/invoice-options/page');
    assert.equal(parsed.searchParams.get('page'), '3');
    assert.equal(parsed.searchParams.get('search'), 'Name + 987@example.com');
    assert.equal(new Headers(options?.headers).get('Authorization'), 'Bearer test-token');
    assert.equal(options?.signal, controller.signal);
    return Response.json({ success: true, data: { customers: [], page: 3, hasMore: false } });
  };
  assert.deepEqual(await fetchInvoiceCustomersPage(3, 'Name + 987@example.com', controller.signal), {
    customers: [], page: 3, hasMore: false,
  });
  globalThis.fetch = async () => Response.json({ success: false, error: { message: 'Try again' } }, { status: 503 });
  await assert.rejects(fetchInvoiceCustomersPage(1, ''), { message: 'Try again' });
});
