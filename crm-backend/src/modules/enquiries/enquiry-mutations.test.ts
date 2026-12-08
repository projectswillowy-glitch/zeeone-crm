import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import jwt from '@fastify/jwt';
import type { Prisma, PrismaClient } from '@prisma/client';
import { enquiryRoutes } from './enquiry.routes.js';
import { errorHandler } from '../../middleware/error.middleware.js';

async function fixture(role = 'admin', branch: string | null = 'branch-1') {
  const user = { id: 'user-1', email: 'user@example.com', name: 'User', role, branch, banned: false };
  const enquiry = { id: 'enquiry-1', candidateName: 'Example', assignedToUserId: 'user-1', createdByUserId: 'user-1' };
  const state = {
    found: true,
    existingPhone: null as string | null,
    duplicateAssignee: { name: 'Assigned Employee' } as { name: string } | null,
    created: undefined as Prisma.EnquiryUncheckedCreateInput | undefined,
    updated: undefined as Prisma.EnquiryUncheckedUpdateInput | undefined,
    deleted: false,
  };
  const prisma = {
    user: { findUnique: async () => user },
    enquiry: {
      findFirst: async ({ where }: { where: Prisma.EnquiryWhereInput }) =>
        state.existingPhone === where.phone
          ? { id: 'existing-enquiry', candidateName: 'Existing Customer', assignedTo: state.duplicateAssignee, notes: 'Private notes' }
          : null,
      findUnique: async () => state.found ? enquiry : null,
      create: async ({ data }: { data: Prisma.EnquiryUncheckedCreateInput }) => {
        state.created = data;
        return { ...data, id: 'enquiry-new' };
      },
      update: async ({ data }: { data: Prisma.EnquiryUncheckedUpdateInput }) => {
        state.updated = data;
        return { ...enquiry, ...data };
      },
      delete: async () => { state.deleted = true; return enquiry; },
    },
    admission: { updateMany: async () => ({ count: 0 }) },
    jobLead: { deleteMany: async () => ({ count: 0 }) },
    followUp: { deleteMany: async () => ({ count: 0 }) },
    callLog: { deleteMany: async () => ({ count: 0 }) },
    notification: { create: async () => ({}) },
  } as unknown as PrismaClient;
  const app = Fastify();
  app.decorate('prisma', prisma);
  app.setErrorHandler(errorHandler);
  await app.register(cookie);
  await app.register(jwt, { secret: 'enquiry-mutations-test-secret' });
  await app.register(enquiryRoutes, { prefix: '/api/v1/enquiries' });
  const headers = { authorization: `Bearer ${app.jwt.sign(user)}` };
  return { app, headers, state, enquiry };
}

const createInput = { candidateName: 'Example', phone: '9876543210', branchId: 'selected-branch' };

test('phone check reports customer and assignee across branches without exposing other details', async (t) => {
  const { app, headers, state } = await fixture('telecaller', 'another-branch');
  t.after(() => app.close());
  state.existingPhone = createInput.phone;
  for (const [phone, exists] of [[createInput.phone, true], ['9123456789', false]] as const) {
    const response = await app.inject({
      method: 'POST', url: '/api/v1/enquiries/check-phone', headers, payload: { phone },
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), { success: true, data: {
      exists,
      duplicate: exists ? { id: 'existing-enquiry', customerName: 'Existing Customer', assignedToName: 'Assigned Employee' } : null,
    } });
  }
  assert.equal(state.created, undefined);
});

test('phone check reports an unassigned duplicate without an assignee name', async (t) => {
  const { app, headers, state } = await fixture();
  t.after(() => app.close());
  state.existingPhone = createInput.phone;
  state.duplicateAssignee = null;
  const response = await app.inject({
    method: 'POST', url: '/api/v1/enquiries/check-phone', headers, payload: { phone: createInput.phone },
  });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json().data, {
    exists: true, duplicate: { id: 'existing-enquiry', customerName: 'Existing Customer', assignedToName: null },
  });
});

test('phone check requires authentication and a valid phone', async (t) => {
  const { app, headers } = await fixture();
  t.after(() => app.close());
  const request = { method: 'POST' as const, url: '/api/v1/enquiries/check-phone' };
  assert.equal((await app.inject({ ...request, payload: { phone: createInput.phone } })).statusCode, 401);
  for (const payload of [{}, { phone: '123' }, { phone: '1'.repeat(16) }, { phone: ' '.repeat(10) }]) {
    assert.equal((await app.inject({ ...request, headers, payload })).statusCode, 400);
  }
});

test('create rejects an existing phone across branches without saving', async (t) => {
  const { app, headers, state } = await fixture('telecaller', 'another-branch');
  t.after(() => app.close());
  state.existingPhone = createInput.phone;
  const response = await app.inject({
    method: 'POST', url: '/api/v1/enquiries', headers, payload: createInput,
  });
  assert.equal(response.statusCode, 409);
  assert.equal(response.json().error.message, 'An enquiry with this phone number already exists');
  assert.equal(state.created, undefined);
});

test('create trims phone numbers before checking for duplicates', async (t) => {
  const { app, headers, state } = await fixture();
  t.after(() => app.close());
  state.existingPhone = createInput.phone;
  const response = await app.inject({
    method: 'POST', url: '/api/v1/enquiries', headers,
    payload: { ...createInput, phone: ` ${createInput.phone} ` },
  });
  assert.equal(response.statusCode, 409);
  assert.equal(state.created, undefined);
});

test('create saves the form relationships, notes, creator and assignee', async (t) => {
  const { app, headers, state } = await fixture();
  t.after(() => app.close());
  const response = await app.inject({ method: 'POST', url: '/api/v1/enquiries', headers, payload: {
    ...createInput, sourceId: 'source-1', serviceId: 'service-1', preferredCourseId: 'course-1',
    assignedToUserId: 'staff-2', createdByUserId: 'user-1', email: '',
    notes: '[Avg. KSEB Bill: 2000] Notes', address: 'Address\nDistrict/Panchayat: Example',
  } });
  assert.equal(response.statusCode, 201);
  assert.equal(response.json().data.id, 'enquiry-new');
  assert.equal(state.created?.branchId, 'selected-branch');
  assert.equal(state.created?.sourceId, 'source-1');
  assert.equal(state.created?.serviceId, 'service-1');
  assert.equal(state.created?.preferredCourseId, 'course-1');
  assert.equal(state.created?.status, 'NEW');
  assert.equal(state.created?.email, null);
  assert.equal(state.created?.createdByUserId, 'user-1');
  assert.equal(state.created?.assignedToUserId, 'staff-2');
  assert.equal(state.created?.assignedByUserId, 'user-1');
  assert.equal(state.created?.notes, '[Avg. KSEB Bill: 2000] Notes');
  assert.equal(state.created?.address, 'Address\nDistrict/Panchayat: Example');
});

for (const role of ['telecaller', 'manager', 'executive', 'branch manager']) {
  test(`${role} creation uses the user's branch`, async (t) => {
    const { app, headers, state } = await fixture(role);
    t.after(() => app.close());
    const response = await app.inject({ method: 'POST', url: '/api/v1/enquiries', headers, payload: createInput });
    assert.equal(response.statusCode, 201);
    assert.equal(state.created?.branchId, 'branch-1');
    assert.equal(state.created?.createdByUserId, 'user-1');
    if (role === 'telecaller') {
      assert.equal(state.created?.assignedToUserId, 'user-1');
      assert.equal(state.created?.assignedByUserId, 'user-1');
    }
  });
}

test('create requires a branch and validates phone, email and name', async (t) => {
  const { app, headers, state } = await fixture('admin', null);
  t.after(() => app.close());
  for (const payload of [
    { ...createInput, branchId: undefined }, { ...createInput, phone: '123' },
    { ...createInput, email: 'invalid' }, { ...createInput, candidateName: '' },
  ]) {
    const response = await app.inject({ method: 'POST', url: '/api/v1/enquiries', headers, payload });
    assert.equal(response.statusCode, 400);
  }
  assert.equal(state.created, undefined);
});

test('update clears optional fields without resetting status or changing assignment', async (t) => {
  const { app, headers, state } = await fixture();
  t.after(() => app.close());
  const response = await app.inject({ method: 'PATCH', url: '/api/v1/enquiries/enquiry-1', headers, payload: {
    email: '', notes: '', feedback: '', sourceId: null, serviceId: null, preferredCourseId: null,
    createdByUserId: 'other-user', assignedToUserId: 'other-user',
  } });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(state.updated, { email: null, notes: '', feedback: '', sourceId: null, serviceId: null, preferredCourseId: null });
});

test('telecallers cannot update or delete another user\'s enquiry', async (t) => {
  const { app, headers, state, enquiry } = await fixture('telecaller');
  t.after(() => app.close());
  enquiry.assignedToUserId = 'other-user';
  for (const method of ['PATCH', 'DELETE'] as const) {
    const response = await app.inject({ method, url: '/api/v1/enquiries/enquiry-1', headers, ...(method === 'PATCH' ? { payload: { notes: 'Changed' } } : {}) });
    assert.equal(response.statusCode, 403);
  }
  assert.equal(state.updated, undefined);
  assert.equal(state.deleted, false);
});

test('executives cannot delete unrelated enquiries', async (t) => {
  const { app, headers, state, enquiry } = await fixture('executive');
  t.after(() => app.close());
  enquiry.assignedToUserId = 'other-user';
  enquiry.createdByUserId = 'other-user';
  const response = await app.inject({ method: 'DELETE', url: '/api/v1/enquiries/enquiry-1', headers });
  assert.equal(response.statusCode, 403);
  assert.equal(state.deleted, false);
});

for (const role of ['admin', 'manager', 'telecaller', 'executive']) {
  test(`${role} retains the form's permitted deletion`, async (t) => {
    const { app, headers, state } = await fixture(role);
    t.after(() => app.close());
    const response = await app.inject({ method: 'DELETE', url: '/api/v1/enquiries/enquiry-1', headers });
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().success, true);
    assert.equal(state.deleted, true);
  });
}

test('missing records return 404 and mutation requests require login', async (t) => {
  const { app, headers, state } = await fixture();
  t.after(() => app.close());
  state.found = false;
  for (const method of ['PATCH', 'DELETE'] as const) {
    const response = await app.inject({ method, url: '/api/v1/enquiries/missing', headers, ...(method === 'PATCH' ? { payload: { notes: 'Changed' } } : {}) });
    assert.equal(response.statusCode, 404);
  }
  for (const method of ['POST', 'PATCH', 'DELETE'] as const) {
    const response = await app.inject({ method, url: method === 'POST' ? '/api/v1/enquiries' : '/api/v1/enquiries/enquiry-1' });
    assert.equal(response.statusCode, 401);
  }
});

test('Completed can be manually selected and then changed back', async (t) => {
  const { app, headers, state } = await fixture();
  t.after(() => app.close());
  for (const status of ['COMPLETED', 'FOLLOW_UP']) {
    const response = await app.inject({
      method: 'POST', url: '/api/v1/enquiries/enquiry-1/status', headers,
      payload: { status },
    });
    assert.equal(response.statusCode, 200);
    assert.equal(state.updated?.status, status);
  }
});

for (const status of ['FEASIBILITY_PAID', 'DOCUMENTS_COLLECTED', 'MNRE_REGISTRATION', 'LOAN_PROCESSING', 'INSTALLATION', 'RF_PAID', 'COMPLETION_CERTIFICATE']) {
  test(`manual feasibility update accepts ${status} with optional remarks`, async (t) => {
    const { app, headers, state } = await fixture();
    t.after(() => app.close());
    const response = await app.inject({
      method: 'POST', url: '/api/v1/enquiries/enquiry-1/feasibility-status', headers,
      payload: { status, remarks: '  Verified documents  ' },
    });
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().data.feasibilityStatus, status);
    assert.equal(response.json().data.feasibilityRemarks, 'Verified documents');
    assert.deepEqual(state.updated, { feasibilityStatus: status, feasibilityRemarks: 'Verified documents' });
  });
}

for (const remarks of [undefined, '', '   ']) {
  test(`feasibility remarks may be omitted or cleared: ${JSON.stringify(remarks)}`, async (t) => {
    const { app, headers, state } = await fixture();
    t.after(() => app.close());
    const response = await app.inject({
      method: 'POST', url: '/api/v1/enquiries/enquiry-1/feasibility-status', headers,
      payload: { status: 'RF_PAID', ...(remarks !== undefined ? { remarks } : {}) },
    });
    assert.equal(response.statusCode, 200);
    assert.equal(state.updated?.feasibilityRemarks, null);
  });
}

test('invalid feasibility input cannot write to an enquiry', async (t) => {
  const { app, headers, state } = await fixture();
  t.after(() => app.close());
  for (const payload of [{}, { status: 'NEW' }, { status: 'RF_PAID', remarks: 'x'.repeat(2001) }]) {
    const response = await app.inject({ method: 'POST', url: '/api/v1/enquiries/enquiry-1/feasibility-status', headers, payload });
    assert.equal(response.statusCode, 400);
    assert.equal(state.updated, undefined);
  }
});

test('feasibility updates require login and an existing enquiry', async (t) => {
  const { app, headers, state } = await fixture();
  t.after(() => app.close());
  const request = { method: 'POST' as const, url: '/api/v1/enquiries/enquiry-1/feasibility-status', payload: { status: 'INSTALLATION' } };
  assert.equal((await app.inject(request)).statusCode, 401);
  state.found = false;
  assert.equal((await app.inject({ ...request, headers })).statusCode, 404);
  assert.equal(state.updated, undefined);
});

test('staff can only update feasibility for enquiries they can view', async (t) => {
  const { app, headers, state, enquiry } = await fixture('telecaller');
  t.after(() => app.close());
  const request = { method: 'POST' as const, url: '/api/v1/enquiries/enquiry-1/feasibility-status', headers, payload: { status: 'DOCUMENTS_COLLECTED' } };
  enquiry.assignedToUserId = 'someone-else';
  assert.equal((await app.inject(request)).statusCode, 403);
  assert.equal(state.updated, undefined);
  enquiry.assignedToUserId = 'user-1';
  assert.equal((await app.inject(request)).statusCode, 200);
});
