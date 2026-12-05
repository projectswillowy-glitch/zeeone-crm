import assert from 'node:assert/strict';
import test from 'node:test';
import { uploadDocumentFile } from '../src/lib/api/survey-document-upload';

function mockBrowser(t: test.TestContext) {
  const originalFetch = globalThis.fetch;
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true, value: { getItem: () => 'session-token' },
  });
  t.after(() => {
    globalThis.fetch = originalFetch;
    if (storage) Object.defineProperty(globalThis, 'localStorage', storage);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
}

test('uploads binary chunks through Fastify and returns only the completed reference', async t => {
  mockBrowser(t);
  const size = 1024 * 1024 + 17;
  const file = new File([new Uint8Array(size).fill(7)], 'site.pdf', { type: 'application/pdf' });
  const parts: Uint8Array[] = [];
  const requests: string[] = [];
  globalThis.fetch = async (url, options) => {
    requests.push(`${options?.method} ${url}`);
    assert.equal(new Headers(options?.headers).get('Authorization'), 'Bearer session-token');
    assert.equal(options?.credentials, 'same-origin');
    if (url === '/api/v1/survey-documents/') {
      assert.deepEqual(JSON.parse(String(options?.body)), { name: file.name, mimeType: file.type, size });
      return Response.json({ data: { id: 'document-1', chunkSize: 1048576, chunkCount: 2 } });
    }
    if (options?.method === 'PUT') {
      assert.equal(new Headers(options.headers).get('Content-Type'), 'application/octet-stream');
      assert.ok(options.body instanceof Blob);
      parts.push(new Uint8Array(await options.body.arrayBuffer()));
      return new Response(null, { status: 204 });
    }
    assert.equal(parts.length, 2);
    return Response.json({ data: { reference: '/api/v1/survey-documents/document-1' } });
  };
  assert.equal(await uploadDocumentFile(file), '/api/v1/survey-documents/document-1');
  assert.deepEqual(parts.map(part => part.length), [1048576, 17]);
  assert.ok(parts.every(part => part.every(byte => byte === 7)));
  assert.deepEqual(requests, [
    'POST /api/v1/survey-documents/',
    'PUT /api/v1/survey-documents/document-1/chunks/0',
    'PUT /api/v1/survey-documents/document-1/chunks/1',
    'POST /api/v1/survey-documents/document-1/complete',
  ]);
});

test('rejects empty, oversized and unsupported files before starting an upload', async t => {
  mockBrowser(t);
  globalThis.fetch = async () => { throw new Error('No request should be made'); };
  await assert.rejects(uploadDocumentFile(new File([], 'empty.pdf', { type: 'application/pdf' })), /empty/);
  await assert.rejects(uploadDocumentFile(new File([new Uint8Array(25 * 1024 * 1024 + 1)], 'large.pdf', { type: 'application/pdf' })), /25 MiB/);
  await assert.rejects(uploadDocumentFile(new File(['text'], 'file.txt', { type: 'text/plain' })), /JPEG, PNG or PDF/);
});

test('a failed part stops the upload before completion and preserves the server error', async t => {
  mockBrowser(t);
  let requests = 0;
  globalThis.fetch = async () => {
    requests++;
    if (requests === 1) return Response.json({ data: { id: 'document-1', chunkSize: 1048576, chunkCount: 1 } });
    return Response.json({ error: { message: 'Document part rejected' } }, { status: 400 });
  };
  await assert.rejects(uploadDocumentFile(new File(['image'], 'site.jpg', { type: 'image/jpeg' })), /Document part rejected/);
  assert.equal(requests, 2);
});

test('does not return a reference when completion fails', async t => {
  mockBrowser(t);
  globalThis.fetch = async (url, options) => {
    if (url === '/api/v1/survey-documents/') return Response.json({ data: { id: 'document-1', chunkSize: 1048576, chunkCount: 1 } });
    if (options?.method === 'PUT') return new Response(null, { status: 204 });
    return Response.json({ error: { message: 'File contents do not match' } }, { status: 400 });
  };
  await assert.rejects(uploadDocumentFile(new File(['bad image'], 'site.png', { type: 'image/png' })), /File contents do not match/);
});
