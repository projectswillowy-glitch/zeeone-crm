import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

type Element = { type: unknown; props: { children?: unknown; onClick?: () => Promise<void>; [key: string]: unknown } };

function fixture(role = 'admin', clipboardFails = false) {
  const code = ts.transpileModule(readFileSync('src/features/meta-integration/components/meta-integration-card.tsx', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports: Record<string, unknown> = {};
  const copied: string[] = [];
  const messages: string[] = [];
  const pending: boolean[] = [];
  let requests = 0;
  const jsx = (type: unknown, props: Element['props']): Element => ({ type, props });
  runInNewContext(code, {
    exports,
    navigator: { clipboard: { writeText: async (value: string) => { if (clipboardFails) throw new Error('Denied'); copied.push(value); } } },
    require: (name: string) => {
      if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx };
      if (name === 'react') return { useState: () => [false, (value: boolean) => pending.push(value)] };
      if (name === 'lucide-react') return { Copy: 'copy-icon', Loader2: 'spinner' };
      if (name === 'sonner') return { toast: { success: (value: string) => messages.push(value), error: (value: string) => messages.push(value) } };
      if (name === '@/lib/auth-client') return { useSession: () => ({ data: { user: { role } }, isPending: false }) };
      if (name === '../actions') return { copyMetaVerifyToken: async () => { requests++; return { verifyToken: 'actual-private-verify-token' }; } };
      if (name === '@/components/ui/button') return { Button: 'button' };
      if (name === '@/components/ui/card') return { Card: 'card', CardContent: 'content', CardDescription: 'description', CardHeader: 'header', CardTitle: 'title' };
      throw new Error(`Unexpected import ${name}`);
    },
  });
  const render = exports.MetaIntegrationCard as () => Element | null;
  return { render, copied, messages, pending, requests: () => requests };
}

function findButton(node: unknown): Element | undefined {
  if (Array.isArray(node)) {
    for (const child of node) { const button = findButton(child); if (button) return button; }
  }
  if (node && typeof node === 'object' && 'type' in node) {
    const element = node as Element;
    return element.type === 'button' ? element : findButton(element.props.children);
  }
}

test('admin sees dashes and clicking copies the actual token without rendering it', async () => {
  const state = fixture();
  const view = state.render();
  assert.match(JSON.stringify(view), /----------------/);
  assert.doesNotMatch(JSON.stringify(view), /actual-private-verify-token/);
  assert.equal(state.requests(), 0);
  const button = findButton(view);
  assert.equal(button?.props['aria-label'], 'Copy Meta webhook verify token');
  await button?.props.onClick?.();
  assert.equal(state.requests(), 1);
  assert.deepEqual(state.copied, ['actual-private-verify-token']);
  assert.deepEqual(state.messages, ['Token copied']);
  assert.deepEqual(state.pending, [true, false]);
});

test('non-administrators do not see the token card or request the secret', () => {
  const state = fixture('telecaller');
  assert.equal(state.render(), null);
  assert.equal(state.requests(), 0);
});

test('clipboard failure leaves the token hidden and reports failure without claiming a copy', async () => {
  const state = fixture('admin', true);
  const view = state.render();
  await findButton(view)?.props.onClick?.();
  assert.equal(state.copied.length, 0);
  assert.match(state.messages[0], /Could not copy/);
  assert.doesNotMatch(JSON.stringify(view), /actual-private-verify-token/);
  assert.deepEqual(state.pending, [true, false]);
});
