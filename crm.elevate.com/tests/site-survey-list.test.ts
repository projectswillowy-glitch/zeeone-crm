import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { z } from 'zod';
import { AdmissionGender } from '../src/types/admission';

type Node = { type?: unknown; props?: Record<string, any> };
const summary = {
  id: 'survey-1', admissionNumber: 'ADM-1', candidateName: 'Customer', mobileNumber: '1234567890',
  email: null, status: 'CONFIRMED', createdAt: new Date('2026-11-01'), timelineStep: 'MATERIAL_DISPATCHED',
  course: { id: 'capacity', name: '3 KW' }, assignedToUserId: 'staff', assignedTo: { id: 'staff', name: 'Surveyor' },
};

function nodes(tree: any): Node[] {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (!tree || typeof tree !== 'object') return [];
  return [tree, ...nodes(tree.props?.children)];
}

function loadComponent(file: string, mocks: Record<string, unknown>) {
  const exports: Record<string, any> = {};
  const jsx = (type: unknown, props: unknown) => ({ type, props });
  runInNewContext(ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText, {
    exports, console,
    require: (name: string) => name === 'react/jsx-runtime' ? { jsx, jsxs: jsx } : mocks[name]
      ?? new Proxy({}, { get: (_target, property) => String(property) }),
  });
  return exports;
}

async function pageFixture(role = 'admin', fetchDetail: (input: any) => Promise<any> = async () => ({ data: { success: false } })) {
  const states: any[] = [], effects: Array<() => void> = [], errors: string[] = [], requests: any[] = [];
  let cursor = 0;
  const page = loadComponent('src/app/(sidebar)/admissions/page.tsx', {
    react: {
      useState: (initial: unknown) => {
        const slot = cursor++;
        if (!(slot in states)) states[slot] = initial;
        return [states[slot], (value: any) => { states[slot] = typeof value === 'function' ? value(states[slot]) : value; }];
      },
      useEffect: (effect: () => void) => effects.push(effect),
      useCallback: (fn: unknown) => fn,
    },
    'next/navigation': { useRouter: () => ({ push() {}, replace() {} }), useSearchParams: () => ({ get: () => null }) },
    'next/dynamic': () => 'AdmissionFormDialog',
    '@/lib/auth-client': { authClient: { useSession: () => ({ data: { user: { role } } }) } },
    '@/hooks/use-debounce': { useDebounce: (value: unknown) => value },
    '@/server/actions/admission-actions': {
      getAdmissions: async (input: any) => {
        requests.push(input);
        return { data: { success: true, data: { admissions: [summary], currentPage: input.page, totalCount: 45, totalPages: Math.ceil(45 / input.limit) } } };
      },
      getCoursesForAdmission: async () => ({ data: { success: true, data: [] } }),
      getEnquirySourcesForAdmission: async () => ({ data: { success: true, data: [] } }),
      getAdmissionById: fetchDetail,
    },
    sonner: { toast: { error: (message: string) => errors.push(message) } },
  });
  const render = () => { cursor = 0; effects.length = 0; return page.default(); };
  render();
  for (const effect of [...effects]) effect();
  await new Promise(resolve => setImmediate(resolve));
  return { render, errors, requests, effects };
}

test('survey list renders summary rows in desktop and mobile views with pagination', async () => {
  const fixture = await pageFixture();
  const all = nodes(fixture.render());
  const mobile = all.find(node => node.type === 'AdmissionMobileCard')!;
  assert.equal(mobile.props!.admission, summary);
  assert.ok(all.some(node => node.type === 'TableRow' && node.props?.onClick));
  assert.ok(JSON.stringify(all).includes('Dispatched'));
  const paging = all.find(node => node.type === 'DataTablePagination')!.props!;
  assert.equal(paging.currentPage, 1);
  assert.equal(paging.pageSize, 10);
  assert.equal(paging.totalPages, 5);
  assert.equal(paging.totalRecords, 45);
  paging.onPageChange(2);
  fixture.render();
  for (const effect of [...fixture.effects]) effect();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(fixture.requests.at(-1).page, 2);
});

test('Edit opens only after full survey details arrive, including notes and document data', async () => {
  let complete!: (value: any) => void;
  const detailRequests: any[] = [];
  const fixture = await pageFixture('admin', input => {
    detailRequests.push(input);
    return new Promise(resolve => { complete = resolve; });
  });
  const mobile = nodes(fixture.render()).find(node => node.type === 'AdmissionMobileCard')!;
  const pending = mobile.props!.onEdit(summary);
  assert.equal(detailRequests[0].id, summary.id);
  assert.ok(!nodes(fixture.render()).some(node => node.type === 'AdmissionFormDialog' && node.props?.mode === 'edit'));
  const fullSurvey = { ...summary, address: 'Full site address', agentCommission: 125, courseId: 'capacity',
    additionalNotes: '{"timelineStep":"MATERIAL_DISPATCHED","documents":{"geoTag":"site.jpg"}}' };
  complete({ data: { success: true, data: fullSurvey } });
  await pending;
  const dialog = nodes(fixture.render()).find(node => node.type === 'AdmissionFormDialog' && node.props?.mode === 'edit')!;
  assert.equal(dialog.props!.open, true);
  assert.equal(dialog.props!.admission, fullSurvey);
  assert.equal(dialog.props!.admission.address, 'Full site address');
  assert.ok(dialog.props!.admission.additionalNotes.includes('site.jpg'));
});

for (const failure of ['response', 'network']) {
  test(`Edit keeps the form closed when details fail: ${failure}`, async () => {
    const fixture = await pageFixture('admin', async () => {
      if (failure === 'network') throw new Error('Network unavailable');
      return { serverError: 'Access denied' };
    });
    const mobile = nodes(fixture.render()).find(node => node.type === 'AdmissionMobileCard')!;
    await mobile.props!.onEdit(summary);
    assert.ok(fixture.errors.includes('Could not load survey details.'));
    assert.ok(!nodes(fixture.render()).some(node => node.props?.mode === 'edit'));
  });
}

test('non-admin edit remains blocked without fetching full details', async () => {
  let calls = 0;
  const fixture = await pageFixture('telecaller', async () => { calls++; return {}; });
  const mobile = nodes(fixture.render()).find(node => node.type === 'AdmissionMobileCard')!;
  await mobile.props!.onEdit(summary);
  assert.equal(calls, 0);
  assert.ok(fixture.errors[0].includes('Only administrators'));
});

test('mobile stage badges use the summary stage, with completed status taking precedence', () => {
  const { AdmissionMobileCard } = loadComponent('src/components/admission/admission-mobile-card.tsx', {
    react: { memo: (component: unknown) => component },
  });
  for (const [stage, label] of [['DOCUMENTS_VERIFIED', 'Docs Verified'], ['MATERIAL_DISPATCHED', 'Dispatched'],
    ['INSTALLATION_IN_PROGRESS', 'Installing'], ['INSTALLED', 'Installed ✓'], [null, 'Survey Recorded']] as const) {
    const tree = AdmissionMobileCard({ admission: { ...summary, timelineStep: stage }, formatDate: () => 'Nov 1' });
    assert.ok(JSON.stringify(tree).includes(label));
  }
  const tree = AdmissionMobileCard({ admission: { ...summary, status: 'COMPLETED', timelineStep: null }, formatDate: () => 'Nov 1' });
  assert.ok(JSON.stringify(tree).includes('Installed ✓'));
});

test('the edit form initializes full fields and preserves documents and stage on save', async () => {
  const states: any[] = [], effects: Array<() => void> = [], updates: any[] = [];
  let cursor = 0, values: Record<string, any> | undefined;
  const fullSurvey = { ...summary, address: 'Full site address', courseId: 'capacity', agentCommission: 125,
    additionalNotes: JSON.stringify({ residenceType: 'commercial', documents: { geoTag: 'site.jpg' },
      notes: 'Retain these notes', timelineStep: 'MATERIAL_DISPATCHED' }) };
  const module = loadComponent('src/components/admission-form-dialog.tsx', {
    react: {
      useState: (initial: unknown) => {
        const slot = cursor++;
        if (!(slot in states)) states[slot] = initial;
        return [states[slot], (value: any) => { states[slot] = typeof value === 'function' ? value(states[slot]) : value; }];
      },
      useRef: (initial: unknown) => ({ current: initial }),
      useEffect: (effect: () => void) => effects.push(effect),
    },
    zod: { z }, '@/types/admission': { AdmissionGender },
    '@hookform/resolvers/zod': { zodResolver: () => undefined },
    'react-hook-form': { useForm: ({ defaultValues }: any) => {
      values ||= defaultValues;
      return { control: {}, formState: { errors: {} }, watch: (key: string) => values![key],
        getValues: (key: string) => values![key], handleSubmit: (fn: any) => () => fn(values), reset() {} };
    } },
    'next-safe-action/hooks': { useAction: (action: string) => ({ isExecuting: false,
      execute: (payload: any) => { if (action === 'update') updates.push(payload); } }) },
    '@/server/actions/admission-actions': { createAdmission: 'create', updateAdmission: 'update' },
    '@/lib/auth-client': { authClient: { getSession: async () => ({ data: { user: { role: 'admin' } } }) } },
    '@/lib/utils': { cn: (...parts: string[]) => parts.filter(Boolean).join(' '), formatCurrency: String },
    sonner: { toast: { error: (message: string) => { throw new Error(message); } } },
  });
  const render = () => {
    cursor = 0; effects.length = 0;
    return module.AdmissionFormDialog({ admission: fullSurvey, mode: 'edit', open: true,
      courses: [{ id: 'capacity', name: '3 KW', courseFee: 1000 }], enquirySources: [] });
  };
  render();
  for (const effect of [...effects]) effect();
  await new Promise(resolve => setImmediate(resolve));
  const tree = render();
  assert.equal(values!.address, 'Full site address');
  assert.equal(values!.courseId, 'capacity');
  assert.equal(values!.agentCommission, 125);
  await nodes(tree).find(node => node.type === 'form')!.props!.onSubmit();
  assert.equal(updates.length, 1);
  assert.equal(updates[0].address, 'Full site address');
  const notes = JSON.parse(updates[0].additionalNotes);
  assert.equal(notes.documents.geoTag, 'site.jpg');
  assert.equal(notes.notes, 'Retain these notes');
  assert.equal(notes.residenceType, 'commercial');
  assert.equal(notes.timelineStep, 'MATERIAL_DISPATCHED');
});
