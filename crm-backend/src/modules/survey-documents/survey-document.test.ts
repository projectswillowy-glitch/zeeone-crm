import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import jwt from '@fastify/jwt';
import type { PrismaClient } from '@prisma/client';
import type { DocumentRecord, DocumentStore } from './survey-document.repository.js';
import { surveyDocumentRoutes } from './survey-document.routes.js';
import { DOCUMENT_CHUNK_BYTES, MAX_DOCUMENT_BYTES, validateSurveyDocumentReferences } from './survey-document.service.js';
import { SurveyDocumentRepository } from './survey-document.repository.js';
import type { WorkflowUser } from '../workflows/workflow-user.js';
import { errorHandler } from '../../middleware/error.middleware.js';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

async function fixture() {
  const documents = new Map<string, DocumentRecord>();
  const chunks = new Map<string, Buffer>();
  let readable = true;
  const store: DocumentStore = {
    async create(input) { const record = { ...input, id: randomUUID(), complete: false }; documents.set(record.id, record); return record; },
    async get(id) { return documents.get(id) ?? null; },
    async getChunk(id, index) { return chunks.get(`${id}:${index}`) ?? null; },
    async putChunk(id, index, bytes) { if (!chunks.has(`${id}:${index}`)) chunks.set(`${id}:${index}`, bytes); },
    async chunkCount(id) { return [...chunks.keys()].filter(key => key.startsWith(id + ':')).length; },
    async finish(id) { documents.get(id)!.complete = true; },
    async canRead() { return readable; },
  };
  const app = Fastify();
  app.decorate('prisma', { user: { findUnique: async ({ where }: { where: { id: string } }) => ({ id: where.id, name: 'Staff', email: 'staff@example.test', role: 'telecaller', isActive: true, banned: false, authVersion: 0, userRole: null }) } } as unknown as PrismaClient);
  await app.register(cookie);
  await app.register(jwt, { secret: 'document-test-secret-12345' });
  app.setErrorHandler(errorHandler);
  await app.register(surveyDocumentRoutes, { prefix: '/api/v1/survey-documents', store });
  await app.ready();
  const identity = { email: 'staff@example.test', name: 'Staff', role: 'telecaller', branch: null, authVersion: 0 };
  const headers = { authorization: `Bearer ${app.jwt.sign({ ...identity, id: 'staff' })}` };
  const otherHeaders = { authorization: `Bearer ${app.jwt.sign({ ...identity, id: 'other' })}` };
  return { app, headers, otherHeaders, documents, setReadable(value: boolean) { readable = value; } };
}

test('accepts exactly 25 MiB as 25 small parts and returns only a reference', async t => {
  const { app, headers } = await fixture();
  t.after(() => app.close());
  const started = await app.inject({ method: 'POST', url: '/api/v1/survey-documents/', headers, payload: { name: 'kyc.pdf', mimeType: 'application/pdf', size: MAX_DOCUMENT_BYTES } });
  assert.equal(started.statusCode, 201);
  const { id, chunkCount } = started.json().data;
  assert.equal(chunkCount, 25);
  const url = `/api/v1/survey-documents/${id}`;
  const first = Buffer.alloc(DOCUMENT_CHUNK_BYTES, 65);
  first.write('%PDF-1.4');
  for (let index = 0; index < 25; index++) {
    const response = await app.inject({ method: 'PUT', url: `${url}/chunks/${index}`, headers: { ...headers, 'content-type': 'application/octet-stream' }, payload: first });
    assert.equal(response.statusCode, 204);
  }
  const completed = await app.inject({ method: 'POST', url: `${url}/complete`, headers });
  assert.equal(completed.statusCode, 200);
  assert.equal(completed.json().data.reference, url);
  const metadata = await app.inject({ method: 'GET', url: `${url}/metadata`, headers });
  assert.equal(metadata.json().data.size, MAX_DOCUMENT_BYTES);
  const part = await app.inject({ method: 'GET', url: `${url}/chunks/24`, headers });
  assert.equal(part.rawPayload.length, DOCUMENT_CHUNK_BYTES);
  assert.equal(part.headers['cache-control'], 'private, no-store');
  const browser = await app.inject({ method: 'GET', url, headers });
  assert.equal(browser.statusCode, 200);
  assert.ok(browser.body.includes('arrayBuffer'));
});

test('independent documents have no combined 600 KB limit', async t => {
  const { app, headers } = await fixture();
  t.after(() => app.close());
  for (let index = 0; index < 2; index++) {
    const response = await app.inject({ method: 'POST', url: '/api/v1/survey-documents/', headers, payload: { name: `file-${index}.pdf`, mimeType: 'application/pdf', size: MAX_DOCUMENT_BYTES } });
    assert.equal(response.statusCode, 201);
  }
});

test('rejects oversize files, unsupported types, anonymous requests and oversized parts', async t => {
  const { app, headers } = await fixture();
  t.after(() => app.close());
  const payload = { name: 'file.pdf', mimeType: 'application/pdf', size: MAX_DOCUMENT_BYTES + 1 };
  assert.equal((await app.inject({ method: 'POST', url: '/api/v1/survey-documents/', headers, payload })).statusCode, 400);
  assert.equal((await app.inject({ method: 'POST', url: '/api/v1/survey-documents/', headers, payload: { ...payload, size: 10, mimeType: 'text/html' } })).statusCode, 400);
  assert.equal((await app.inject({ method: 'POST', url: '/api/v1/survey-documents/', payload: { ...payload, size: 10 } })).statusCode, 401);
  const created = await app.inject({ method: 'POST', url: '/api/v1/survey-documents/', headers, payload: { ...payload, size: 10 } });
  const id = created.json().data.id;
  const part = await app.inject({ method: 'PUT', url: `/api/v1/survey-documents/${id}/chunks/0`, headers: { ...headers, 'content-type': 'application/octet-stream' }, payload: Buffer.alloc(DOCUMENT_CHUNK_BYTES + 1) });
  assert.equal(part.statusCode, 413);
});

test('requires upload ownership, complete parts, matching bytes and current read permission', async t => {
  const { app, headers, otherHeaders, setReadable } = await fixture();
  t.after(() => app.close());
  const created = await app.inject({ method: 'POST', url: '/api/v1/survey-documents/', headers, payload: { name: 'file.pdf', mimeType: 'application/pdf', size: 10 } });
  const url = `/api/v1/survey-documents/${created.json().data.id}`;
  assert.equal((await app.inject({ method: 'POST', url: `${url}/complete`, headers })).statusCode, 400);
  const sendPart = (bytes: string, auth = headers) => app.inject({ method: 'PUT', url: `${url}/chunks/0`, headers: { ...auth, 'content-type': 'application/octet-stream' }, payload: Buffer.from(bytes) });
  assert.equal((await sendPart('%PDF-12345', otherHeaders)).statusCode, 403);
  assert.equal((await sendPart('%PDF-12345')).statusCode, 204);
  assert.equal((await sendPart('%PDF-12345')).statusCode, 204);
  assert.equal((await sendPart('%PDF-54321')).statusCode, 409);
  assert.equal((await app.inject({ method: 'POST', url: `${url}/complete`, headers })).statusCode, 200);
  setReadable(false);
  for (const suffix of ['', '/metadata', '/chunks/0']) {
    assert.equal((await app.inject({ method: 'GET', url: url + suffix, headers })).statusCode, 403);
  }
});

test('rejects mismatched file contents', async t => {
  const { app, headers } = await fixture();
  t.after(() => app.close());
  const created = await app.inject({ method: 'POST', url: '/api/v1/survey-documents/', headers, payload: { name: 'file.pdf', mimeType: 'application/pdf', size: 10 } });
  const url = `/api/v1/survey-documents/${created.json().data.id}`;
  await app.inject({ method: 'PUT', url: `${url}/chunks/0`, headers: { ...headers, 'content-type': 'application/octet-stream' }, payload: Buffer.from('not a PDF!') });
  assert.equal((await app.inject({ method: 'POST', url: `${url}/complete`, headers })).statusCode, 400);
});

test('database migration enforces the same file and chunk bounds', async () => {
  const db = new PGlite();
  try {
    const sql = readFileSync(new URL('../../../prisma/migrations/202612010002_survey_documents/migration.sql', import.meta.url), 'utf8');
    await db.exec(sql);
    await db.query('INSERT INTO "SurveyDocument" (id,"ownerId",name,"mimeType",size,"chunkCount","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,NOW())', ['doc', 'staff', 'file.pdf', 'application/pdf', MAX_DOCUMENT_BYTES, 25]);
    await assert.rejects(db.query('UPDATE "SurveyDocument" SET size=$1 WHERE id=$2', [MAX_DOCUMENT_BYTES + 1, 'doc']));
    await assert.rejects(db.query('INSERT INTO "SurveyDocumentChunk" ("documentId",index,bytes) VALUES ($1,$2,$3)', ['doc', 25, Buffer.from('x')]));
  } finally { await db.close(); }
});

test('editing can retain another uploader\'s existing documents but new uploads must belong to the editor', async () => {
  const oldId = randomUUID();
  const newId = randomUUID();
  const previous = JSON.stringify({ documents: { aadhaar: `/api/v1/survey-documents/${oldId}` } });
  const notes = JSON.stringify({ documents: { aadhaar: `/api/v1/survey-documents/${oldId}`, geoTag: `/api/v1/survey-documents/${newId}` } });
  let allowed = 1;
  const prisma = { surveyDocument: { count: async ({ where }: { where: { ownerId: string; id: { in: string[] }; complete: boolean } }) => {
    assert.equal(where.ownerId, 'editor');
    assert.deepEqual(where.id.in, [newId]);
    assert.equal(where.complete, true);
    return allowed;
  } } } as unknown as PrismaClient;
  await validateSurveyDocumentReferences(prisma, 'editor', notes, previous);
  allowed = 0;
  await assert.rejects(validateSurveyDocumentReferences(prisma, 'editor', notes, previous), /owned by you/);
});

test('document access follows survey assignment when the document uploader differs from the survey creator', async () => {
  const record: DocumentRecord = { id: randomUUID(), ownerId: 'editor', name: 'id.pdf', mimeType: 'application/pdf', size: 10, chunkCount: 1, complete: true };
  const queries: unknown[] = [];
  const prisma = { admission: { findFirst: async (input: { where: { AND?: unknown[]; createdById?: string } }) => {
    queries.push(input);
    assert.equal(input.where.createdById, undefined);
    return input.where.AND ? null : { id: 'survey-created-by-admin' };
  } } } as unknown as PrismaClient;
  const repository = new SurveyDocumentRepository(prisma);
  assert.equal(await repository.canRead(record, { id: 'unassigned', role: 'telecaller' } as WorkflowUser), false);
  assert.equal(queries.length, 2);
  assert.equal(await repository.canRead(record, { id: 'admin', role: 'admin' } as WorkflowUser), true);
});
