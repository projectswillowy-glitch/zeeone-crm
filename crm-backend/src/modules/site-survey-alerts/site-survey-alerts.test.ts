import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import type { SurveyAlertResult } from './site-survey-alerts.types.js';
import { isSiteSurveyDone } from './site-survey.js';

// Verify the applied migration and its original SQL worker remain compatible.
// The scheduled worker now uses SiteSurveyAlertService, tested in service.test.ts.
async function fixture(legacy = false) {
  const db = await PGlite.create();
  await db.exec(`
    CREATE TABLE "user" (id TEXT PRIMARY KEY, role TEXT, branch TEXT, "isActive" BOOLEAN DEFAULT TRUE, banned BOOLEAN);
    CREATE TABLE enquiry (id TEXT PRIMARY KEY, "candidateName" TEXT, status TEXT, "branchId" TEXT, "assignedToUserId" TEXT, "updatedAt" TIMESTAMP DEFAULT '2020-01-01');
    CREATE TABLE admission (id TEXT PRIMARY KEY, "enquiryId" TEXT, status TEXT DEFAULT 'PENDING', "additionalNotes" TEXT);
    CREATE TABLE notification (id TEXT PRIMARY KEY, "userId" TEXT, title TEXT, message TEXT, type TEXT, link TEXT, "isRead" BOOLEAN DEFAULT FALSE, "createdAt" TIMESTAMP, "updatedAt" TIMESTAMP);
    INSERT INTO "user" (id, role, branch, banned) VALUES
      ('employee', 'telecaller', 'branch-a', FALSE), ('manager', 'branch manager', 'branch-a', NULL),
      ('manager-legacy', 'manager', 'branch-a', FALSE), ('other-manager', 'manager', 'branch-b', FALSE),
      ('admin', 'admin', NULL, FALSE), ('replacement', 'telecaller', 'branch-a', FALSE),
      ('banned-manager', 'manager', 'branch-a', TRUE);
    INSERT INTO "user" (id, role, branch, "isActive") VALUES ('inactive', 'manager', 'branch-a', FALSE);
  `);
  if (legacy) await db.exec(`INSERT INTO enquiry VALUES ('legacy', 'Legacy', 'COMPLETED', 'branch-a', 'employee', '2020-01-01')`);
  const migration = await readFile(new URL('../../../prisma/migrations/202612010001_site_survey_alerts/migration.sql', import.meta.url), 'utf8');
  await db.exec(migration);
  const addEnquiry = async (id = 'lead', branch: string | null = 'branch-a', assignee: string | null = 'employee') => {
    await db.query(`INSERT INTO enquiry (id, "candidateName", status, "branchId", "assignedToUserId") VALUES ($1, 'Example', 'NEW', $2, $3)`, [id, branch, assignee]);
    await db.query(`UPDATE enquiry SET status = 'COMPLETED' WHERE id = $1`, [id]);
  };
  const deadline = async (id = 'lead') => (await db.query<{ due: string }>(`SELECT "surveyDueAt"::text AS due FROM enquiry WHERE id = $1`, [id])).rows[0].due;
  const run = async (when: string) => (await db.query<{ result: SurveyAlertResult }>(`SELECT crm_process_site_survey_alerts($1::timestamp) AS result`, [when])).rows[0].result;
  const alerts = async () => (await db.query<{ userId: string; isRead: boolean; resolvedAt: string | null; surveyAlertCycle: string; message: string }>(`SELECT * FROM notification ORDER BY "userId"`)).rows;
  const survey = async (notes: string | null = '{"timelineStep":"SURVEY_COMPLETED"}', status = 'PENDING', id = 'survey', enquiryId = 'lead') => {
    await db.query(`INSERT INTO admission (id, "enquiryId", status, "additionalNotes") VALUES ($1, $2, $3, $4)`, [id, enquiryId, status, notes]);
  };
  return { db, addEnquiry, deadline, run, alerts, survey };
}

test('72-hour boundary alerts the assigned employee and active managers of this branch only', async t => {
  const f = await fixture(); t.after(() => f.db.close());
  await f.addEnquiry();
  const { rows: [clock] } = await f.db.query<{ hours: number; before: string }>(`SELECT EXTRACT(EPOCH FROM ("surveyDueAt" - "completedAt"))::float8 / 3600 AS hours, ("surveyDueAt" - interval '1 millisecond')::text AS before FROM enquiry`);
  assert.equal(clock.hours, 72);
  assert.equal((await f.run(clock.before)).notified, 0);
  assert.equal((await f.run(await f.deadline())).notified, 3);
  assert.deepEqual((await f.alerts()).map(a => a.userId), ['employee', 'manager', 'manager-legacy']);
  assert.match((await f.alerts())[0].message, /within 3 days/);
  await f.db.exec(`UPDATE notification SET "isRead" = TRUE`);
  assert.equal((await f.run(await f.deadline())).notified, 0);
  assert.equal((await f.alerts()).length, 3);
  assert.ok((await f.alerts()).every(a => a.isRead));
});

test('repeated Completed updates and unrelated edits do not restart the clock', async t => {
  const f = await fixture(); t.after(() => f.db.close()); await f.addEnquiry();
  const original = await f.deadline();
  await f.db.exec(`UPDATE enquiry SET status = 'COMPLETED', "completedAt" = '2000-01-01', "surveyDueAt" = '2000-01-04', "candidateName" = 'Edited'`);
  assert.equal(await f.deadline(), original);
});

test('leaving Completed cancels and resolves; re-entering creates a fresh cycle', async t => {
  const f = await fixture(); t.after(() => f.db.close()); await f.addEnquiry();
  await f.run(await f.deadline());
  await f.db.exec(`UPDATE enquiry SET status = 'FOLLOW_UP'`);
  const { rows: [clock] } = await f.db.query<{ completedAt: Date | null; surveyDueAt: Date | null }>(`SELECT "completedAt", "surveyDueAt" FROM enquiry`);
  assert.equal(clock.completedAt, null); assert.equal(clock.surveyDueAt, null);
  assert.ok((await f.alerts()).every(a => a.resolvedAt && a.isRead));
  await f.db.exec(`UPDATE enquiry SET status = 'COMPLETED'`);
  assert.equal((await f.run(await f.deadline())).notified, 3);
  assert.equal((await f.alerts()).filter(a => !a.resolvedAt).length, 3);
  assert.equal((await f.alerts()).length, 6);
});

test('survey submission resolves alerts immediately and prevents new ones', async t => {
  const f = await fixture(); t.after(() => f.db.close()); await f.addEnquiry();
  await f.run(await f.deadline()); await f.survey();
  assert.ok((await f.alerts()).every(a => a.resolvedAt && a.isRead));
  assert.equal((await f.run(await f.deadline())).notified, 0);
});

test('existing submitted surveys suppress alerts, while drafts and cancelled surveys do not', async t => {
  const f = await fixture(); t.after(() => f.db.close());
  for (const [id, notes, status, expected] of [
    ['submitted', '{"timelineStep":"SURVEY_COMPLETED"}', 'PENDING', 0],
    ['progressed', '{"timelineStep":"INSTALLATION_IN_PROGRESS"}', 'CONFIRMED', 0],
    ['installed', null, 'COMPLETED', 0],
    ['draft', null, 'PENDING', 3],
    ['legacy-notes', 'Not JSON', 'PENDING', 3],
    ['cancelled', '{"timelineStep":"SURVEY_COMPLETED"}', 'CANCELLED', 3],
  ] as const) {
    await f.addEnquiry(id); await f.survey(notes, status, `survey-${id}`, id);
    assert.equal((await f.run(await f.deadline(id))).notified, expected, id);
  }
});

test('updating a draft survey to submitted resolves existing alerts', async t => {
  const f = await fixture(); t.after(() => f.db.close()); await f.addEnquiry(); await f.survey(null);
  await f.run(await f.deadline());
  await f.db.exec(`UPDATE admission SET "additionalNotes" = '{"timelineStep":"SURVEY_COMPLETED"}'`);
  assert.ok((await f.alerts()).every(a => a.resolvedAt && a.isRead));
});

test('cancelled surveys reactivate overdue alerts and rolled-back submission does not resolve them', async t => {
  const f = await fixture(); t.after(() => f.db.close()); await f.addEnquiry(); await f.run(await f.deadline());
  await f.db.exec('BEGIN'); await f.survey(); await f.db.exec('ROLLBACK');
  assert.ok((await f.alerts()).every(a => !a.resolvedAt && !a.isRead));
  await f.survey();
  assert.ok((await f.alerts()).every(a => a.resolvedAt));
  await f.db.exec(`UPDATE admission SET status = 'CANCELLED'`);
  assert.equal((await f.run(await f.deadline())).notified, 3);
  assert.equal((await f.alerts()).length, 3);
  assert.ok((await f.alerts()).every(a => !a.resolvedAt && !a.isRead));
});

test('overlapping requests and retries do not duplicate recipient notifications', async t => {
  const f = await fixture(); t.after(() => f.db.close()); await f.addEnquiry();
  const when = await f.deadline();
  const results = await Promise.all([f.run(when), f.run(when), f.run(when)]);
  assert.equal(results.reduce((sum, r) => sum + r.notified, 0), 3);
  assert.equal((await f.alerts()).length, 3);
});

test('reassignment alerts the current employee and resolves the previous employee alert', async t => {
  const f = await fixture(); t.after(() => f.db.close()); await f.addEnquiry(); await f.run(await f.deadline());
  await f.db.exec(`UPDATE enquiry SET "assignedToUserId" = 'replacement'`);
  assert.equal((await f.run(await f.deadline())).notified, 1);
  assert.ok((await f.alerts()).find(a => a.userId === 'employee')?.resolvedAt);
  assert.equal((await f.alerts()).find(a => a.userId === 'replacement')?.resolvedAt, null);
});

test('a manager who is also the assignee receives only one alert', async t => {
  const f = await fixture(); t.after(() => f.db.close()); await f.addEnquiry('lead', 'branch-a', 'manager');
  assert.equal((await f.run(await f.deadline())).notified, 2);
});

test('missing branch or assignee never broadens delivery to unrelated managers', async t => {
  const f = await fixture(); t.after(() => f.db.close()); await f.addEnquiry('lead', null, null);
  assert.equal((await f.run(await f.deadline())).notified, 0);
  await f.db.exec(`UPDATE enquiry SET "branchId" = 'branch-a'`);
  assert.equal((await f.run(await f.deadline())).notified, 2);
});

test('legacy completed enquiries receive a full grace period at migration', async t => {
  const f = await fixture(true); t.after(() => f.db.close());
  const { rows: [clock] } = await f.db.query<{ recent: boolean; hours: number }>(`SELECT ABS(EXTRACT(EPOCH FROM (timezone('UTC', clock_timestamp()) - "completedAt"))) < 60 AS recent, EXTRACT(EPOCH FROM ("surveyDueAt" - "completedAt"))::float8 / 3600 AS hours FROM enquiry`);
  assert.equal(clock.recent, true);
  assert.equal(clock.hours, 72);
});

test('frontend survey predicate matches PostgreSQL for all supported survey states', async t => {
  const f = await fixture(); t.after(() => f.db.close());
  for (const status of ['PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED']) {
    for (const additionalNotes of [null, 'legacy', 'null', '[]', '{}', '{"timelineStep":"DRAFT"}', ...['SURVEY_COMPLETED', 'DOCUMENTS_VERIFIED', 'MATERIAL_DISPATCHED', 'INSTALLATION_IN_PROGRESS', 'INSTALLED'].map(timelineStep => JSON.stringify({ timelineStep }))]) {
      const { rows: [result] } = await f.db.query<{ done: boolean }>(`SELECT crm_site_survey_is_done($1, $2) AS done`, [additionalNotes, status]);
      assert.equal(isSiteSurveyDone({ status, additionalNotes }), result.done, `${status}: ${additionalNotes}`);
    }
  }
});
