/**
 * The source checks in src/healthCheckService.js used fixed character windows; V3.26.0 reported
 * 「renderView unknown fallback 可能缺失」 and 「單抽／十連演出整合可能缺失」 although the App was fine.
 * Each converted check must stay quiet on the current source and speak up when that source is broken.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { runAppHealthCheck } from '../src/healthCheckService.js';

const root = path.resolve(import.meta.dirname, '..');
const read = (file) => readFileSync(path.join(root, file), 'utf8').replaceAll('\r\n', '\n');

/** Runs the health check with `file` changed from `from` to `to`; returns every message as one text. */
async function reportWith({ file, from, to } = {}) {
  const original = { fetch: globalThis.fetch, log: console.log, error: console.error, warn: console.warn };
  globalThis.fetch = async (url) => {
    const rel = String(url).replace(/^\.\//, '').split('?')[0];
    try {
      const text = rel === file ? read(rel).replace(from, () => to) : read(rel);
      return { ok: true, status: 200, text: async () => text, json: async () => JSON.parse(text) };
    } catch {
      return { ok: false, status: 404, text: async () => '', json: async () => { throw new Error('404'); } };
    }
  };
  console.log = console.error = console.warn = () => {};
  try {
    const report = await runAppHealthCheck();
    return [...Object.values(report.results), ...(report.errors || [])].join('\n');
  } finally {
    globalThis.fetch = original.fetch;
    Object.assign(console, { log: original.log, error: original.error, warn: original.warn });
  }
}

const BROKEN = [
  ['renderView unknown fallback 可能缺失', 'src/ui.js', "unknown view:', viewName, ')');\n      renderAll();", "unknown view:', viewName, ')');"],
  ['switchView(gacha) 可能未重新 renderGachaView', 'src/ui.js', "if (viewName === 'gacha') {\n    renderGachaView();", "if (viewName === 'gacha') {"],
  ['單抽演出整合可能缺失', 'src/ui/gachaView.js', "await playPostPullPresentation({\n      pool,\n      mode: 'single'", "await skipped({\n      pool,\n      mode: 'single'"],
  ['十連演出整合可能缺失', 'src/ui/gachaView.js', "await playPostPullPresentation({\n      pool,\n      mode: 'ten'", "await skipped({\n      pool,\n      mode: 'ten'"],
  ['單抽演出整合可能缺失', 'src/ui/gachaView.js', 'await playSummonReveal({\n        rarity: highestRarity', 'await skipped({\n        rarity: highestRarity'],
  ['sweet 機率區塊疑似淺底白字', 'src/styles/06-rates-summon-reveal.css', 'color: #3D2633', 'color: #FFFFFF'],
  ['skip button 高度可能不足 44px', 'src/styles/06-rates-summon-reveal.css', '.summon-reveal-skip {\n  position: absolute;\n  right: max(16px, env(safe-area-inset-right));\n  bottom: max(24px, calc(env(safe-area-inset-bottom) + 16px));\n  min-height: 44px;', '.summon-reveal-skip {'],
  ['playSummonReveal finally 可能未移除 overlay', 'src/summonRevealService.js', '} finally {\n    removeSummonRevealOverlay();', '} finally {'],
  ['dev-reveal-tests 必須以', 'src/ui/settingsView.js', 'revealTests.hidden = !localDevOn', 'revealTests.hidden = false'],
  ['演出測試按鈕未綁定 testSummonReveal', 'src/ui.js', "testSummonReveal('UR')", "testSummonReveal('SSR')"],
  ['testSummonReveal 不應呼叫 pullOnce', 'src/ui/gachaView.js', '演出測試完成，未消耗星塵`, \'info\');', '`); pullOnce();'],
  ['動態 target 被寫死', 'src/collectionMilestoneService.js', "rarity: 'R', targetMode: 'dynamic'", "rarity: 'R', target: 12"],
  ['冒險手冊缺少返回更多頁的操作', 'index.html', /(<main id="view-handbook"[^]*?)data-goto="more"/, '<main id="view-handbook" class="view">'],
  ['收合標題列非整條可點擊的 button', 'src/ui/handbookView.js', 'data-action="handbook-toggle" data-section', 'data-section'],
  ['請確認信箱測試未僅依 isDebugMode 顯示', 'src/ui.js', "  document.getElementById('btn-dev-mailbox-clear')", "  if (isDebugMode()) document.getElementById('btn-dev-mailbox-clear')"],
];

test('the converted checks report nothing on the current source', async () => {
  const report = await reportWith();
  for (const [message] of BROKEN) assert.ok(!report.includes(message), message);
});

for (const [message, file, from, to] of BROKEN) {
  test(`broken ${file} is reported: ${message}`, async () => {
    assert.notEqual(read(file).replace(from, () => to), read(file), 'the sample edit no longer matches the source');
    assert.ok((await reportWith({ file, from, to })).includes(message));
  });
}

test('pet image cache is opened by its shared name, not a literal', () => {
  assert.doesNotMatch(read('src/healthCheckService.js'), /caches\.open\(['"`]/);
});
