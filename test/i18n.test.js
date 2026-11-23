// Every text passed through t('…') in public/ and every server error message must have its English translation.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const ctx = { document: { documentElement: {}, querySelectorAll: () => [], getElementById: () => null, title: '' }, navigator: { language: 'es' }, localStorage: { getItem: () => null }, location: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync('public/i18n.js', 'utf8') + ';this.DICT = DICT;', ctx);
const en = ctx.DICT.en;
const literal = /\bt\('((?:[^'\\\n]|\\.)*)'/g;

test('the client t() texts are translated', () => {
  const missing = [];
  for (const f of ['public/app.js']) for (const [, key] of fs.readFileSync(f, 'utf8').matchAll(literal)) if (!(key in en)) missing.push(key);
  assert.deepEqual([...new Set(missing)], []);
});
test('the server error messages are translated', () => {
  const missing = [];
  for (const [, key] of fs.readFileSync('server.js', 'utf8').matchAll(/fail\(\d+, '((?:[^'\\\n]|\\.)*)'/g)) if (!(key in en)) missing.push(key);
  assert.deepEqual([...new Set(missing)], []);
});
