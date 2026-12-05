import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { canViewExpenseAnalysis } from '../src/features/expense-reports/permissions';
import { categoryLabels, expenseCSV, expenseDateKey, expenseMoney, parseExpenseQuery } from '../src/features/expense-reports/report-utils';
import type { ExpenseAnalysisReport } from '../src/features/expense-reports/types';

function fixture(): ExpenseAnalysisReport {
  const monthlyTrend = [
    { month: '2026-01', amount: '0.10', transactionCount: 1 },
    { month: '2026-02', amount: '0.00', transactionCount: 0 },
    { month: '2026-03', amount: '0.20', transactionCount: 1 },
  ];
  const transactions = [
    { id: 'exp-2', title: 'Travel, "Fuel"\nSite Visit', description: 'Car travel', notes: 'Receipt attached', expenseDate: '2026-03-02T18:29:59.999Z', amount: '0.20', category: 'TRAVEL' as const, categoryName: 'Travel', recordedById: 'staff-a', recordedByName: 'Staff A', recorderBranchId: 'north', recorderBranchName: 'North' },
    { id: 'exp-1', title: 'Taxi', description: '', notes: '', expenseDate: '2025-12-31T18:30:00Z', amount: '0.10', category: 'TRAVEL' as const, categoryName: 'Travel', recordedById: 'staff-a', recordedByName: 'Staff A', recorderBranchId: 'north', recorderBranchName: 'North' },
  ];
  return {
    filters: { from: '2026-01-01', to: '2026-03-02', category: 'TRAVEL', userId: 'staff-a', branchId: 'north', sortBy: 'date', sortOrder: 'desc' },
    transactions, summary: { totalExpenses: '0.30', averageExpense: '0.15', transactionCount: 2, categoryCount: 1, recorderCount: 1, topCategory: 'Travel' },
    categories: [{ category: 'TRAVEL', categoryName: 'Travel', amount: '0.30', transactionCount: 2, percentage: 100, averageExpense: '0.15', monthlyTrend }],
    recordedBy: [{ userId: 'staff-a', userName: 'Staff A', amount: '0.30', transactionCount: 2, percentage: 100 }], monthlyTrend,
    options: { users: [{ id: 'staff-a', name: 'Staff A' }], branches: [{ id: 'north', name: 'North' }], categories: [{ id: 'TRAVEL', name: 'Travel' }] },
    csv: { filename: 'expense-analysis-2026-01-01-2026-03-02.csv', headers: ['Expense ID', 'Expense Date (India)', 'Title', 'Description', 'Notes', 'Category', 'Amount (INR)', 'Recorded By', "Recorder's Current Branch"],
      rows: transactions.map(row => [row.id, expenseDateKey(row.expenseDate), row.title, row.description, row.notes, row.categoryName, row.amount, row.recordedByName, row.recorderBranchName]) },
  };
}

type Element = { type: unknown; props: Record<string, unknown> };
function load(file: string, mocks: Record<string, unknown>, globals: Record<string, unknown> = {}): Record<string, (...args: never[]) => unknown> {
  const exports: Record<string, (...args: never[]) => unknown> = {};
  const jsx = (type: unknown, props: Record<string, unknown>): unknown => typeof type === 'function' ? type(props) : { type, props };
  const code = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  runInNewContext(code, { exports, Date, console, ...globals, require: (name: string) => {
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

test('URL filters use server keys, preserve sort, clear all selections, and reject invalid dates/categories', () => {
  const parsed = parseExpenseQuery({ from: '2026-01-01', to: '2026-03-02', search: ' Fuel ', category: 'TRAVEL', userId: 'staff-a', branchId: 'north', sortBy: 'amount', sortOrder: 'asc' });
  assert.equal(parsed.search, 'Fuel'); assert.equal(parsed.userId, 'staff-a'); assert.equal(parsed.category, 'TRAVEL');
  assert.equal(parsed.sortBy, 'amount'); assert.equal(parsed.sortOrder, 'asc');
  const reset = parseExpenseQuery({ search: '', category: '', userId: '', branchId: '' });
  assert.equal(reset.category, undefined); assert.equal(reset.search, undefined); assert.equal(reset.userId, undefined);
  assert.equal(parseExpenseQuery({ search: 'all' }).search, 'all');
  assert.throws(() => parseExpenseQuery({ from: '2026-02-30' }));
  assert.throws(() => parseExpenseQuery({ from: '2026-03-03', to: '2026-03-02' }));
  assert.throws(() => parseExpenseQuery({ category: 'UNKNOWN' }));
});

test('date and currency formatting preserve India calendar dates and decimal precision', () => {
  assert.equal(expenseDateKey('2025-12-31T18:30:00Z'), '2026-01-01');
  assert.equal(expenseDateKey('2026-03-02T18:29:59.999Z'), '2026-03-02');
  assert.equal(expenseMoney('123456789012345.0001'), '₹12,34,56,78,90,12,345.0001');
  assert.equal(expenseMoney('0.30'), '₹0.30');
});

test('CSV preserves exact filtered totals, transaction order, zero months, group summaries, and text escaping', () => {
  const report = fixture(); const csv = expenseCSV(report);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('"Category","TRAVEL"')); assert.ok(csv.includes('"Recorded By","staff-a"'));
  assert.ok(csv.includes('"Total Expenses (INR)","0.30"'));
  assert.ok(csv.includes('"Travel, ""Fuel""\nSite Visit"'));
  assert.ok(csv.indexOf('"exp-2"') < csv.indexOf('"exp-1"'));
  assert.ok(csv.includes('"2026-02","0.00","0"'));
  assert.ok(csv.includes('"Travel","2026-02","0.00","0"'));
  assert.ok(csv.includes('"Staff A","0.30","2","100"'));
  report.csv.rows[0][2] = '=SUM(A1:A2)';
  assert.ok(expenseCSV(report).includes('"\'=SUM(A1:A2)"'));
});

test('report visibility requires expense and reporting permissions', () => {
  assert.equal(canViewExpenseAnalysis({ role: 'accounts', permissions: ['reports', 'expenses'] }), true);
  assert.equal(canViewExpenseAnalysis({ role: 'manager', permissions: ['reports', 'expenses'] }), true);
  assert.equal(canViewExpenseAnalysis({ role: 'telecaller', permissions: ['reports', 'expenses'] }), true);
  assert.equal(canViewExpenseAnalysis({ role: 'custom', permissions: ['reports'] }), false);
  assert.equal(canViewExpenseAnalysis({ role: 'custom', permissions: ['expenses'] }), false);
});

test('filter form submits search, category, recorder, branch, dates and transaction sorting into the URL', () => {
  const report = fixture();
  const exports = load('src/features/expense-reports/components/report-filters.tsx', { 'next/link': { default: 'Link' }, '../report-utils': { categoryLabels } });
  const render = exports.ExpenseReportFilters as unknown as (props: { query: object; options: object }) => Element;
  const tree = render({ query: report.filters, options: report.options });
  const form = find(tree, element => element.type === 'form');
  assert.equal(form.props.action, '/reports/expense'); assert.equal(form.props.method, 'get');
  for (const name of ['category', 'userId', 'branchId', 'sortBy', 'sortOrder']) assert.ok(find(tree, element => element.type === 'select' && element.props.name === name));
  assert.equal(find(tree, element => element.type === 'Input' && element.props.name === 'from').props.defaultValue, '2026-01-01');
  assert.equal(find(tree, element => element.type === 'Link').props.href, '/reports/expense');
});

test('screen renders the exact filtered snapshot and shows a recoverable error without fetching invalid dates', async () => {
  const report = fixture(); let calls = 0;
  const exports = load('src/features/expense-reports/components/report-screen.tsx', {
    'next/navigation': { unstable_rethrow() {} }, '../report-utils': { expenseDateKey, parseExpenseQuery },
    '../api': { getExpenseAnalysis: async () => { calls++; return report; } },
  });
  const render = exports.ExpenseReportScreen as unknown as (props: { query: object }) => Promise<Element>;
  const tree = await render({ query: report.filters }); assert.equal(tree.props.report, report);
  const invalid = await render({ query: { from: 'invalid' } });
  assert.equal(calls, 1); assert.ok(find(invalid, element => element.props.role === 'alert'));
});

test('summaries, detail transactions, monthly views, and export all receive the same report snapshot', () => {
  const report = fixture();
  const exports = load('src/features/expense-reports/components/expense-report-content.tsx', { '../report-utils': { expenseCSV, expenseMoney } });
  const render = exports.ExpenseAnalysisContent as unknown as (props: { report: ExpenseAnalysisReport }) => Element;
  const tree = render({ report });
  assert.equal(find(tree, element => element.type === 'KpiCard' && element.props.title === 'Total Expenses').props.value, '₹0.30');
  assert.equal(find(tree, element => element.type === 'ExpenseTransactionTable').props.transactions, report.transactions);
  assert.equal(find(tree, element => element.type === 'ExpenseMonthlyTrends').props.report, report);
  assert.equal(find(tree, element => element.type === 'ExpenseReportActions').props.csv, expenseCSV(report));
});

test('monthly trend view renders zero-spend months and detail table keeps transaction date order', () => {
  const report = fixture();
  const monthly = load('src/features/expense-reports/components/monthly-trends.tsx', { '../report-utils': { expenseMoney } });
  const renderMonthly = monthly.ExpenseMonthlyTrends as unknown as (props: { report: ExpenseAnalysisReport }) => Element;
  const table = find(renderMonthly({ report }), element => element.type === 'ExpenseReportTable');
  const rows = table.props.rows as { id: string; cells: unknown[] }[];
  assert.equal(rows[1].id, '2026-02'); assert.equal(rows[1].cells[1], '₹0.00');
  const detail = load('src/features/expense-reports/components/transaction-table.tsx', { '../report-utils': { expenseMoney, expenseDateKey }, 'next/link': { default: 'Link' } });
  const renderDetail = detail.ExpenseTransactionTable as unknown as (props: { transactions: object[] }) => Element;
  const details = renderDetail({ transactions: report.transactions });
  assert.deepEqual(Array.from(details.props.rows as { id: string }[], row => row.id), ['exp-2', 'exp-1']);
});

test('CSV download uses the supplied snapshot and refresh keeps the current report URL', async () => {
  let blob: Blob | undefined; let refreshed = 0; let clicked = 0;
  const exports = load('src/features/expense-reports/components/report-actions.tsx', {
    react: { useTransition: () => [false, (callback: () => void) => callback()] },
    'next/navigation': { useRouter: () => ({ refresh: () => { refreshed++; } }) },
    sonner: { toast: { error: (message: string) => { throw new Error(message); } } },
  }, {
    Blob, URL: { createObjectURL: (value: Blob) => { blob = value; return 'blob:expense'; }, revokeObjectURL() {} },
    document: { createElement: () => ({ click: () => { clicked++; } }) },
  });
  const render = exports.ExpenseReportActions as unknown as (props: { csv: string; filename: string }) => Element;
  const csv = expenseCSV(fixture()); const tree = render({ csv, filename: 'expense.csv' });
  (find(tree, element => element.type === 'Button' && element.props.children === 'Export CSV').props.onClick as () => void)();
  assert.equal(clicked, 1); assert.equal(await blob!.text(), csv.replace(/^\uFEFF/, ''));
  (find(tree, element => element.type === 'Button' && element.props.variant === 'outline').props.onClick as () => void)();
  assert.equal(refreshed, 1);
});
