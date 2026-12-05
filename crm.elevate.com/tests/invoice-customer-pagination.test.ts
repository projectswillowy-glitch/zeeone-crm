import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import type { InvoiceCustomerPage } from '../src/lib/api/invoice-api';

type PageHook = typeof import('../src/components/invoice/use-invoice-customer-pages').useInvoiceCustomerPages;
type Picker = typeof import('../src/components/invoice/invoice-customer-select').CustomerSelect;

function loadFile(file: string, mocks: Record<string, unknown>, globals: Record<string, unknown> = {}) {
  const exports: Record<string, unknown> = {};
  runInNewContext(ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, {
    exports, AbortController, Error, ...globals,
    require: (name: string) => mocks[name] ?? new Proxy({}, { get: (_target, property) => String(property) }),
  });
  return exports;
}

function pageFixture() {
  const slots: unknown[] = [];
  const effects = new Map<number, { deps: unknown[]; cleanup?: () => void }>();
  let cursor = 0;
  let pending: Array<() => void> = [];
  let timer: (() => void) | undefined;
  let delay: number | undefined;
  const calls: Array<{ page: number; search: string; signal: AbortSignal; resolve: (page: InvoiceCustomerPage) => void; reject: (error: Error) => void }> = [];
  const loaded = loadFile('src/components/invoice/use-invoice-customer-pages.ts', {
    react: {
      useState: (initial: unknown) => {
        const slot = cursor++;
        if (!(slot in slots)) slots[slot] = initial;
        return [slots[slot], (next: unknown) => {
          slots[slot] = typeof next === 'function' ? next(slots[slot]) : next;
        }];
      },
      useRef: (initial: unknown) => {
        const slot = cursor++;
        if (!(slot in slots)) slots[slot] = { current: initial };
        return slots[slot];
      },
      useCallback: (callback: unknown) => {
        const slot = cursor++;
        if (!(slot in slots)) slots[slot] = callback;
        return slots[slot];
      },
      useEffect: (effect: () => (() => void) | undefined, deps: unknown[]) => {
        const slot = cursor++;
        const previous = effects.get(slot);
        if (previous && deps.every((value, index) => value === previous.deps[index])) return;
        pending.push(() => {
          previous?.cleanup?.();
          effects.set(slot, { deps, cleanup: effect() });
        });
      },
    },
    '@/lib/api/invoice-api': { fetchInvoiceCustomersPage: (page: number, search: string, signal: AbortSignal) =>
      new Promise<InvoiceCustomerPage>((resolve, reject) => calls.push({ page, search, signal, resolve, reject })) },
  }, {
    setTimeout: (callback: () => void, timeout: number) => { timer = callback; delay = timeout; return 1; },
    clearTimeout: () => { timer = undefined; },
  });
  const hook = loaded.useInvoiceCustomerPages as PageHook;
  return {
    calls,
    render(open = true, search = '') {
      cursor = 0;
      pending = [];
      const result = hook(open, search);
      pending.forEach((effect) => effect());
      return result;
    },
    runTimer() { const callback = timer; timer = undefined; callback?.(); },
    get delay() { return delay; },
  };
}

function page(pageNumber: number, hasMore = true): InvoiceCustomerPage {
  return { page: pageNumber, hasMore, customers: Array.from({ length: 10 }, (_, index) => ({
    id: `customer-${(pageNumber - 1) * 10 + index + 1}`, name: 'Customer',
    email: '', phone: '', address: '', state: '', gstin: '', savedCustomer: true,
  })) };
}
const settle = async () => { await new Promise((resolve) => setImmediate(resolve)); };

test('customer loading is lazy, appends ten per page, deduplicates requests and stops at the end', async () => {
  const f = pageFixture();
  f.render(false);
  f.runTimer();
  assert.equal(f.calls.length, 0);
  f.render();
  f.runTimer();
  f.render().loadMore();
  f.render().loadMore();
  assert.equal(f.calls.length, 1);
  f.calls[0].resolve(page(1));
  await settle();
  assert.equal(f.render().customers.length, 10);
  f.render().loadMore();
  assert.equal(f.calls[1].page, 2);
  f.calls[1].resolve(page(2, false));
  await settle();
  assert.equal(f.render().customers.length, 20);
  assert.equal(f.render().customers[0].id, 'customer-1');
  f.render().loadMore();
  assert.equal(f.calls.length, 2);
});

test('search debounces, resets to page one and ignores cancelled responses', async () => {
  const f = pageFixture();
  f.render();
  f.runTimer();
  f.render(true, 'Old');
  assert.equal(f.calls[0].signal.aborted, true);
  assert.equal(f.delay, 250);
  f.render(true, 'New');
  assert.equal(f.calls.length, 1);
  f.runTimer();
  assert.equal(f.calls[1].search, 'New');
  assert.equal(f.calls[1].page, 1);
  f.calls[1].resolve(page(1, false));
  await settle();
  f.calls[0].resolve(page(5));
  await settle();
  assert.equal(f.render(true, 'New').customers[0].id, 'customer-1');
  assert.equal(f.render(true, 'New').hasMore, false);
  f.render(false, 'New');
  assert.equal(f.calls[1].signal.aborted, true);
});

test('failed pages preserve loaded rows and retry the same page', async () => {
  const f = pageFixture();
  f.render(); f.runTimer();
  f.calls[0].resolve(page(1));
  await settle();
  f.render().loadMore();
  f.calls[1].reject(new Error('Offline'));
  await settle();
  assert.equal(f.render().error, 'Offline');
  assert.equal(f.render().customers.length, 10);
  f.render().loadMore();
  assert.equal(f.calls[2].page, 2);
  f.calls[2].resolve(page(2));
  await settle();
  assert.equal(f.render().customers.length, 20);
  assert.equal(f.render().error, '');
});

type Element = { type: unknown; props: Record<string, unknown> };
function elements(tree: unknown): Element[] {
  if (Array.isArray(tree)) return tree.flatMap(elements);
  if (!tree || typeof tree !== 'object' || !('props' in tree)) return [];
  const element = tree as Element;
  return [element, ...elements(element.props.children)];
}

test('dropdown observes checkpoints 5, 15, 25 and closes on selection', () => {
  for (const pageNumber of [1, 2, 3]) {
    const effects: Array<() => void> = [];
    const stateUpdates: unknown[] = [];
    let stateIndex = 0;
    let loadCount = 0;
    let observed: unknown;
    let intersection: ((entries: Array<{ isIntersecting: boolean }>) => void) | undefined;
    let selected: unknown;
    const jsx = (type: unknown, props: Record<string, unknown>) => ({ type, props });
    const data = Array.from({ length: pageNumber }, (_, index) => page(index + 1).customers).flat();
    const loaded = loadFile('src/components/invoice/invoice-customer-select.tsx', {
      'react/jsx-runtime': { jsx, jsxs: jsx },
      react: {
        useState: () => [stateIndex++ === 0 ? true : '', (value: unknown) => stateUpdates.push(value)],
        useRef: () => ({ current: null }),
        useEffect: (effect: () => void) => effects.push(effect),
      },
      '@/components/invoice/use-invoice-customer-pages': { useInvoiceCustomerPages: () => ({
        customers: data, page: pageNumber, loading: false, hasMore: true, error: '', loadMore: () => loadCount++,
      }) },
    }, {
      IntersectionObserver: class {
        constructor(callback: typeof intersection) { intersection = callback; }
        observe(target: unknown) { observed = target; }
        disconnect() {}
      },
    });
    const picker = loaded.CustomerSelect as Picker;
    const nodes = elements(picker({ value: null, onChange: (customer) => { selected = customer; }, onNew() {} }));
    const rows = nodes.filter((node) => node.type === 'button');
    for (const node of nodes) {
      if (node.props.ref) {
        (node.props.ref as { current: unknown }).current = node;
      }
    }
    effects.forEach((effect) => effect());
    assert.equal(observed, rows[pageNumber * 10 - 6]);
    intersection?.([{ isIntersecting: false }]);
    assert.equal(loadCount, 0);
    intersection?.([{ isIntersecting: true }]);
    assert.equal(loadCount, 1);
    (rows[0].props.onClick as () => void)();
    assert.equal(selected, data[0]);
    assert.equal(stateUpdates.includes(false), true);
  }
});
