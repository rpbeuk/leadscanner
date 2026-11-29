const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(window) {
  const exports = {};
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'speechRecognition.ts'), 'utf8');
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText, { exports, window });
  return exports;
}

test('detects standard and prefixed speech recognition and unsupported browsers', () => {
  class Recognition {}
  assert.ok(load({ SpeechRecognition: Recognition }).createNoteSpeechRecognition() instanceof Recognition);
  assert.ok(load({ webkitSpeechRecognition: Recognition }).createNoteSpeechRecognition() instanceof Recognition);
  assert.equal(load({}).createNoteSpeechRecognition(), null);
});

test('voice-only and combined photo/voice notes retain Unicode and page order', () => {
  const { appendNoteText } = load({});
  assert.equal(appendNoteText('', ' Gaëlle and Ruben '), 'Gaëlle and Ruben');
  assert.equal(appendNoteText('Page 1\n\nPage 2', 'GM8H and GM2'), 'Page 1\n\nPage 2\n\nGM8H and GM2');
  assert.equal(appendNoteText('Existing notes', ''), 'Existing notes');
});
