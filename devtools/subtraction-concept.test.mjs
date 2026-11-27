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

const sources = readdirSync(DIR)
  .filter((name) => /\.(js|html)$/.test(name) && name !== 'capture.mjs')
  .map((name) => ({ name, text: readFileSync(path.join(DIR, name), 'utf8') }));

test('subtraction concept sources exist', () => {
  for (const name of ['concept.html', 'concept.js', 'quickAdd.js']) {
    assert.ok(sources.some((source) => source.name === name), name);
  }
});

test('subtraction concept never writes or opens a database itself', () => {
  for (const { name, text } of sources) {
    assert.ok(!/['"]readwrite['"]/.test(text), `${name} uses readwrite`);
    assert.ok(!text.includes('indexedDB.open('), `${name} opens IndexedDB (only ../award-concept/snapshot.js may)`);
  }
});

test('subtraction concept does not import app services', () => {
  const serviceImport = /(?:from\s*|import\s*\(\s*)['"](?:\/src\/|(?:\.\.\/)+src\/)[^'"]*Service\.js['"]/;
  for (const { name, text } of sources) assert.ok(!serviceImport.test(text), `${name} imports a *Service.js`);
});

test('subtraction concept has no sound and no network URLs', () => {
  for (const { name, text } of sources) {
    assert.ok(!text.includes('AudioContext'), `${name} uses AudioContext`);
    assert.ok(!/https?:\/\//.test(text), `${name} contains an http(s) URL`);
  }
});
