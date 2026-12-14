const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const xlsx = require('xlsx-js-style');

test('exported rows use green only for reviewed leads, including empty cells', async () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'excelExport.ts'), 'utf8')
    .replace('import.meta.env.BASE_URL', "'/'");
  const exports = {};
  let exported;
  const workbookLibrary = {
    ...xlsx,
    writeFile(workbook, filename) {
      exported = { data: xlsx.write(workbook, { type: 'buffer', bookType: 'xlsx' }), filename };
    }
  };
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true }
  }).outputText, {
    exports,
    require(name) {
      if (name === 'xlsx-js-style') return workbookLibrary;
      if (name === 'fuse.js') return require('fuse.js');
      if (name === './supabase') return {
        fetchLeadExportLookups: async () => ({ accounts: [], campaignElements: [] })
      };
      throw new Error(`Unexpected dependency: ${name}`);
    },
    fetch: async () => ({
      ok: true,
      arrayBuffer: async () => fs.readFileSync(path.join(__dirname, '..', 'public', 'CRM_LeadUpload_Template.xlsx'))
    })
  });
  const lead = (status, first_name) => ({
    status, first_name, campaign_id: 'TEST', last_name: '', email: '', institute: '',
    department: '', notes: '', collected_by: `Representative ${first_name}`
  });
  await exports.exportLeadsToExcel([
    { ...lead('reviewed', 'First'), notes: 'Research notes\nAdditional details' },
    lead('draft', 'Second'),
    lead('reviewed', 'Third'),
    lead('synced', 'Fourth')
  ], 'TEST');

  assert.match(exported.filename, /^Leads_TEST_\d{4}-\d{2}-\d{2}\.xlsx$/);
  const workbook = xlsx.read(exported.data, { type: 'buffer', cellStyles: true, sheetStubs: true });
  const sheet = workbook.Sheets.Template;
  assert.equal(sheet.D3.v, 'First');
  assert.equal(sheet.D4.v, 'Second');
  assert.equal(sheet.D5.v, 'Third');
  assert.equal(sheet.D6.v, 'Fourth');
  assert.equal(sheet.X3.v, 'Research notes\nAdditional details\nLead was collected by: Representative First');
  assert.equal(sheet.X4.v, 'Lead was collected by: Representative Second');
  for (const column of 'ABCDEFGHIJKLMNOPQRSTUVWXY') {
    for (const row of [3, 5]) {
      assert.equal(sheet[`${column}${row}`].s.patternType, 'solid', `${column}${row}`);
      assert.equal(sheet[`${column}${row}`].s.fgColor.rgb, 'DFFCED', `${column}${row}`);
    }
    for (const row of [4, 6]) {
      assert.notEqual(sheet[`${column}${row}`].s.patternType, 'solid', `${column}${row}`);
    }
  }
});
