import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { financialCSV, financialDate, financialMoney, parseFinancialQuery } from '../src/features/financial-reports/report-utils';
import { canViewFinancialReport } from '../src/features/financial-reports/permissions';
import type { FinancialAnalysisReport } from '../src/features/financial-reports/types';

function report(): FinancialAnalysisReport {
  return { kind: 'income', title: 'Income Analysis', description: 'Payments', dateBasis: 'Payment Date (India)', generatedAt: '2026-03-03',
    filters: { from: '2026-01-01', to: '2026-03-02', paymentMode: 'UPI', search: 'Solar', sortBy: 'amount', sortOrder: 'asc' },
    metrics: [{ label: 'Payments', value: '0.30', money: true }], tables: [], options: { users: [], branches: [], paymentModes: ['UPI'], categories: [] },
    csv: { filename: 'income.csv', headers: ['Report'], rows: [['Payment Method', 'UPI'], ['Total', '0.30'], ['Solar, "Panels"\nRoof'], ['2026-02', '0.00']] } };
}

test('URL filters validate dates and choices, preserve literal search, and clear search and selections', () => {
  const invoice = parseFinancialQuery({ from: '2026-01-01', to: '2026-03-02', search: ' all ', status: 'PARTIALLY_PAID', branchId: 'north', sortBy: 'amount', sortOrder: 'asc' }, 'invoice');
  assert.equal(invoice.search, 'all'); assert.equal(invoice.status, 'PARTIALLY_PAID'); assert.equal(invoice.branchId, 'north'); assert.equal(invoice.sortBy, 'amount');
  const pending = parseFinancialQuery({ from: '', to: '', search: '', priority: '', paymentState: '', branchId: '' }, 'pending-payment');
  assert.equal(pending.search, undefined); assert.equal(pending.priority, undefined); assert.equal(pending.from, undefined);
  for (const invalid of [{ from: '2026-02-30' }, { from: '2026-03-03', to: '2026-01-01' }, { status: 'UNKNOWN' }]) assert.throws(() => parseFinancialQuery(invalid, 'invoice'));
  assert.throws(() => parseFinancialQuery({ priority: 'urgent' }, 'pending-payment'));
  const income = parseFinancialQuery({ paymentMode: 'UPI', category: 'Multiple services' }, 'income');
  assert.equal(income.paymentMode, 'UPI'); assert.equal(income.category, 'Multiple services');
});

test('India date formatting and large exact amounts retain precision', () => {
  assert.equal(financialDate(new Date('2026-01-01T18:30:00Z')), '2026-01-02');
  assert.equal(financialMoney('999999999999999.0001'), '₹99,99,99,99,99,99,999.0001');
  assert.equal(financialMoney('-0.30'), '-₹0.30');
});

test('CSV uses the supplied snapshot, includes zero months, and escapes quotes, multiline text and formulas', () => {
  const data = report();
  const csv = financialCSV(data);
  assert.ok(csv.startsWith('\uFEFF')); assert.ok(csv.includes('"Total","0.30"'));
  assert.ok(csv.includes('"Solar, ""Panels""\nRoof"')); assert.ok(csv.includes('"2026-02","0.00"'));
  data.csv.rows.push(['=HYPERLINK("https://example.com")'], ['-0.30']);
  const safe = financialCSV(data);
  assert.ok(safe.includes('"\'=HYPERLINK(""https://example.com"")"')); assert.ok(safe.includes('"-0.30"'));
});

test('all report entry points require reports permission and their actual source module', () => {
  assert.equal(canViewFinancialReport({ role: 'admin' }, 'invoice'), true);
  assert.equal(canViewFinancialReport({ permissions: ['reports', 'invoices'] }, 'income'), true);
  assert.equal(canViewFinancialReport({ permissions: ['reports', 'projects'] }, 'pending-payment'), true);
  assert.equal(canViewFinancialReport({ permissions: ['reports'] }, 'invoice'), false);
  assert.equal(canViewFinancialReport({ permissions: ['projects'] }, 'pending-payment'), false);
});

type Element = { type: unknown; props: Record<string, unknown> };
function load(file: string, mocks: Record<string, unknown>, globals: Record<string, unknown> = {}): Record<string, (...args: never[]) => unknown> {
  const exports: Record<string, (...args: never[]) => unknown> = {};
  const jsx = (type: unknown, props: Record<string, unknown>): unknown => typeof type === 'function' ? type(props) : { type, props };
  const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  runInNewContext(code, { exports, console, ...globals, require: (name: string) => {
    if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx };
    if (name in mocks) return mocks[name];
    return new Proxy({}, { get: (_target, property) => String(property) });
  } });
  return exports;
}
function find(tree: unknown, predicate: (element: Element) => boolean): Element {
  if (Array.isArray(tree)) for (const child of tree) { try { return find(child, predicate); } catch { /* Continue siblings. */ } }
  else if (tree && typeof tree === 'object' && 'props' in tree) {
    const element = tree as Element;
    if (predicate(element)) return element;
    return find(element.props.children, predicate);
  }
  throw new Error('Element not found');
}

test('filters submit date, search, priority and sorting together through a GET form', () => {
  const loaded = load('src/features/financial-reports/components/report-filters.tsx', {});
  const tree = loaded.FinancialReportFilters({ kind: 'pending-payment', query: { search: '', from: '2026-01-01', to: '2026-03-02', priority: 'high', sortBy: 'amount', sortOrder: 'asc' } } as never);
  const form = find(tree, element => element.type === 'form');
  assert.equal(form.props.method, 'get'); assert.equal(form.props.action, '/reports/pending-payment');
  assert.equal(find(tree, element => element.props.name === 'from').props.defaultValue, '2026-01-01');
  assert.equal(find(tree, element => element.props.name === 'search').props.defaultValue, '');
  assert.equal(find(tree, element => element.props.name === 'priority').props.defaultValue, 'high');
  assert.equal(find(tree, element => element.props.name === 'sortOrder').props.defaultValue, 'asc');
});

test('server screen sends parsed URL filters to API, renders returned snapshot, and shows validation errors without fetching', async () => {
  const data = report(); let sent: unknown; let calls = 0;
  const loaded = load('src/features/financial-reports/components/report-screen.tsx', {
    'next/navigation': { unstable_rethrow: () => {} },
    '../api': { getFinancialReport: async (kind: string, filters: unknown) => { calls++; sent = { kind, filters }; return data; } },
    '../report-utils': { displayedQuery: (query: unknown) => query, parseFinancialQuery },
  });
  const tree = await loaded.FinancialReportScreen({ kind: 'income', query: { from: '2026-01-01', to: '2026-03-02', paymentMode: 'UPI', sortBy: 'amount', sortOrder: 'asc' } } as never);
  assert.equal((sent as { filters: { paymentMode: string } }).filters.paymentMode, 'UPI');
  assert.equal(find(tree, element => element.type === 'FinancialReportContent').props.report, data);
  const invalid = await loaded.FinancialReportScreen({ kind: 'income', query: { from: 'wrong' } } as never);
  assert.equal(calls, 1); assert.ok(find(invalid, element => element.props.role === 'alert'));
});

test('download uses the rendered CSV and filename; refresh preserves URL and cleans up object URL', () => {
  let saved: unknown; let refreshes = 0; let cleaned = false;
  const link = { href: '', download: '', click: () => {} };
  const loaded = load('src/features/financial-reports/components/report-actions.tsx', {
    react: { useTransition: () => [false, (run: () => void) => run()] },
    'next/navigation': { useRouter: () => ({ refresh: () => { refreshes++; } }) },
  }, { Blob: class { constructor(parts: unknown) { saved = parts; } }, URL: { createObjectURL: () => 'blob:report', revokeObjectURL: () => { cleaned = true; } }, document: { createElement: () => link } });
  const csv = financialCSV(report());
  const tree = loaded.FinancialReportActions({ csv, filename: 'income.csv' } as never);
  (find(tree, element => element.props.children === 'Export CSV').props.onClick as () => void)();
  assert.equal((saved as string[])[0], csv); assert.equal(link.download, 'income.csv'); assert.equal(cleaned, true);
  (find(tree, element => element.props.children === 'Refresh').props.onClick as () => void)(); assert.equal(refreshes, 1);
});
