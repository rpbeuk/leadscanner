const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const xlsx = require('xlsx-js-style');

function setup() {
  const contents = new Map();
  let exported;
  const exports = {};
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'posterEntries.ts'), 'utf8');
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText, {
    exports,
    require: () => ({ ...xlsx, writeFile: (workbook, filename) => {
      exported = { data: xlsx.write(workbook, { type: 'buffer', bookType: 'xlsx' }), filename };
    } }),
    localStorage: {
      getItem: (key) => contents.get(key) ?? null,
      setItem: (key, value) => contents.set(key, value)
    }
  });
  return { ...exports, contents, getExport: () => exported };
}

test('poster entries persist per signed-in user and reject corrupt saved data', () => {
  const api = setup();
  const entries = [{ id: '1', title: 'Title', author: 'Gaëlle', institute: 'KU Leuven', createdAt: '2026-01-01' }];
  api.savePosterEntries('user1', entries);
  assert.equal(api.loadPosterEntries('user1')[0].author, 'Gaëlle');
  assert.equal(api.loadPosterEntries('user2').length, 0);
  api.contents.set('leadscanner_poster_entries_user1', '{"invalid":true}');
  assert.throws(() => api.loadPosterEntries('user1'), /invalid/);
});

test('Excel export preserves the row order, names, affiliations and missing values', () => {
  const api = setup();
  api.exportPosterEntries([
    { title: 'First', author: 'Gaëlle', institute: 'KU Leuven' },
    { title: 'Second', author: 'Smith', institute: '' }
  ]);
  const file = api.getExport();
  assert.match(file.filename, /^Posters_\d{4}-\d{2}-\d{2}\.xlsx$/);
  const sheet = xlsx.read(file.data, { type: 'buffer' }).Sheets.Posters;
  assert.equal(sheet.A2.v, 'First');
  assert.equal(sheet.B2.v, 'Gaëlle');
  assert.equal(sheet.C2.v, 'KU Leuven');
  assert.equal(sheet.A3.v, 'Second');
  assert.equal(sheet.B3.v, 'Smith');
  assert.equal(sheet.C3.v, '');
});
