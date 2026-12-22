const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { webcrypto } = require('node:crypto');

function read(relative) {
  return fs.readFileSync(path.join(__dirname, '..', ...relative.split('/')), 'utf8');
}

function noteEngine(responses, { correctionError = false } = {}) {
  const requests = [];
  const corrections = [];
  const exports = {};
  const modules = {
    './crmAccounts': { matchCrmAccount: () => undefined },
    './imageUtils': { resizeImageForMobile: async (image) => image },
    './supabase': {
      supabaseUrl: 'https://test.invalid',
      supabaseAnonKey: 'test',
      supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'test' } } }) } }
    },
    './personalizedOcr': {
      applyPersonalOcrCorrections: async (userId, extracted) => {
        corrections.push({ userId, extracted });
        if (correctionError) throw new Error('Vocabulary unavailable');
        return { ...extracted, notes: extracted.notes.replaceAll('gm8n', 'GM8H') };
      }
    }
  };
  const source = read('src/lib/ocrEngine.ts').replaceAll('import.meta.env', '({})');
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText, {
    exports, require: (name) => {
      assert.ok(modules[name], name);
      return modules[name];
    },
    crypto: webcrypto, AbortSignal, console,
    fetch: async (_url, options) => {
      requests.push(JSON.parse(options.body));
      return Response.json(responses[requests.length - 1]);
    }
  });
  return { ...exports, requests, corrections };
}

test('multiple note pages become one text in selected order using learned vocabulary', async () => {
  const api = noteEngine([
    { notes: 'gm8n on page 1', first_name: 'Do not extract', confidence_flags: [] },
    { notes: 'Page 2\nsecond line', confidence_flags: [{ field: 'institute', word: 'unclear', confidence: 0.5 }] }
  ]);
  const progress = [];
  const text = await api.processNoteImages(['first-photo', 'second-photo'], 'user-a',
    (done, total) => progress.push([done, total]));
  assert.equal(text, 'GM8H on page 1\n\nPage 2\nsecond line');
  assert.equal(api.corrections[0].extracted.notes, 'gm8n on page 1\n\nPage 2\nsecond line');
  assert.equal(api.corrections[0].userId, 'user-a');
  assert.equal(api.corrections.length, 1);
  assert.deepEqual(api.requests.map((request) => request.mode), ['notes', 'notes']);
  assert.deepEqual(api.requests.map((request) => request.image), ['first-photo', 'second-photo']);
  assert.deepEqual(progress, [[1, 2], [2, 2]]);
});

test('single page works and empty pages do not silently produce incomplete text', async () => {
  const api = noteEngine([{ notes: 'A single note' }]);
  const text = await api.processNoteImages(['photo'], 'u', () => {});
  assert.equal(text, 'A single note');
  await assert.rejects(api.processNoteImages([], 'u', () => {}), /at least one page/);
  const empty = noteEngine([{ notes: '  ' }]);
  await assert.rejects(empty.processNoteImages(['photo'], 'u', () => {}), /page 1/);
});

test('second-page failure and vocabulary failure are explicit', async () => {
  const api = noteEngine([{ notes: 'First page' }, {}]);
  await assert.rejects(api.processNoteImages(['one', 'two'], 'u', () => {}), /page 2/);
  assert.equal(api.corrections.length, 0);
  const unavailable = noteEngine([{ notes: 'Note' }], { correctionError: true });
  await assert.rejects(unavailable.processNoteImages(['photo'], 'u', () => {}), /Vocabulary unavailable/);
});

test('poster analysis extracts the last author and affiliation without applying lead corrections', async () => {
  const api = noteEngine([{ notes: 'Poster title', first_name: 'Gaëlle Smith', institute: 'KU Leuven' }]);
  const result = await api.processPosterImage('poster-photo');
  assert.equal(result.title, 'Poster title');
  assert.equal(result.author, 'Gaëlle Smith');
  assert.equal(result.institute, 'KU Leuven');
  assert.equal(api.requests[0].mode, 'poster');
  assert.equal(api.corrections.length, 0);
  const missing = noteEngine([{ notes: 'Title only' }]);
  await assert.rejects(missing.processPosterImage('poster-photo'), /could not be identified/);
  const partial = noteEngine([{ first_name: 'Smith', institute: '' }]);
  assert.equal((await partial.processPosterImage('poster-photo')).institute, '');
});

test('email draft encodes the login recipient and full Unicode text without truncation', () => {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(read('src/lib/noteEmail.ts'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText, { exports });
  const text = 'Gaëlle & Ruben\nGM8H + GM2? #notes\n'.repeat(1000);
  const url = new URL(exports.getNoteEmailUrl('employee+notes@example.com', text));
  assert.equal(decodeURIComponent(url.pathname), 'employee+notes@example.com');
  assert.equal(url.searchParams.get('body'), text);
  assert.match(url.searchParams.get('subject'), /^Note Scanner - Scanned notes - \d{4}-\d{2}-\d{2}$/);
  assert.throws(() => exports.getNoteEmailUrl('', text), /login email/);
  assert.throws(() => exports.getNoteEmailUrl('employee@example.com', ' '), /no transcribed text/);
});

function edgeFunction() {
  let handler;
  const azureRequests = [];
  let finishReason = 'stop';
  const env = {
    AZURE_OPENAI_ENDPOINT: 'https://azure-test.invalid',
    AZURE_OPENAI_KEY: 'test',
    AZURE_OPENAI_DEPLOYMENT: 'test',
    SUPABASE_URL: 'https://auth-test.invalid',
    SUPABASE_ANON_KEY: 'test'
  };
  vm.runInNewContext(ts.transpileModule(read('supabase/functions/scan-form/index.ts'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None }
  }).outputText, {
    Request, Response, AbortSignal, console,
    Deno: { env: { get: (key) => env[key] }, serve: (fn) => { handler = fn; } },
    fetch: async (url, options) => {
      if (url.startsWith(env.SUPABASE_URL)) return Response.json({ id: 'test-user' });
      azureRequests.push(JSON.parse(options.body));
      return Response.json({ choices: [{ finish_reason: finishReason, message: { content: '{"notes":"Handwriting"}' } }] });
    }
  });
  return {
    azureRequests,
    setFinishReason: (value) => { finishReason = value; },
    call: (body, signedIn = true) => handler(new Request('https://edge-test.invalid', {
      method: 'POST',
      headers: signedIn ? { authorization: 'Bearer test' } : {},
      body: JSON.stringify(body)
    }))
  };
}

test('Edge Function selects notes prompt while keeping existing form requests compatible', async () => {
  const api = edgeFunction();
  assert.equal((await api.call({ image: 'data:image/png;base64,test', mode: 'notes' })).status, 200);
  const notesPrompt = api.azureRequests[0].messages[0].content[0].text;
  assert.match(notesPrompt, /NOT a contact form/);
  assert.match(notesPrompt, /Leave first_name/);
  assert.equal((await api.call({ image: 'data:image/png;base64,test' })).status, 200);
  assert.match(api.azureRequests[1].messages[0].content[0].text, /fixed, standard layout/);
  assert.equal((await api.call({ image: 'data:image/png;base64,test', mode: 'poster' })).status, 200);
  assert.match(api.azureRequests[2].messages[0].content[0].text, /last author/);
  assert.match(api.azureRequests[2].messages[0].content[0].text, /Do not guess or invent/);
  assert.equal((await api.call({ image: 'data:image/png;base64,test', mode: 'unknown' })).status, 400);
  assert.equal((await api.call({ image: 'data:image/png;base64,test', mode: 'notes' }, false)).status, 401);
  assert.equal(api.azureRequests.length, 3);
});

test('Edge Function rejects truncated transcriptions instead of returning partial notes', async () => {
  const api = edgeFunction();
  api.setFinishReason('length');
  const response = await api.call({ image: 'data:image/png;base64,test', mode: 'notes' });
  assert.equal(response.status, 502);
  assert.match((await response.json()).error, /output limit/);
});
