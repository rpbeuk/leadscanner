const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const exportsObject = {};
vm.runInNewContext(ts.transpileModule(
  fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'leadOrdering.ts'), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }
).outputText, { exports: exportsObject });
const { compareLeadsInScanOrder } = exportsObject;

function lead(number, processing = false) {
  return {
    id: String(number),
    created_at: `2026-11-29T16:00:0${number}.000Z`,
    processing_number: number,
    processing
  };
}

test('completed leads appear oldest first with pending leads below them', () => {
  const leads = [lead(4, true), lead(2), lead(3, true), lead(1)];
  assert.deepEqual(leads.sort(compareLeadsInScanOrder).map(item => item.id), ['1', '2', '3', '4']);
});

test('out-of-order completion and refresh do not change final capture order', () => {
  const first = lead(1, true);
  const second = lead(2);
  assert.deepEqual([first, second].sort(compareLeadsInScanOrder).map(item => item.id), ['2', '1']);
  first.processing = false;
  assert.deepEqual([second, first].sort(compareLeadsInScanOrder).map(item => item.id), ['1', '2']);
});

test('simultaneous captures use scan number to break timestamp ties', () => {
  const first = lead(1);
  const second = { ...lead(2), created_at: first.created_at };
  assert.deepEqual([second, first].sort(compareLeadsInScanOrder).map(item => item.id), ['1', '2']);
});
