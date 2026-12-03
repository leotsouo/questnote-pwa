/**
 * Subtraction concept prototype (devtools/subtraction-concept/, never deployed).
 * Covers the quick-add parser and source-level guards that keep the prototype memory-only:
 * no database writes, no service imports, no sound, no network URLs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseQuickAdd } from './subtraction-concept/quickAdd.js';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'subtraction-concept');
const NOW = new Date(2026, 10, 28, 9, 30);

test('parseQuickAdd: plain text is for today', () => {
  assert.deepEqual(parseQuickAdd('  買牛奶 ', NOW), { content: '買牛奶', when: 'today', date: '2026-11-28' });
});

test('parseQuickAdd: 明天 prefix schedules tomorrow and is stripped', () => {
  for (const text of ['明天寄卡片', '明天 寄卡片', '明天，寄卡片', '明天, 寄卡片']) {
    assert.deepEqual(parseQuickAdd(text, NOW), { content: '寄卡片', when: 'tomorrow', date: '2026-11-29' }, text);
  }
});

test('parseQuickAdd: 今天 prefix is stripped and stays today', () => {
  assert.deepEqual(parseQuickAdd('今天 回信', NOW), { content: '回信', when: 'today', date: '2026-11-28' });
});

test('parseQuickAdd: empty input returns null', () => {
  for (const text of ['', '   ', null, undefined]) assert.equal(parseQuickAdd(text, NOW), null);
});

test('parseQuickAdd: 明天 in the middle does not reschedule', () => {
  assert.deepEqual(parseQuickAdd('提醒自己明天開會', NOW), { content: '提醒自己明天開會', when: 'today', date: '2026-11-28' });
});

test('parseQuickAdd: a bare 明天 stays as the task text', () => {
  assert.deepEqual(parseQuickAdd('明天', NOW), { content: '明天', when: 'today', date: '2026-11-28' });
});

test('parseQuickAdd: tomorrow rolls over month and year end', () => {
  assert.equal(parseQuickAdd('明天 繳費', new Date(2026, 10, 30)).date, '2026-12-01');
  assert.equal(parseQuickAdd('明天 繳費', new Date(2026, 11, 31)).date, '2027-01-01');
});

// Every text file in the folder, recursively. capture.mjs (headless runner that must reach /src/ to seed the
// throwaway test origin) and README.md (prose) are the only named exemptions.
function listFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? listFiles(full) : [full];
  });
}
const sources = listFiles(DIR)
  .filter((file) => /\.(js|mjs|html|css|json)$/.test(file) && !['capture.mjs', 'README.md'].includes(path.basename(file)))
  .map((file) => ({ name: path.relative(DIR, file), text: readFileSync(file, 'utf8') }));

test('subtraction concept sources exist', () => {
  for (const name of ['concept.html', 'concept.js', 'quickAdd.js', 'screens.js', 'study.js', 'demo-save.json']) {
    assert.ok(sources.some((source) => source.name === name), name);
  }
  assert.ok(!sources.some((source) => source.name === 'capture.mjs'), 'capture.mjs is exempt');
});

test('subtraction concept never writes or opens a database itself', () => {
  for (const { name, text } of sources) {
    assert.ok(!/readwrite/i.test(text), `${name} mentions readwrite`);
    assert.ok(!text.includes('indexedDB.open('), `${name} opens IndexedDB (only ../award-concept/snapshot.js may)`);
    assert.ok(!text.includes('deleteDatabase'), `${name} deletes a database`);
  }
});

test('subtraction concept uses no other browser storage', () => {
  for (const { name, text } of sources) {
    for (const word of ['localStorage', 'sessionStorage', 'document.cookie', 'caches.open']) {
      assert.ok(!text.includes(word), `${name} uses ${word}`);
    }
  }
});

test('subtraction concept does not import app code from /src/', () => {
  const serviceImport = /(?:from\s*|import\s*\(\s*)['"](?:\/src\/|(?:\.\.\/)+src\/)[^'"]*Service\.js['"]/;
  // static (from '…'), dynamic (import('…')) and side-effect (import '…') forms, plus script/link tags.
  const srcImport = /(?:\bfrom\s*|\bimport\s*\(?\s*)['"`][^'"`]*\/src\/[^'"`]*['"`]|(?:\bsrc|\bhref)\s*=\s*['"][^'"]*\/src\//;
  for (const { name, text } of sources) {
    assert.ok(!serviceImport.test(text), `${name} imports a *Service.js`);
    assert.ok(!srcImport.test(text), `${name} imports a path under /src/`);
  }
});

test('subtraction concept has no sound and no network URLs', () => {
  const protocolRelative = /(?:^|[\s'"(=,])\/\/(?:[A-Za-z0-9][\w-]*\.[A-Za-z]|localhost)/m;
  for (const { name, text } of sources) {
    assert.ok(!text.includes('AudioContext'), `${name} uses AudioContext`);
    assert.ok(!text.includes('new Audio('), `${name} uses new Audio(`);
    assert.ok(!/<audio/i.test(text), `${name} has an <audio> element`);
    assert.ok(!/https?:\/\//.test(text), `${name} contains an http(s) URL`);
    assert.ok(!/\bwss?:\/\//.test(text), `${name} contains a ws(s) URL`);
    assert.ok(!protocolRelative.test(text), `${name} contains a protocol-relative URL`);
  }
});

test('capture.mjs checks the database guard before its first /src/ import', () => {
  const text = readFileSync(path.join(DIR, 'capture.mjs'), 'utf8');
  const guard = text.indexOf('__questNoteOnboardingTest');
  const firstSrc = text.indexOf('/src/');
  assert.ok(guard !== -1 && firstSrc !== -1, 'guard and /src/ import both present');
  assert.ok(guard < firstSrc, 'guard check must come first');
});
