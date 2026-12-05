import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { PassThrough } from 'node:stream';
import { createElement, type ReactNode } from 'react';
import * as React from 'react';
import * as runtime from 'react/jsx-runtime';
import { renderToPipeableStream } from 'react-dom/server';
import ts from 'typescript';

function load(file: string, dependencies: Record<string, unknown>, globals: Record<string, unknown> = {}) {
  const compiled = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports: Record<string, unknown> = {};
  runInNewContext(compiled.outputText, {
    exports, console, ...globals,
    require: (name: string) => {
      if (name in dependencies) return dependencies[name];
      if (name === 'react/jsx-runtime') return runtime;
      if (name === 'react') return React;
      assert.ok(name in dependencies, `Unexpected dependency: ${name}`);
      return dependencies[name];
    },
  });
  return exports;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

function stream(node: ReactNode) {
  const destination = new PassThrough();
  let html = '';
  destination.on('data', chunk => { html += chunk.toString(); });
  const done = new Promise<void>((resolve, reject) => {
    destination.on('end', resolve);
    destination.on('error', reject);
  });
  // Next supplies a surrounding layout while the page's boundaries stream.
  const rendered = renderToPipeableStream(createElement('div', null, node), {
    onShellReady() { rendered.pipe(destination); },
    onError(error) { destination.destroy(error instanceof Error ? error : new Error(String(error))); },
  });
  void done.catch(() => {});
  return { html: () => html, done, abort: () => rendered.abort() };
}

async function until(predicate: () => boolean) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  assert.fail('Expected streamed content did not arrive');
}

test('dashboard streams zero values while statistics and branch fetch independently', async t => {
  const data = deferred<{ total: number }>();
  const branch = deferred<{ name: string }>();
  let branchStarted = false;
  const user = { id: 'executive-a', role: 'executive', branch: 'north' };
  const page = load('src/app/(sidebar)/dashboard/page.tsx', {
    'next/navigation': { unstable_rethrow() {}, redirect() { assert.fail('Unexpected redirect'); } },
    '@/lib/auth': { auth: { api: { getSession: async () => ({ user }) } } },
    '@/lib/actions/dashboard': { getDashboardData: (...args: unknown[]) => {
      assert.deepEqual(args, [undefined, 'executive', 'north']);
      return data.promise;
    } },
    '@/lib/api/backend-server': { backendRequest: () => { branchStarted = true; return branch.promise; } },
    '@/components/dashboard/dashboard-view': { DashboardView: ({ dashboardData, loading, branchName }: {
      dashboardData?: { total: number }; loading?: boolean; branchName?: ReactNode;
    }) => createElement('div', null, loading ? 'Updating dashboard: 0' : `Loaded total: ${dashboardData?.total}`, branchName) },
    '@/lib/permissions': { hasFeatureAccess: () => true },
    '@/lib/session-logout': {},
  });
  const Dashboard = page.default as () => Promise<ReactNode>;
  const rendered = stream(await Dashboard());
  t.after(rendered.abort);
  await until(() => rendered.html().includes('Updating dashboard: 0'));
  assert.equal(branchStarted, true);
  assert.ok(!rendered.html().includes('Loaded total:'));
  data.resolve({ total: 42 });
  await until(() => rendered.html().includes('Loaded total: 42'));
  assert.ok(!rendered.html().includes('North office'));
  branch.resolve({ name: 'North office' });
  await rendered.done;
  assert.match(rendered.html(), /North office/);
});

test('sidebar counts do not block the page or navigation', async t => {
  const counts = deferred<{ enquiries: number }>();
  const Container = ({ children }: { children?: ReactNode }) => createElement('div', null, children);
  const layout = load('src/app/(sidebar)/layout.tsx', {
    './../globals.css': {},
    'next/navigation': { redirect() { assert.fail('Unexpected redirect'); } },
    '@/components/ui/sidebar': { SidebarProvider: Container, SidebarInset: Container },
    '@/components/app-sidebar': { AppSidebar: ({ counts: values }: { counts?: { enquiries: number } }) =>
      createElement('nav', null, `Enquiries navigation ${values?.enquiries ?? 'loading'}`) },
    '@/components/site-header': { SiteHeader: () => createElement('header', null, 'CRM') },
    '@/config/app': { APP_CONFIG: {}, theme: {} },
    '@/lib/auth': { auth: { api: { getSession: async () => ({ user: { id: 'admin' } }) } } },
    '@/lib/api/backend-server': { backendRequest: () => counts.promise },
  });
  const Layout = layout.default as (props: { children: ReactNode }) => Promise<ReactNode>;
  const rendered = stream(await Layout({ children: createElement('main', null, 'Dashboard content') }));
  t.after(rendered.abort);
  await until(() => rendered.html().includes('Dashboard content'));
  assert.match(rendered.html(), /Enquiries navigation loading/);
  counts.resolve({ enquiries: 9 });
  await rendered.done;
  assert.match(rendered.html(), /Enquiries navigation 9/);
});

test('count-up starts at zero, reaches the exact target, cancels frames, and respects reduced motion', () => {
  let display = 0;
  let effect!: () => () => void;
  let reduced = false;
  let preferenceListener!: () => void;
  let nextId = 0;
  const frames = new Map<number, (time: number) => void>();
  const component = load('src/components/dashboard/count-up.tsx', {
    react: {
      useState: () => [display, (value: number) => { display = value; }],
      useEffect: (callback: typeof effect) => { effect = callback; },
    },
  }, {
    window: { matchMedia: () => ({
      get matches() { return reduced; },
      addEventListener: (_name: string, listener: () => void) => { preferenceListener = listener; },
      removeEventListener() {},
    }) },
    requestAnimationFrame: (callback: (time: number) => void) => { frames.set(++nextId, callback); return nextId; },
    cancelAnimationFrame: (id: number) => { frames.delete(id); },
  });
  const CountUp = component.CountUp as (props: { value: number; suffix?: string }) => React.ReactElement;
  CountUp({ value: 37, suffix: '%' });
  assert.equal(display, 0);
  const cleanup = effect();
  const tick = (time: number) => {
    const scheduled = [...frames.values()];
    frames.clear();
    scheduled.forEach(callback => callback(time));
  };
  tick(0);
  tick(400);
  assert.ok(display > 0 && display < 37);
  tick(800);
  assert.equal(display, 37);
  assert.equal(frames.size, 0);
  cleanup();
  CountUp({ value: 90 });
  const cancel = effect();
  assert.equal(frames.size, 1);
  cancel();
  assert.equal(frames.size, 0);
  reduced = true;
  CountUp({ value: 0 });
  const reduceCleanup = effect();
  assert.equal(display, 0);
  assert.equal(frames.size, 0);
  reduceCleanup();
  reduced = false;
  CountUp({ value: 123 });
  const preferenceCleanup = effect();
  reduced = true;
  preferenceListener();
  assert.equal(display, 123);
  assert.equal(frames.size, 0);
  preferenceCleanup();
});
