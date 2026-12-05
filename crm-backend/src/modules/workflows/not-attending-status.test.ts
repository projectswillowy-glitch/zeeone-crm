import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { EnquiryStatus, type PrismaClient } from '@prisma/client';
import { changeEnquiryStatusSchema, createEnquirySchema, enquiryFilterSchema, updateEnquirySchema } from '../enquiries/enquiry.schema.js';
import { enquiryStatusInput } from './workflow.schema.js';
import { createEnquiryStatusActionsService } from './enquiry-status-actions.service.js';
import type { WorkflowUser } from './workflow-user.js';

test('Not Attending is accepted by generated Prisma types, create/edit/status schemas and enquiry filters', () => {
  assert.equal(EnquiryStatus.NOT_ATTENDING, 'NOT_ATTENDING');
  assert.equal(changeEnquiryStatusSchema.parse({ status: 'NOT_ATTENDING' }).status, 'NOT_ATTENDING');
  assert.equal(updateEnquirySchema.parse({ status: 'NOT_ATTENDING' }).status, 'NOT_ATTENDING');
  assert.equal(createEnquirySchema.parse({ candidateName: 'Example', phone: '09876543210', status: 'NOT_ATTENDING' }).status, 'NOT_ATTENDING');
  assert.deepEqual(enquiryFilterSchema.parse({ status: 'NEW,NOT_ATTENDING' }).status, ['NEW', 'NOT_ATTENDING']);
  assert.equal(enquiryStatusInput.parse('NOT_ATTENDING'), 'NOT_ATTENDING');
});

test('the status-update action writes Not Attending for an assigned enquiry and keeps the assignment guard', async t => {
  let assignee = 'caller-1';
  const writes: unknown[] = [];
  const tx = {
    enquiry: { update: async ({ data }: { data: { status: string } }) => { writes.push(data); return { id: 'enquiry-1', ...data }; } },
  };
  const prisma = {
    enquiry: { findUnique: async () => ({ id: 'enquiry-1', status: 'NEW', assignedToUserId: assignee }) },
    $transaction: async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
  } as unknown as PrismaClient;
  const service = createEnquiryStatusActionsService(prisma, { id: 'caller-1', role: 'telecaller' } as WorkflowUser);
  const result = await service.updateEnquiryStatusWithActivity({ id: 'enquiry-1', newStatus: 'NOT_ATTENDING', statusRemarks: 'Customer did not attend' });
  assert.equal(result.success, true);
  assert.equal(result.data.status, 'NOT_ATTENDING');
  assert.equal(writes.length, 1);
  assignee = 'another-caller';
  t.mock.method(console, 'error', () => undefined);
  await assert.rejects(service.updateEnquiryStatusWithActivity({ id: 'enquiry-1', newStatus: 'NOT_ATTENDING' }), /Failed to update status/);
  assert.equal(writes.length, 1);
});

test('the Not Attending migration adds the enum value and preserves existing stored statuses', async t => {
  const db = await PGlite.create();
  t.after(() => db.close());
  await db.exec(`
    CREATE TYPE "EnquiryStatus" AS ENUM ('NEW', 'CONTACTED', 'CONFIRMED', 'NOT_INTERESTED', 'FOLLOW_UP', 'DROPPED', 'INVALID', 'COMPLETED');
    CREATE TABLE enquiries (id text PRIMARY KEY, status "EnquiryStatus" NOT NULL);
    INSERT INTO enquiries VALUES ('existing', 'NEW');
  `);
  const migration = await readFile(new URL('../../../prisma/migrations/202612020001_add_not_attending_enquiry_status/migration.sql', import.meta.url), 'utf8');
  await db.exec(migration);
  await db.exec(`INSERT INTO enquiries VALUES ('new', 'NOT_ATTENDING')`);
  assert.deepEqual((await db.query<{ status: string }>('SELECT status FROM enquiries ORDER BY id')).rows.map(row => row.status), ['NEW', 'NOT_ATTENDING']);
  await db.exec(`UPDATE enquiries SET status = 'NOT_ATTENDING' WHERE id = 'existing'`);
  assert.equal((await db.query<{ count: number }>(`SELECT COUNT(*)::int AS count FROM enquiries WHERE status = 'NOT_ATTENDING'`)).rows[0].count, 2);
});
