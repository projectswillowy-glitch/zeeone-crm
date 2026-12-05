import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import type { BranchReport } from '../src/types/reports';
import { branchMoney, branchReportCSV, indiaDateKey, parseBranchQuery } from '../src/features/branch-reports/report-utils';
import { canViewBranchAnalytics } from '../src/features/branch-reports/permissions';

function fixture(): BranchReport {
  const period = { from: new Date('2026-12-01T00:00:00+05:30'), to: new Date('2026-12-02T23:59:59.999+05:30') };
  return {
    filters: { dateRange: period, search: 'North' },
    performance: [{ branchId: 'north', branchName: 'North, "Main"\nOffice', totalEnquiries: 3, newEnquiries: 2, totalAdmissions: 2,
      conversionRate: 66.7, totalRevenue: '0.30', activeStudents: 2, averageEnquiryValue: '0.10', period }],
    summary: { totalEnquiries: 3, newEnquiries: 2, totalSurveys: 2, totalRevenue: '0.30', conversionRate: 66.7 },
    totalBranches: 1, topPerformingBranch: 'North, "Main"\nOffice', topPerformingBranchId: 'north',
    enquiryDistribution: [{ branchId: 'north', branchName: 'North, "Main"\nOffice', enquiryCount: 3, percentage: 100, coursePreferences: [] }],
  };
}

type Element = { type: string; props: Record<string, unknown> };
function load(file: string, mocks: Record<string, unknown>, globals: Record<string, unknown> = {}): Record<string, (...args: never[]) => unknown> {
  const exports: Record<string, (...args: never[]) => unknown> = {};
  const jsx = (type: string, props: Record<string, unknown>): Element => ({ type, props });
  const code = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  runInNewContext(code, { exports, console, Date, ...globals, require: (name: string) => {
    if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx };
    if (name in mocks) return mocks[name];
    return new Proxy({}, { get: (_target, property) => String(property) });
  } });
  return exports;
}

function find(tree: unknown, predicate: (element: Element) => boolean): Element {
  if (Array.isArray(tree)) {
    for (const child of tree) {
      try { return find(child, predicate); } catch { /* Continue to siblings. */ }
    }
  } else if (tree && typeof tree === 'object' && 'props' in tree) {
    const element = tree as Element;
    if (predicate(element)) return element;
    return find(element.props.children, predicate);
  }
  throw new Error('Element not found');
}

test('URL filters preserve selected dates, trim search, support clearing, and validate real calendar dates', () => {
  const filters = parseBranchQuery({ from: '2026-12-01', to: '2026-12-02', search: ' North ', branchId: 'north' });
  assert.equal(filters.search, 'North');
  assert.equal(filters.branchId, 'north');
  assert.equal(filters.dateRange!.from.toISOString(), '2026-11-30T18:30:00.000Z');
  assert.equal(indiaDateKey(filters.dateRange!.to), '2026-12-02');
  assert.equal(parseBranchQuery({ search: '' }).search, undefined);
  assert.throws(() => parseBranchQuery({ from: '2026-02-30' }));
  assert.throws(() => parseBranchQuery({ from: '2026-12-03', to: '2026-12-02' }));
});

test('money formatting and CSV retain cents, applied period, weighted totals, special characters and large amounts', () => {
  assert.equal(branchMoney('123456789012345.67'), '₹12,34,56,78,90,12,345.67');
  assert.equal(branchMoney('0.30'), '₹0.30');
  const csv = branchReportCSV(JSON.parse(JSON.stringify(fixture())));
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('"From (India)","2026-12-01"'));
  assert.ok(csv.includes('"To (India)","2026-12-02"'));
  assert.ok(csv.includes('"North, ""Main""\nOffice","3","2","2","66.7","0.30","2","0.10"'));
  assert.ok(csv.includes('"Total","3","2","2","66.7","0.30"'));
  const report = fixture();
  report.performance[0].branchName = '=SUM(A1:A2)';
  assert.ok(branchReportCSV(report).includes('"\'=SUM(A1:A2)"'));
});

test('branch visibility follows reports permissions and keeps telecaller cross-branch analytics unavailable', () => {
  assert.equal(canViewBranchAnalytics({ role: 'manager', permissions: ['reports'] }), true);
  assert.equal(canViewBranchAnalytics({ role: 'accounts', permissions: ['reports'] }), true);
  assert.equal(canViewBranchAnalytics({ role: 'custom', permissions: [] }), false);
  assert.equal(canViewBranchAnalytics({ role: 'telecaller', permissions: ['reports'] }), false);
});

test('screen passes the exact applied report to rendering and skips fetching when dates are invalid', async () => {
  const requests: unknown[] = [];
  const report = fixture();
  const exports = load('src/features/branch-reports/components/branch-report-screen.tsx', {
    'next/navigation': { unstable_rethrow() {} },
    '@/features/branch-reports/report-utils': { indiaDateKey, parseBranchQuery },
    '@/features/branch-reports/api': { getBranchAnalytics: async (filters: unknown) => { requests.push(filters); return report; } },
  });
  const screen = exports.BranchReportScreen as unknown as (props: { query: object }) => Promise<Element>;
  const rendered = await screen({ query: { from: '2026-12-01', to: '2026-12-02', search: 'North' } });
  assert.equal(rendered.type, 'BranchReportContent');
  assert.equal(rendered.props.reportData, report);
  assert.equal(requests.length, 1);
  const invalid = await screen({ query: { from: '2026-12-05', to: '2026-12-02' } });
  assert.equal(requests.length, 1);
  assert.ok(find(invalid, element => element.props.role === 'alert'));
});

test('rendered collections and CSV are built from the same applied report snapshot', () => {
  const report = JSON.parse(JSON.stringify(fixture())) as BranchReport;
  const exports = load('src/components/reports/branch/branch-report-content.tsx', {
    '@/features/branch-reports/report-utils': { branchMoney, branchReportCSV, indiaDateKey },
  });
  const render = exports.BranchReportContent as unknown as (props: { reportData: BranchReport; filters: null }) => Element;
  const tree = render({ reportData: report, filters: null });
  assert.equal(find(tree, element => element.type === 'KpiCard' && element.props.title === 'Collections').props.value, '₹0.30');
  assert.equal(find(tree, element => element.type === 'KpiCard' && element.props.title === 'Survey Conversion').props.value, '66.7%');
  assert.equal(find(tree, element => element.type === 'BranchReportActions').props.csv, branchReportCSV(report));
});

test('native filter form submits branch search and dates into the report URL and exposes reset', () => {
  const exports = load('src/features/branch-reports/components/branch-report-filters.tsx', { 'next/link': { default: 'Link' } });
  const render = exports.BranchReportFilters as unknown as (props: { query: object }) => Element;
  const tree = render({ query: { from: '2026-12-01', to: '2026-12-02', search: 'North', branchId: 'north' } });
  const form = find(tree, element => element.type === 'form');
  assert.equal(form.props.action, '/reports/branch');
  assert.equal(form.props.method, 'get');
  for (const [name, value] of Object.entries({ from: '2026-12-01', to: '2026-12-02', search: 'North' })) {
    assert.equal(find(tree, element => element.type === 'Input' && element.props.name === name).props.defaultValue, value);
  }
  assert.equal(find(tree, element => element.type === 'Link').props.href, '/reports/branch');
});

test('CSV action downloads the supplied report snapshot and refreshes the current URL', async () => {
  let blob: Blob | undefined;
  let downloads = 0;
  let refreshed = 0;
  let revoked = false;
  const exports = load('src/features/branch-reports/components/branch-report-actions.tsx', {
    react: { useTransition: () => [false, (callback: () => void) => callback()] },
    'next/navigation': { useRouter: () => ({ refresh: () => { refreshed++; } }) },
    sonner: { toast: { error: (message: string) => { throw new Error(message); } } },
  }, {
    Blob,
    URL: { createObjectURL(value: Blob) { blob = value; return 'blob:report'; }, revokeObjectURL() { revoked = true; } },
    document: { createElement: () => ({ click: () => { downloads++; } }) },
  });
  const csv = branchReportCSV(fixture());
  const actions = exports.BranchReportActions as unknown as (props: { csv: string; filename: string }) => Element;
  const tree = actions({ csv, filename: 'branch-report.csv' });
  const button = find(tree, element => element.type === 'Button' && !!element.props.onClick && Array.isArray(element.props.children) && element.props.children.includes('Export CSV'));
  (button.props.onClick as () => void)();
  assert.equal(downloads, 1);
  assert.equal(revoked, true);
  assert.equal(await blob!.text(), csv.replace(/^\uFEFF/, ''));
  const refresh = find(tree, element => element.type === 'Button' && element !== button);
  (refresh.props.onClick as () => void)();
  assert.equal(refreshed, 1);
});
