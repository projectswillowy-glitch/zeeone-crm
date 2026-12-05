import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { defaultTelecallerRange, telecallerCSV, telecallerFilters } from '../src/lib/telecaller-report';
import type { TelecallerFilters } from '../src/lib/telecaller-report';
import type { TelecallerReport } from '../src/types/reports';
import type { TelecallerReportState } from '../src/features/telecaller-reports/use-telecaller-report';

test('filter payload uses server keys, supports clearing search and branch, and applies new dates', () => {
  const dateRange = defaultTelecallerRange(new Date('2026-12-02T12:00:00+05:30'));
  const filters = telecallerFilters(dateRange, 'real-branch-id', ' Alice ');
  assert.equal(filters.branchId, 'real-branch-id');
  assert.equal(filters.search, 'Alice');
  assert.equal(filters.dateRange, dateRange);
  assert.deepEqual(telecallerFilters(undefined, 'all', ''), { dateRange: undefined, branchId: undefined, search: undefined });
  assert.equal((dateRange.to.getTime() - dateRange.from.getTime()) / 86400000, 29);
  assert.equal(telecallerFilters(dateRange, 'all', '', 'staff-a').userId, 'staff-a');
  assert.equal(telecallerFilters(dateRange, 'all', '', 'all').userId, undefined);
});

type Node = { type: string; props: Record<string, unknown> & { children?: unknown } };
type Slot = { value?: unknown; deps?: unknown[]; cleanup?: () => void };
type ReportResult = { data: TelecallerReport };

function sampleReport(filters: TelecallerFilters): TelecallerReport {
  const staff = [{ id: 'a', name: 'Alice', branch: 'north' }, { id: 'b', name: 'Bob', branch: 'south' }].filter(person =>
    (!filters.userId || filters.userId === person.id) && (!filters.branchId || filters.branchId === person.branch) &&
    (!filters.search || person.name.toLowerCase().includes(filters.search.toLowerCase())));
  return {
    filters: JSON.parse(JSON.stringify(filters)),
    branches: [{ id: 'north', name: 'North' }, { id: 'south', name: 'South' }],
    performance: staff.map(person => ({ telecallerId: person.id, telecallerName: person.name, totalEnquiries: 10,
      callsMade: 4, conversions: 2, conversionRate: 20, averageCallDuration: 3, followUpCompletion: 50,
      responseTime: null, uncontactedEnquiries: 1, period: filters.dateRange! })),
    enquiryStats: staff.map(person => ({ telecallerId: person.id, telecallerName: person.name, newEnquiries: 10,
      contactedEnquiries: 0, interestedEnquiries: 0, enrolledEnquiries: 2, droppedEnquiries: 0, statusDistribution: [] })),
    totalTelecallers: staff.length, topPerformer: staff[0]?.name || 'None',
  };
}

function harness() {
  const slots: Slot[] = [];
  let cursor = 0;
  let downloads = 0;
  let timerId = 0;
  const effects: Array<() => void> = [];
  const timers = new Map<number, () => void>();
  const requests: TelecallerFilters[] = [];
  const exportsRequested: TelecallerFilters[] = [];
  const responses: Promise<ReportResult>[] = [];
  const same = (a?: unknown[], b?: unknown[]) => !!a && !!b && a.length === b.length && a.every((item, i) => Object.is(item, b[i]));
  const react = {
    useState(initial: unknown) {
      const index = cursor++;
      if (!slots[index]) slots[index] = { value: typeof initial === 'function' ? initial() : initial };
      return [slots[index].value, (value: unknown) => { slots[index].value = typeof value === 'function' ? value(slots[index].value) : value; }];
    },
    useRef(initial: unknown) {
      const index = cursor++;
      if (!slots[index]) slots[index] = { value: { current: initial } };
      return slots[index].value;
    },
    useCallback(callback: unknown, deps: unknown[]) {
      const index = cursor++;
      if (!same(slots[index]?.deps, deps)) slots[index] = { value: callback, deps };
      return slots[index].value;
    },
    useEffect(effect: () => (() => void) | undefined, deps: unknown[]) {
      const index = cursor++;
      if (!same(slots[index]?.deps, deps)) {
        const previous = slots[index]?.cleanup;
        slots[index] = { deps };
        effects.push(() => { previous?.(); slots[index].cleanup = effect(); });
      }
    },
  };
  function load(file: string): Record<string, unknown> {
    const output = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX,
    } }).outputText;
    const exports = {};
    runInNewContext(output, {
      exports, console, Blob, Date,
      URL: { createObjectURL: () => 'blob:test', revokeObjectURL() {} },
      document: { createElement: () => ({ click: () => { downloads++; } }) },
      setTimeout: (callback: () => void) => { timers.set(++timerId, callback); return timerId; },
      clearTimeout: (id: number) => { timers.delete(id); },
      require: (name: string) => {
        if (name === 'react') return react;
        if (name === 'react/jsx-runtime') return { jsx: (type: string, props: Node['props']) => ({ type, props }), jsxs: (type: string, props: Node['props']) => ({ type, props }) };
        if (name === '@/lib/telecaller-report') return { defaultTelecallerRange, telecallerFilters, telecallerCSV };
        if (name === 'sonner') return { toast: { error(message: string) { throw new Error(message); } } };
        if (name === '@/server/actions/report-actions') return {
          getTelecallerPerformanceReport: async (filters: TelecallerFilters) => {
            requests.push(filters);
            return responses.shift() || { data: sampleReport(filters) };
          },
          exportTelecallerReportCSV: async (filters: TelecallerFilters) => {
            exportsRequested.push(filters);
            return { data: { filename: 'report.csv', headers: ['Name'], rows: [] } };
          },
        };
        return new Proxy({}, { get: (_target, property) => String(property) });
      },
    });
    return exports;
  }
  const hook = load('src/features/telecaller-reports/use-telecaller-report.ts').useTelecallerReport as () => TelecallerReportState;
  const filtersView = load('src/features/telecaller-reports/components/report-filters.tsx').TelecallerReportFilters as (props: { state: TelecallerReportState }) => Node;
  const render = () => {
    cursor = 0;
    const state = hook();
    while (effects.length) effects.shift()!();
    return state;
  };
  const flush = async () => {
    const callbacks = [...timers.values()];
    timers.clear();
    callbacks.forEach(callback => callback());
    await new Promise(resolve => setImmediate(resolve));
  };
  return { render, flush, requests, exportsRequested, responses, filtersView, downloads: () => downloads };
}

function nodes(tree: unknown): Node[] {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (tree && typeof tree === 'object' && 'props' in tree) {
    const node = tree as Node;
    return [node, ...nodes(node.props.children)];
  }
  return [];
}

test('staff dropdown sends userId, keeps staff choices, filters every view and exports the selected staff', async () => {
  const h = harness();
  h.render(); await h.flush();
  let state = h.render();
  const dropdown = nodes(h.filtersView({ state })).find(node => node.type === 'Select' &&
    nodes(node).some(child => child.type === 'SelectTrigger' && child.props.id === 'report-staff'))!;
  assert.ok(dropdown);
  assert.equal(dropdown.props.disabled, false);
  assert.deepEqual(Array.from(state.staffOptions, person => person.id), ['a', 'b']);
  (dropdown.props.onValueChange as (id: string) => void)('a');
  state = h.render();
  assert.equal(state.canExport, false);
  await h.flush(); state = h.render();
  assert.equal(h.requests.at(-1)!.userId, 'a');
  assert.deepEqual(Array.from(state.report!.performance, row => row.telecallerId), ['a']);
  assert.deepEqual(Array.from(state.report!.enquiryStats, row => row.telecallerId), ['a']);
  assert.equal(state.report!.totalTelecallers, 1);
  assert.equal(state.report!.topPerformer, 'Alice');
  assert.deepEqual(Array.from(state.staffOptions, person => person.id), ['a', 'b']);
  await state.exportCSV();
  assert.equal(h.downloads(), 1);
  assert.equal(h.exportsRequested[0].userId, 'a');
  assert.ok(h.exportsRequested[0].dateRange!.from instanceof Date);
  state.setStaff('b'); h.render(); await h.flush(); state = h.render();
  assert.equal(state.report!.performance[0].telecallerName, 'Bob');
  state.setStaff('all'); h.render(); await h.flush(); state = h.render();
  assert.equal(h.requests.at(-1)!.userId, undefined);
  assert.equal(state.report!.totalTelecallers, 2);
});

test('branch changes clear staff/search and reload branch choices, dates apply and reset restores defaults', async () => {
  const h = harness();
  h.render(); await h.flush();
  let state = h.render();
  state.setStaff('b'); state.setSearch('Bob'); h.render(); await h.flush(); state = h.render();
  state.changeBranch('north'); state = h.render();
  assert.equal(state.staff, 'all'); assert.equal(state.search, ''); assert.equal(state.staffReady, false);
  await h.flush(); state = h.render();
  assert.equal(h.requests.at(-1)!.branchId, 'north');
  assert.equal(h.requests.at(-1)!.userId, undefined);
  assert.deepEqual(Array.from(state.staffOptions, person => person.id), ['a']);
  state.setSearch('not found'); h.render(); await h.flush(); state = h.render();
  assert.equal(state.report!.performance.length, 0);
  assert.deepEqual(Array.from(state.staffOptions, person => person.id), ['a']);
  state.setSearch(''); h.render(); await h.flush(); state = h.render();
  assert.equal(state.report!.performance.length, 1);
  const dates = { from: new Date('2026-11-01T00:00:00+05:30'), to: new Date('2026-11-03T00:00:00+05:30') };
  const count = h.requests.length;
  state.setDraftRange(dates); state = h.render();
  assert.equal(h.requests.length, count);
  state.applyDates(); h.render(); await h.flush(); state = h.render();
  assert.equal(h.requests.at(-1)!.dateRange!.from.toISOString(), dates.from.toISOString());
  const oldPickerKey = state.datePickerKey;
  state.reset(); h.render(); await h.flush(); state = h.render();
  assert.equal(state.staff, 'all'); assert.equal(state.branch, 'all'); assert.equal(state.search, '');
  assert.equal(state.datePickerKey, oldPickerKey + 1);
  assert.equal(state.report!.totalTelecallers, 2);
});

test('a slower staff request cannot overwrite the latest selection', async () => {
  const h = harness();
  h.render(); await h.flush();
  let state = h.render();
  let resolve!: (result: ReportResult) => void;
  h.responses.push(new Promise(done => { resolve = done; }));
  state.setStaff('a'); h.render(); await h.flush(); state = h.render();
  state.setStaff('b'); h.render(); await h.flush(); state = h.render();
  assert.equal(state.report!.performance[0].telecallerId, 'b');
  resolve({ data: sampleReport({ userId: 'a' }) });
  await new Promise(done => setImmediate(done));
  state = h.render();
  assert.equal(state.report!.performance[0].telecallerId, 'b');
});

test('CSV preserves commas, quotes, multiline names and UTF-8 while keeping formulas as text', () => {
  const csv = telecallerCSV(['Name', 'Duration'], [['Alice, "A"\nTeam', '1.5'], ['=1+1', '0'], [' @SUM(A1)', '2']]);
  assert.equal(csv, '\uFEFF"Name","Duration"\r\n"Alice, ""A""\nTeam","1.5"\r\n"\'=1+1","0"\r\n"\' @SUM(A1)","2"');
});
