import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { z } from 'zod';
import { EnquiryStatus } from '../src/types/enquiry';
import { EnquiryStatus as ApiEnquiryStatus } from '../src/types/api-models';
import { ENQUIRY_STATUS_OPTIONS } from '../src/constants/enquiry';

type Element = { type: unknown; props: Record<string, unknown> };
function load(file: string, mocks: Record<string, unknown>): Record<string, (...args: never[]) => unknown> {
  const exports: Record<string, (...args: never[]) => unknown> = {};
  const jsx = (type: unknown, props: Record<string, unknown>): Element => ({ type, props });
  const compiled = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  runInNewContext(compiled, { exports, console, require: (name: string) => {
    if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx };
    if (name in mocks) return mocks[name];
    return new Proxy({}, { get: (_target, property) => String(property) });
  } });
  return exports;
}
function find(tree: unknown, predicate: (element: Element) => boolean): Element {
  if (Array.isArray(tree)) {
    for (const child of tree) { try { return find(child, predicate); } catch { /* Try siblings. */ } }
  } else if (tree && typeof tree === 'object' && 'props' in tree) {
    const element = tree as Element;
    if (predicate(element)) return element;
    return find(element.props.children, predicate);
  }
  throw new Error('Element not found');
}

test('Not Attending is available as the same API value and human label in enquiry options and badges', () => {
  assert.equal(EnquiryStatus.NOT_ATTENDING, ApiEnquiryStatus.NOT_ATTENDING);
  assert.equal(ENQUIRY_STATUS_OPTIONS.find(option => option.value === EnquiryStatus.NOT_ATTENDING)?.label, 'Not Attending');
  const exports = load('src/components/ui/status-badge.tsx', { '@/lib/utils': { cn: (...values: unknown[]) => values.filter(Boolean).join(' ') } });
  const badge = exports.StatusBadge as unknown as (props: { status: string }) => Element;
  assert.equal(badge({ status: 'NOT_ATTENDING' }).props.children, 'Not Attending');
});

test('Update Status offers Not Attending, validates it, and submits the correct status payload', async () => {
  const requests: unknown[] = [];
  let schema: z.ZodType | undefined;
  const exports = load('src/components/enquiry/status-update-dialog.tsx', {
    react: { useState: () => [false, () => undefined], useEffect() {} },
    zod: { z }, '@/types/enquiry': { EnquiryStatus },
    '@hookform/resolvers/zod': { zodResolver: (value: z.ZodType) => { schema = value; return () => undefined; } },
    'react-hook-form': { useForm: () => ({ control: {}, reset() {}, handleSubmit: (callback: unknown) => callback }) },
    'next-safe-action/hooks': { useAction: () => ({ execute: (value: unknown) => requests.push(value), result: {}, isExecuting: false }) },
  });
  const render = exports.StatusUpdateDialog as unknown as (props: { enquiryId: string; candidateName: string; currentStatus: EnquiryStatus; open: boolean }) => Element;
  const tree = render({ enquiryId: 'enquiry-1', candidateName: 'Example', currentStatus: EnquiryStatus.NEW, open: true });
  const field = find(tree, element => element.type === 'FormField' && element.props.name === 'newStatus');
  const choices = (field.props.render as (props: { field: object }) => Element)({ field: { value: undefined, onChange() {} } });
  assert.equal(find(choices, element => element.type === 'SelectItem' && element.props.value === 'NOT_ATTENDING').props.children, 'Not Attending');
  const input = { newStatus: 'NOT_ATTENDING', statusRemarks: 'Customer did not attend' };
  assert.equal(schema!.safeParse(input).success, true);
  await (find(tree, element => element.type === 'form').props.onSubmit as (value: object) => Promise<void>)(input);
  assert.deepEqual(JSON.parse(JSON.stringify(requests)), [{ id: 'enquiry-1', ...input }]);
});
