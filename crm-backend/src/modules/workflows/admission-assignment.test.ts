import { requireWorkflowAccess } from './workflow-access.js';
import { getUserEffectivePermissions } from './support/lib/permissions.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import type { PrismaClient } from '@prisma/client';
import type { WorkflowUser } from './workflow-user.js';
import { createAdmissionActionsService } from './admission-actions.service.js';

function workflowUser(input: Partial<WorkflowUser> & Pick<WorkflowUser, 'id' | 'role'>) {
  return {
    name: input.id,
    email: `${input.id}@example.test`,
    emailVerified: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    roleId: null,
    userRole: null,
    branch: null,
    banned: false,
    banReason: null,
    banExpires: null,
    image: null,
    password: null,
    ...input,
  } as WorkflowUser;
}

function serviceFor(user: WorkflowUser, overrides: Record<string, unknown> = {}) {
  const queries: Record<string, any[]> = { findMany: [], count: [], findFirst: [], findUnique: [], update: [] };
  const prisma = {
    admission: {
      async findMany(args: any) {
        queries.findMany.push(args);
        const rows = (overrides.findManyResult ?? []) as Record<string, unknown>[];
        return args.select ? rows.map(row => Object.fromEntries(
          Object.keys(args.select).filter(key => key in row).map(key => [key, row[key]]),
        )) : rows;
      },
      async count(args: any) { queries.count.push(args); return overrides.totalCount ?? 0; },
      async findFirst(args: any) { queries.findFirst.push(args); return overrides.findFirstResult ?? null; },
      async findUnique(args: any) { queries.findUnique.push(args); return overrides.findUniqueResult ?? null; },
      async update(args: any) { queries.update.push(args); return { id: 'survey-1' }; },
    },
    user: {
      async findMany(args: any) { queries.userFindMany = args; return overrides.users ?? []; },
      async findUnique(args: any) { queries.userFindUnique = args; return overrides.assignee ?? null; },
    },
  } as unknown as PrismaClient;
  return { service: createAdmissionActionsService(prisma, user), queries };
}

test('survey summaries retain page metadata and stage without sending notes or detail fields', async () => {
  const notes = JSON.stringify({ timelineStep: 'MATERIAL_DISPATCHED', documents: { photo: 'x'.repeat(100000) } });
  const row = {
    id: 'survey-1', admissionNumber: 'ADM-1', candidateName: 'Customer', mobileNumber: '1234567890',
    email: null, status: 'CONFIRMED', createdAt: new Date('2026-11-01'), assignedToUserId: 'staff',
    assignedTo: { id: 'staff', name: 'Surveyor' }, course: { id: 'course', name: '3 KW' },
    additionalNotes: notes, address: 'Full site address', agentCommission: 100, balance: 500,
    createdBy: { id: 'admin', name: 'Admin', email: 'admin@example.test' },
  };
  const { service, queries } = serviceFor(workflowUser({ id: 'admin', role: 'admin' }), {
    findManyResult: [row], totalCount: 45,
  });
  const result = await service.getAdmissions({ page: 2, search: 'Customer', courseId: 'course' });
  const survey = result.data.admissions[0];
  assert.equal(survey.timelineStep, 'MATERIAL_DISPATCHED');
  assert.equal(survey.candidateName, row.candidateName);
  assert.deepEqual(survey.assignedTo, row.assignedTo);
  for (const field of ['additionalNotes', 'address', 'agentCommission', 'balance', 'createdBy']) {
    assert.equal(field in survey, false, field);
  }
  assert.ok(JSON.stringify(result).length < 2000);
  assert.equal(queries.findMany[0].include, undefined);
  assert.equal(queries.findMany[0].select.address, undefined);
  assert.equal(queries.findMany[0].select.additionalNotes, true);
  assert.equal(queries.findMany[0].skip, 10);
  assert.equal(queries.findMany[0].take, 10);
  assert.deepEqual(queries.count[0].where, queries.findMany[0].where);
  assert.deepEqual(result.data.pagination, { page: 2, limit: 10, total: 45, totalPages: 5 });
});

for (const notes of [null, '', 'legacy text', '{broken', 'null', '[]', '{"timelineStep":42}']) {
  test(`survey summary tolerates notes without a valid stage: ${String(notes)}`, async () => {
    const { service } = serviceFor(workflowUser({ id: 'admin', role: 'admin' }), {
      findManyResult: [{ id: 'survey', additionalNotes: notes }],
    });
    const result = await service.getAdmissions({});
    assert.equal(result.data.admissions[0].timelineStep, null);
    assert.equal('additionalNotes' in result.data.admissions[0], false);
  });
}

test('survey detail lookup still returns complete data for the edit form', async () => {
  const fullSurvey = { id: 'survey', address: 'Site address', courseId: 'course', agentCommission: 125,
    additionalNotes: '{"timelineStep":"DOCUMENTS_VERIFIED","documents":{"geoTag":"photo.jpg"}}' };
  const { service, queries } = serviceFor(workflowUser({ id: 'admin', role: 'admin' }), { findFirstResult: fullSurvey });
  const result = await service.getAdmissionById({ id: 'survey' });
  assert.deepEqual(result.data, fullSurvey);
  assert.equal(queries.findFirst[0].select, undefined);
  assert.ok(queries.findFirst[0].include.course);
});

test('project staff list only assigned surveys', async () => {
  const user = workflowUser({ id: 'staff-1', role: 'job_orders', permissions: ['projects'] });
  const { service, queries } = serviceFor(user);

  await service.getAdmissions({});

  assert.deepEqual(queries.findMany[0].where, {
    assignedToUserId: 'staff-1',
    status: { not: 'CANCELLED' },
  });
});

test('managers list surveys from their branch only', async () => {
  const user = workflowUser({ id: 'manager-1', role: 'manager', branch: 'branch-1' });
  const { service, queries } = serviceFor(user);

  await service.getAdmissions({});

  assert.deepEqual(queries.findMany[0].where, {
    OR: [
      { enquiry: { branchId: 'branch-1' } },
      { enquiryId: null, createdBy: { branch: 'branch-1' } },
    ],
    status: { not: 'CANCELLED' },
  });
});

test('admins see surveys without assignment or branch restrictions', async () => {
  const user = workflowUser({ id: 'admin-1', role: 'admin' });
  const { service, queries } = serviceFor(user);

  await service.getAdmissions({});

  assert.deepEqual(queries.findMany[0].where, { status: { not: 'CANCELLED' } });
});

test('direct survey lookup applies assignment scope to staff', async () => {
  const user = workflowUser({ id: 'staff-2', role: 'services', permissions: ['projects'] });
  const { service, queries } = serviceFor(user);

  await assert.rejects(service.getAdmissionById({ id: 'survey-1' }), /Failed to fetch admission/);

  assert.deepEqual(queries.findFirst[0].where, {
    AND: [{ id: 'survey-1' }, { assignedToUserId: 'staff-2' }],
  });
});

test('enquiry survey lookup applies branch scope to managers', async () => {
  const user = workflowUser({ id: 'manager-2', role: 'manager', branch: 'branch-2' });
  const { service, queries } = serviceFor(user);

  await service.getAdmissionsByEnquiry({ enquiryId: 'enquiry-1' });

  assert.deepEqual(queries.findMany[0].where, {
    AND: [{
      OR: [
        { enquiry: { branchId: 'branch-2' } },
        { enquiryId: null, createdBy: { branch: 'branch-2' } },
      ],
    }],
    enquiryId: 'enquiry-1',
    status: { not: 'CANCELLED' },
  });
});

test('creation requires an assignee before attempting database writes', async () => {
  const user = workflowUser({ id: 'admin-2', role: 'admin' });
  const { service, queries } = serviceFor(user);

  await assert.rejects(service.createAdmission({
    candidateName: 'Customer',
    mobileNumber: '1234567890',
    address: 'Site address',
    courseId: 'course-1',
  }));

  assert.equal(queries.findUnique.length, 0);
});

test('assignee list includes project users but excludes managers', async () => {
  const user = workflowUser({ id: 'admin-3', role: 'admin' });
  const { service } = serviceFor(user, {
    users: [
      { id: 'field-1', name: 'Field Staff', role: 'job_orders', branch: 'branch-1', banned: false, userRole: { permissions: ['projects'] } },
      { id: 'manager-3', name: 'Manager', role: 'manager', branch: 'branch-1', banned: false, userRole: { permissions: ['projects'] } },
      { id: 'sales-1', name: 'Sales', role: 'telecaller', branch: 'branch-1', banned: false, userRole: { permissions: ['enquiries'] } },
    ],
  });

  const result = await service.getSurveyAssignees();

  assert.deepEqual(result.data.map((assignee) => assignee.id), ['field-1', 'sales-1']);
});

test('managers cannot assign surveys outside their branch', async () => {
  const user = workflowUser({ id: 'manager-4', role: 'manager', branch: 'branch-1' });
  const { service, queries } = serviceFor(user, {
    findFirstResult: { id: 'survey-1' },
    assignee: { id: 'field-2', role: 'job_orders', branch: 'branch-2', banned: false, userRole: { permissions: ['projects'] } },
  });

  await assert.rejects(service.reassignAdmission({ id: 'survey-1', assignedToUserId: 'field-2' }), /Select an active user/);
  assert.equal(queries.update.length, 0);
});

test('a manager can reassign a same-branch survey to eligible staff', async () => {
  const user = workflowUser({ id: 'manager-5', role: 'manager', branch: 'branch-1' });
  const { service, queries } = serviceFor(user, {
    findFirstResult: { id: 'survey-1' },
    assignee: { id: 'field-3', role: 'job_orders', branch: 'branch-1', banned: false, userRole: { permissions: ['projects'] } },
  });

  const result = await service.reassignAdmission({ id: 'survey-1', assignedToUserId: 'field-3' });

  assert.equal(result.success, true);
  assert.deepEqual(queries.update[0].data, { assignedTo: { connect: { id: 'field-3' } } });
});

test('telecallers can access site surveys with default and saved permissions', () => {
  for (const permissions of [undefined, ['dashboard', 'enquiries']]) {
    const user = workflowUser({ id: 'telecaller-1', role: 'telecaller', permissions });
    assert.equal(getUserEffectivePermissions(user).includes('projects'), true);
    assert.doesNotThrow(() => requireWorkflowAccess(user, 'admission-actions', 'getAdmissions'));
    assert.doesNotThrow(() => requireWorkflowAccess(user, 'admission-actions', 'createAdmission'));
    assert.throws(() => requireWorkflowAccess(user, 'invoice-actions', 'getInvoices'));
  }
});
