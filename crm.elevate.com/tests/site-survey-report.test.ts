import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { canViewSiteSurveyReports } from '../src/features/site-survey-reports/permissions';
import { indiaDate, parseSurveyQuery, stageLabels, documentLabels, paymentLabels, surveyCSV, surveyMoney } from '../src/features/site-survey-reports/report-utils';
import type { SiteSurveyReport } from '../src/features/site-survey-reports/types';

function fixture(): SiteSurveyReport {
  return {
    filters: { from: '2026-12-01', to: '2026-12-02', dateBasis: 'survey', stage: 'SURVEY_COMPLETED', search: 'Customer' },
    rows: [{
      id: 'survey-1', surveyNumber: 'SUR-1', customerName: 'Customer, "A"\nHouse', phone: '09876543210', address: 'Site, Kerala',
      branchId: 'north', branchName: 'North', assignedToId: 'staff-1', assignedToName: 'Staff One', capacityId: '3kw', capacityName: '3 kW',
      surveyDate: '2026-11-30T18:30:00.000Z', dateInferred: false, stage: 'SURVEY_COMPLETED',
      documentStatus: 'pending', uploadedDocuments: 8, expectedDocuments: 9, missingDocuments: ['Geo tag'],
      grossValue: '1100.0001', netValue: '1000.0001', discount: '100.00', paidAmount: '400.00', collectedInPeriod: '100.00',
      outstandingAmount: '600.0001', creditAmount: '0.00', nextDueDate: '2026-11-30T18:30:00Z', paymentStatus: 'overdue',
      payments: [{ receiptNumber: 'R-1', amount: '100.00', paymentDate: '2026-12-02T18:29:59.999Z', paymentMode: 'Bank Transfer', inPeriod: true }],
    }],
    options: { branches: [{ id: 'north', name: 'North' }], staff: [{ id: 'staff-1', name: 'Staff One' }], capacities: [{ id: '3kw', name: '3 kW' }] },
    stageCounts: [{ stage: 'SURVEY_COMPLETED', count: 1 }],
    summary: { totalSurveys: 1, documentsPending: 1, installationInProgress: 0, installed: 0, cancelled: 0, collectedInPeriod: '100.00', totalPaid: '400.00', outstanding: '600.0001', overdue: '600.0001' },
    csv: { filename: 'site-survey-report-2026-12-01-2026-12-02.csv', headers: ['Survey ID', 'Customer', 'Stage', 'Current Outstanding', 'Receipt History'], rows: [['SUR-1', 'Customer, "A"\nHouse', 'SURVEY_COMPLETED', '600.0001', 'R-1: 100.00 on 2026-12-02']] },
  };
}

type Element = { type: unknown; props: Record<string, unknown> };
function load(file: string, mocks: Record<string, unknown>, globals: Record<string, unknown> = {}): Record<string, (...args: never[]) => unknown> {
  const exports: Record<string, (...args: never[]) => unknown> = {};
  const jsx = (type: unknown, props: Record<string, unknown>): unknown => typeof type === 'function' ? type(props) : { type, props };
  const code = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  runInNewContext(code, { exports, Date, console, URLSearchParams, ...globals, require: (name: string) => {
    if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx };
    if (name in mocks) return mocks[name];
    return new Proxy({}, { get: (_target, property) => String(property) });
  } });
  return exports;
}

function find(tree: unknown, predicate: (element: Element) => boolean): Element {
  if (Array.isArray(tree)) {
    for (const child of tree) { try { return find(child, predicate); } catch { /* Continue to siblings. */ } }
  } else if (tree && typeof tree === 'object' && 'props' in tree) {
    const element = tree as Element;
    if (predicate(element)) return element;
    return find(element.props.children, predicate);
  }
  throw new Error('Element not found');
}

test('all URL filters parse correctly and clearing optional selections does not retain stale filters', () => {
  const filters = parseSurveyQuery({ from: '2026-12-01', to: '2026-12-02', search: ' SUR-1 ', branchId: 'north', userId: 'staff-1', capacityId: '3kw', stage: 'INSTALLED', documentStatus: 'verified', paymentStatus: 'fully_paid', dateBasis: 'payment' });
  assert.equal(filters.search, 'SUR-1'); assert.equal(filters.stage, 'INSTALLED'); assert.equal(filters.dateBasis, 'payment');
  assert.equal(filters.branchId, 'north'); assert.equal(filters.userId, 'staff-1'); assert.equal(filters.capacityId, '3kw');
  const reset = parseSurveyQuery({ search: '', stage: '', documentStatus: '', paymentStatus: '', branchId: '', userId: '', capacityId: '' });
  assert.equal(reset.search, undefined); assert.equal(reset.stage, undefined); assert.equal(reset.branchId, undefined);
  assert.throws(() => parseSurveyQuery({ from: '2026-02-30' }));
  assert.throws(() => parseSurveyQuery({ from: '2026-12-04', to: '2026-12-01' }));
  assert.throws(() => parseSurveyQuery({ stage: 'INVALID' }));
});

test('India dates and monetary formatting preserve precision and do not concatenate amounts', () => {
  assert.equal(indiaDate('2026-11-30T18:30:00Z'), '2026-12-01');
  assert.equal(surveyMoney('600.0001'), '₹600.0001');
  assert.equal(surveyMoney('123456789012345.67'), '₹12,34,56,78,90,12,345.67');
  assert.equal(surveyMoney('-20.00'), '-₹20.00');
});

test('CSV uses server-supplied rows and applied filters, with correct escaping and formula protection', () => {
  const report = fixture();
  const csv = surveyCSV(report);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('"From (India)","2026-12-01"'));
  assert.ok(csv.includes('"Stage","SURVEY_COMPLETED"'));
  assert.ok(csv.includes('"Customer, ""A""\nHouse"'));
  assert.ok(csv.includes('"600.0001"'));
  assert.ok(csv.includes('R-1: 100.00 on 2026-12-02'));
  report.csv.rows[0][1] = '=SUM(A1:A2)';
  assert.ok(surveyCSV(report).includes('"\'=SUM(A1:A2)"'));
  report.csv.headers.push('Phone'); report.csv.rows[0].push('09876543210');
  assert.ok(surveyCSV(report).includes('"\'09876543210"'));
});

test('report visibility requires reporting and survey permissions', () => {
  assert.equal(canViewSiteSurveyReports({ role: 'manager', permissions: ['reports', 'projects'] }), true);
  assert.equal(canViewSiteSurveyReports({ role: 'telecaller', permissions: ['reports'] }), true);
  assert.equal(canViewSiteSurveyReports({ role: 'custom', permissions: ['reports'] }), false);
  assert.equal(canViewSiteSurveyReports({ role: 'custom', permissions: ['projects'] }), false);
});

test('filter form submits every operational and financial filter into the report URL', () => {
  const report = fixture();
  const exports = load('src/features/site-survey-reports/components/report-filters.tsx', {
    'next/link': { default: 'Link' }, '../report-utils': { stageLabels, documentLabels, paymentLabels },
  });
  const render = exports.SurveyReportFilters as unknown as (props: { query: object; options: object }) => Element;
  const tree = render({ query: report.filters, options: report.options });
  const form = find(tree, element => element.type === 'form');
  assert.equal(form.props.action, '/reports/site-survey'); assert.equal(form.props.method, 'get');
  for (const key of ['branchId', 'userId', 'capacityId', 'stage', 'documentStatus', 'paymentStatus', 'dateBasis']) {
    assert.ok(find(tree, element => element.type === 'select' && element.props.name === key));
  }
  assert.equal(find(tree, element => element.type === 'Link').props.href, '/reports/site-survey');
  assert.equal(find(tree, element => element.type === 'option' && element.props.value === 'north').props.children, 'North');
});

test('screen skips invalid queries and renders the exact filtered report snapshot', async () => {
  const report = fixture();
  const requests: unknown[] = [];
  const exports = load('src/features/site-survey-reports/components/report-screen.tsx', {
    'next/navigation': { unstable_rethrow() {} },
    '../report-utils': { indiaDate, parseSurveyQuery },
    '../api': { getSiteSurveyReport: async (filters: unknown) => { requests.push(filters); return report; } },
  });
  const render = exports.SiteSurveyReportScreen as unknown as (props: { query: object }) => Promise<Element>;
  const tree = await render({ query: report.filters });
  assert.equal(tree.type, 'SiteSurveyReportContent'); assert.equal(tree.props.report, report);
  const invalid = await render({ query: { from: '2026-12-04', to: '2026-12-01' } });
  assert.equal(requests.length, 1); assert.ok(find(invalid, element => element.props.role === 'alert'));
});

test('survey summary and CSV actions are rendered from the same scoped snapshot', () => {
  const report = fixture();
  const exports = load('src/features/site-survey-reports/components/site-survey-report-content.tsx', { '../report-utils': { stageLabels, surveyCSV } });
  const render = exports.SiteSurveyReportContent as unknown as (props: { report: SiteSurveyReport }) => Element;
  const tree = render({ report });
  assert.equal(find(tree, element => element.type === 'KpiCard' && element.props.title === 'Survey Records').props.value, 1);
  assert.equal(find(tree, element => element.type === 'SurveyReportActions').props.csv, surveyCSV(report));
  assert.equal(find(tree, element => element.type === 'SurveyPayments').props.report, report);
});

test('CSV download preserves the exact supplied content and refresh keeps the current URL', async () => {
  let downloaded: Blob | undefined; let refreshed = 0; let clicked = 0;
  const exports = load('src/features/site-survey-reports/components/report-actions.tsx', {
    react: { useTransition: () => [false, (callback: () => void) => callback()] },
    'next/navigation': { useRouter: () => ({ refresh: () => { refreshed++; } }) },
    sonner: { toast: { error: (message: string) => { throw new Error(message); } } },
  }, {
    Blob, URL: { createObjectURL: (blob: Blob) => { downloaded = blob; return 'blob:survey'; }, revokeObjectURL() {} },
    document: { createElement: () => ({ click: () => { clicked++; } }) },
  });
  const render = exports.SurveyReportActions as unknown as (props: { csv: string; filename: string }) => Element;
  const csv = surveyCSV(fixture()); const tree = render({ csv, filename: 'site-survey.csv' });
  (find(tree, element => element.type === 'Button' && element.props.children === 'Export CSV').props.onClick as () => void)();
  assert.equal(clicked, 1); assert.equal(await downloaded!.text(), csv.replace(/^\uFEFF/, ''));
  (find(tree, element => element.type === 'Button' && element.props.variant === 'outline').props.onClick as () => void)();
  assert.equal(refreshed, 1);
});

test('legacy Admission Payments URL redirects to Site Survey Reports and preserves URL filters', async () => {
  let destination = '';
  const exports = load('src/app/(sidebar)/reports/admission-payment/page.tsx', {
    'next/navigation': { redirect: (url: string) => { destination = url; throw new Error('redirect'); } },
  });
  const page = exports.default as unknown as (props: { searchParams: Promise<object> }) => Promise<never>;
  await assert.rejects(page({ searchParams: Promise.resolve({ from: '2026-12-01', to: '2026-12-02', stage: 'INSTALLED' }) }), /redirect/);
  assert.ok(destination.startsWith('/reports/site-survey?'));
  const query = new URLSearchParams(destination.split('?')[1]);
  assert.equal(query.get('stage'), 'INSTALLED'); assert.equal(query.get('from'), '2026-12-01');
});
