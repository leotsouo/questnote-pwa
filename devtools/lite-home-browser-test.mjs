/** Lite home (docs/lite-home-spec.md) driven through the real UI on a guarded, disposable local database. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { startTestOrigin, evidenceDir, skipGuidedTour } from './browser-test-origin.mjs';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const server = process.argv[2]?.startsWith('http') ? null : await startTestOrigin();
const origin = server?.origin || process.argv[2];
assert.equal(new URL(origin).hostname, '127.0.0.1');
const marker = await (await fetch(origin + '/__onboarding_test_guard__')).json();
assert.equal(marker.purpose, 'questnote-onboarding-synthetic-only');
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--mute-audio'] });
const output = evidenceDir('lite-home');
await fs.mkdir(output, { recursive: true });
const steps = [];
const step = (name) => steps.push(name);
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Asia/Taipei', serviceWorkers: 'block' });
  await context.route('**/*', (route) => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') pageErrors.push(`console: ${message.text()}`); });
  await page.goto(origin + '/index.html');
  await skipGuidedTour(page);
  assert.equal(await page.evaluate(() => window.__questNoteOnboardingTest.databaseName), marker.databaseName);

  const home = page.locator('#lite-home');
  const status = page.locator('#lite-status-text');
  const row = (title) => page.locator('.lh-row', { has: page.locator('.lh-title', { hasText: new RegExp(`^${title}$`) }) });
  const view = (name) => page.evaluate(async (target) => (await import('/src/ui.js')).switchView(target), name);
  const wallet = () => page.evaluate(async () => (await (await import('/src/rewardService.js')).getWallet()).stardust);
  const tasks = () => page.evaluate(async () => (await import('/src/taskService.js')).getAllTasks());
  const taskByContent = async (content) => (await tasks()).find((task) => task.content === content || task.title === content);
  const settle = () => page.evaluate(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const finite = document.getAnimations().filter((animation) => Number.isFinite(animation.effect?.getComputedTiming().endTime));
    await Promise.race([Promise.allSettled(finite.map((animation) => animation.finished)), new Promise((resolve) => setTimeout(resolve, 1500))]);
  });
  const shot = async (name) => { await settle(); await page.screenshot({ path: `${output}/${name}` }); };
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  // The visible status text: the screen-reader-only 「（可復原）」 hint is checked separately.
  const statusIs = async (text, exact = false, id = 'lite-status-text') => page.waitForFunction(([expected, whole, lineId]) => {
    const line = document.getElementById(lineId);
    const value = [...(line?.childNodes || [])].filter((node) => !node.classList?.contains('lh-sr')).map((node) => node.textContent).join('');
    return whole ? value === expected : value.startsWith(expected) || value.includes(expected);
  }, [text, exact, id]);
  const srHint = () => page.evaluate(() => document.querySelector('#lite-status-text .lh-sr')?.textContent || '');
  const actionVisible = () => page.locator('#lite-status-action').isVisible();
  const taskById = async (id) => (await tasks()).find((task) => task.id === id);
  const waitTask = (id, field, value) => page.waitForFunction(async ([taskId, key, expected]) =>
    (await (await import('/src/taskService.js')).getAllTasks()).find((t) => t.id === taskId)?.[key] === expected, [id, field, value]);
  // The wallet grew by exactly the one reward the status line reports.
  const assertPaidOnce = async (walletBefore) => {
    const text = await page.locator('#lite-status-text').textContent();
    const paid = Number(text.match(/\+(\d+) 星塵/)?.[1]);
    assert.ok(paid > 0, `status reports a stardust reward: 「${text}」`);
    assert.equal(await wallet() - walletBefore, paid, 'wallet grew by one reward');
  };
  // Since V3.23.0 the lite settings page keeps 易讀模式 behind 「進階」; open it before reaching for that switch.
  const openAdvanced = async () => {
    const row = page.locator('#lite-settings-advanced [data-ls-action="advanced"]');
    if (await row.isVisible() && await row.getAttribute('aria-expanded') === 'false') await row.click();
  };
  // Lets any queued write or late achievement check land before a "nothing more happened" assertion.
  const quiet = () => page.waitForTimeout(1500);

  // 1. Flag off: the old home stays.
  assert.equal(await home.isHidden(), true, 'flag off: #lite-home hidden');
  assert.equal(await page.evaluate(() => document.body.dataset.liteHome), undefined, 'flag off: no data-lite-home');
  step('flag off keeps the old home');

  // 2. Seed through the services.
  await page.evaluate(async () => {
    if (!window.__questNoteOnboardingTest) throw Error('No database guard: refusing to seed');
    const [db, taskService, habitService, collectionService, filters] = await Promise.all(
      ['db', 'taskService', 'habitService', 'collectionService', 'taskFilterService'].map((name) => import(`/src/${name}.js`)));
    const dbName = (await db.openDB()).name;
    if (!/^QuestNoteTest-Onboarding-/.test(dbName)) throw Error(`Unexpected database ${dbName}`);
    const day = (offset) => {
      const date = new Date(`${filters.getTodayDateString()}T12:00:00`);
      date.setDate(date.getDate() + offset);
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    };
    await taskService.createTask({ content: '買牛奶', planToday: true });
    await taskService.createTask({ content: '繳水費', startDate: day(-4), dueDate: day(-2) });
    await habitService.createHabit({ name: '每天喝水', frequency: 'daily' });
    await collectionService.addPetToCollection('pet_n01');
    await collectionService.setCompanion('pet_n01');
    // One of every rarity plus a second N, so the collection grid has a shape to look at.
    for (const id of ['pet_n02', 'pet_r01', 'pet_sr01', 'pet_ssr01', 'pet_ur01']) await collectionService.addPetToCollection(id);
  });
  // The lite home re-applies itself on this event once the guided record has loaded; it must fire on launch.
  await page.addInitScript(() => document.addEventListener('questnote:guided-state-change', () => {
    window.__guidedStateEvents = (window.__guidedStateEvents || 0) + 1;
  }));
  await page.reload();
  await page.locator('#app-loader').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => window.__guidedStateEvents >= 1);
  step('seeded; guided state event fires on launch');

  // 3. Turn it on through the settings switch.
  await view('settings');
  await page.locator('label[for="lite-home-toggle"]').click();
  await page.waitForFunction(() => document.body.dataset.liteHome === 'on');
  await view('tasks');
  await home.waitFor({ state: 'visible' });
  await row('買牛奶').waitFor();
  assert.equal(await row('繳水費').locator('.lh-mark.is-overdue').count(), 1, 'overdue task is marked');
  assert.equal(await page.locator('.lh-row[data-kind="habit"]').count(), 1, 'the daily habit is listed');
  const hiddenSiblings = await page.evaluate(() => [...document.getElementById('view-tasks').children]
    .filter((el) => el.id !== 'lite-home').map((el) => getComputedStyle(el).display));
  assert.ok(hiddenSiblings.length > 0 && hiddenSiblings.every((display) => display === 'none'), `old home hidden: ${hiddenSiblings}`);
  assert.ok(await overflow() <= 0, '390: no horizontal overflow');
  const strip = await page.evaluate(() => document.querySelector('[data-lh="strip"] .lh-line')?.textContent || '');
  assert.ok(strip && !/祝福/.test(strip), `strip line is calm, got 「${strip}」`);
  await shot('home-dark.png');
  await page.setViewportSize({ width: 320, height: 844 });
  assert.ok(await overflow() <= 0, '320: no horizontal overflow');
  await shot('home-320.png');
  await page.setViewportSize({ width: 390, height: 844 });
  step('switch on, layout, no overflow at 390 and 320');

  // 4. Quick add.
  const input = page.locator('#lite-add-input');
  await input.fill('倒垃圾');
  await input.press('Enter');
  await row('倒垃圾').waitFor();
  await statusIs('加進今天了', true);
  assert.equal(await srHint(), '（可復原）', 'screen readers hear that 復原 is offered');
  assert.equal(await input.evaluate((el) => el === document.activeElement), true, 'input keeps focus');
  await input.fill('明天 繳電費');
  await input.press('Enter');
  await statusIs('排到明天了', true);
  assert.equal(await row('繳電費').count(), 0, 'tomorrow task is not on today');
  const tomorrow = await page.evaluate(async () => {
    const today = (await import('/src/taskFilterService.js')).getTodayDateString();
    return (await import('/src/reminderRules.js')).shiftDate(today, 1);
  });
  const electric = await taskByContent('繳電費');
  assert.ok(electric, 'stored 繳電費');
  assert.equal(electric.plannedDate, tomorrow);
  assert.equal(electric.content, '繳電費');
  step('quick add today and tomorrow');

  // 5. Complete, undo, complete again. This is the first completion ever: its achievement message must not take the
  // status line or its 復原 away; it goes to the second line.
  const milk = await taskByContent('買牛奶');
  const before = await wallet();
  await row('買牛奶').locator('[data-lh="check"]').click();
  await statusIs('完成了。');
  await waitTask(milk.id, 'completed', true);
  const afterComplete = await wallet();
  assert.ok(afterComplete > before, `wallet grew (${before} -> ${afterComplete})`);
  assert.equal(await page.locator('#toast-container .reward-toast:visible').count(), 0, 'no reward toast');
  await statusIs('成就解鎖', false, 'lite-status-extra');
  assert.ok((await page.locator('#lite-status-extra').textContent()).includes('初次啟程'), 'the first-completion achievement is on the second line');
  await statusIs('完成了。');
  assert.equal(await actionVisible(), true, '復原 survives the achievement message');
  assert.equal(await srHint(), '（可復原）');
  await shot('completed-status.png');
  await page.locator('#lite-status-action').click();
  await statusIs('已改回未完成，領到的星塵會留著。', true);
  assert.equal((await tasks()).find((t) => t.id === milk.id).completed, false, 'undo makes it incomplete');
  assert.equal(await wallet(), afterComplete, 'undo keeps the wallet');
  await row('買牛奶').locator('[data-lh="check"]').click();
  await statusIs('完成了。');
  await waitTask(milk.id, 'completed', true);
  assert.equal(await wallet(), afterComplete, 'no double reward');
  step('complete with the first-completion achievement on the second line, undo, complete again');

  // 6. Delete and undo.
  const trash = await taskByContent('倒垃圾');
  await row('倒垃圾').locator('[data-lh="expand"]').click();
  await row('倒垃圾').locator('[data-lh="edit-note"]').waitFor();
  await shot('editor.png');
  await row('倒垃圾').locator('[data-lh="delete"]').click();
  await row('倒垃圾').waitFor({ state: 'detached' });
  assert.equal(await page.locator('#modal-overlay.open').count(), 0, 'no confirm modal');
  await statusIs('刪掉了「倒垃圾」', true);
  assert.equal(await taskByContent('倒垃圾'), undefined, 'deleted from storage');
  await page.locator('#lite-status-action').click();
  await page.locator(`.lh-row[data-id="${trash.id}"]`).waitFor();
  await statusIs('放回來了。', true);
  const restored = await taskById(trash.id);
  for (const key of ['id', 'createdAt', 'updatedAt', 'rewardClaimed', 'content', 'subtasks']) {
    assert.deepEqual(restored[key], trash[key], `restored ${key} (expand + delete without edits never rewrote it)`);
  }
  step('delete without confirm, undo restores the same record');

  // 7. In-place edit.
  await row('倒垃圾').locator('[data-lh="expand"]').click();
  await row('倒垃圾').locator('[data-lh="edit-note"]').fill('資源回收也要');
  await row('倒垃圾').locator('[data-lh="collapse"]').click();
  await waitTask(trash.id, 'content', '倒垃圾\n資源回收也要');
  await page.locator('#lite-home .lh-row.is-open').waitFor({ state: 'detached' });
  step('edit note in place');

  // 7b. Two subtasks added in the same tick both persist (each write reads the record when its turn comes).
  await row('倒垃圾').locator('[data-lh="expand"]').click();
  await row('倒垃圾').locator('[data-lh="sub-add"]').waitFor();
  await page.evaluate(() => {
    const input = document.querySelector('#lite-home .lh-row.is-open [data-lh="sub-add"]');
    for (const text of ['分類', '綁袋子']) {
      input.value = text;
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    }
  });
  await page.waitForFunction(async (id) => ((await (await import('/src/taskService.js')).getAllTasks()).find((t) => t.id === id)?.subtasks || []).length >= 2, trash.id);
  await quiet();
  assert.deepEqual((await taskById(trash.id)).subtasks.map((sub) => sub.text), ['分類', '綁袋子'], 'both subtasks persisted, in order');
  assert.equal(await row('倒垃圾').locator('.lh-sub').count(), 2, 'both subtasks are listed');
  await row('倒垃圾').locator('[data-lh="collapse"]').click();
  step('two quick subtask adds both persist');

  // 7c. Check, then 刪除, in the same tick on an expanded row: completed once, not deleted, nothing to restore.
  await input.fill('洗碗');
  await input.press('Enter');
  await statusIs('加進今天了', true);
  const dishes = await taskByContent('洗碗');
  await row('洗碗').locator('[data-lh="expand"]').click();
  await row('洗碗').locator('[data-lh="delete"]').waitFor();
  const beforeDishes = await wallet();
  await page.evaluate((id) => {
    const open = document.querySelector(`#lite-home .lh-row[data-id="${id}"]`);
    open.querySelector('[data-lh="check"]').click();
    open.querySelector('[data-lh="delete"]').click();
  }, dishes.id);
  await waitTask(dishes.id, 'completed', true);
  await statusIs('完成了。');
  await quiet();
  const dishesAfter = await taskById(dishes.id);
  assert.ok(dishesAfter, 'not deleted');
  assert.equal(dishesAfter.completed, true, 'completed');
  assert.equal(dishesAfter.rewardClaimed, true, 'the reward is recorded as claimed');
  await assertPaidOnce(beforeDishes);
  const statusNow = await page.locator('#lite-status-text').textContent();
  assert.ok(!statusNow.includes('刪掉了'), `no delete status with a restorable snapshot (got 「${statusNow}」)`);
  assert.equal(await page.locator('.lh-row.is-open').count(), 0, 'the editor closed');
  step('check + delete in one tick: completed once, not deleted');

  // 7d. Double tap on the check of an expanded row whose title was just edited: completed (not toggled back), paid once.
  await input.fill('擦桌子');
  await input.press('Enter');
  await statusIs('加進今天了', true);
  const table = await taskByContent('擦桌子');
  await row('擦桌子').locator('[data-lh="expand"]').click();
  await row('擦桌子').locator('[data-lh="edit-title"]').fill('擦餐桌');
  const beforeTable = await wallet();
  await page.evaluate((id) => {
    const check = document.querySelector(`#lite-home .lh-row[data-id="${id}"] [data-lh="check"]`);
    check.click();
    check.click();
  }, table.id);
  await waitTask(table.id, 'completed', true);
  await statusIs('完成了。');
  await quiet();
  const tableAfter = await taskById(table.id);
  assert.equal(tableAfter.completed, true, 'ends completed');
  assert.equal(tableAfter.content, '擦餐桌', 'the edited title was saved first');
  await assertPaidOnce(beforeTable);
  assert.equal(await actionVisible(), true, 'the completion 復原 is offered');
  step('double tap on an edited, expanded row completes once');

  // 8. Habit.
  await page.locator('.lh-row[data-kind="habit"] [data-lh="check"]').click();
  await statusIs('習慣完成了。');
  const habitLogged = await page.evaluate(async () => {
    const today = (await import('/src/taskFilterService.js')).getTodayDateString();
    return (await (await import('/src/habitService.js')).getAllHabits()).every((habit) => habit.logs?.[today]?.completed === true);
  });
  assert.equal(habitLogged, true, 'habit log completed today');
  step('habit completion');

  // 9. Senior mode wins.
  await view('settings');
  await openAdvanced();
  await page.locator('label[for="reading-mode-toggle"]').click();
  await page.waitForFunction(() => document.body.dataset.readingMode === 'senior' && !document.getElementById('reading-mode-toggle').disabled);
  assert.equal(await page.locator('#lite-home-toggle').isDisabled(), true, 'lite toggle disabled in senior mode');
  await view('tasks');
  assert.equal(await page.evaluate(() => document.body.dataset.liteHome), undefined, 'senior: no data-lite-home');
  assert.equal(await home.isHidden(), true);
  assert.equal(await page.evaluate(() => [...document.getElementById('view-tasks').children]
    .some((el) => el.id !== 'lite-home' && getComputedStyle(el).display !== 'none')), true, 'senior home visible');
  await view('settings');
  await page.locator('label[for="reading-mode-toggle"]').click();
  await page.waitForFunction(() => document.body.dataset.readingMode === 'normal' && !document.getElementById('reading-mode-toggle').disabled);
  await view('tasks');
  await page.waitForFunction(() => document.body.dataset.liteHome === 'on');
  await home.waitFor({ state: 'visible' });
  step('senior mode takes precedence and releases');

  // 10. Light variant.
  const dark = await page.evaluate(() => getComputedStyle(document.getElementById('lite-home'), '::before').backgroundColor);
  await page.evaluate(async () => { const prefs = await import('/src/preferencesService.js'); await prefs.setTheme('sweet'); prefs.applyThemeToDocument('sweet'); });
  await page.waitForFunction(() => document.body.dataset.theme === 'sweet' || document.documentElement.dataset.theme === 'sweet');
  const light = await page.evaluate(() => getComputedStyle(document.getElementById('lite-home'), '::before').backgroundColor);
  assert.notEqual(light, dark, `light background differs (${dark} vs ${light})`);
  await page.waitForFunction(() => ![...document.querySelectorAll('#toast-container > *')].some((el) => el.getBoundingClientRect().height > 0), null, { timeout: 15000 });
  await shot('home-light.png');
  step('light variant');

  /* ---------- V3.19.0 partner page and two entries (docs/lite-partner-spec.md) ---------- */
  const visibleNav = () => page.evaluate(() => [...document.querySelectorAll('.bottom-nav .nav-item')]
    .filter((item) => item.getClientRects().length > 0).map((item) => item.dataset.view));
  const activeNav = () => page.evaluate(() => document.querySelector('.bottom-nav .nav-item.active')?.dataset.view);
  const activeView = () => page.evaluate(() => document.querySelector('.view.active')?.id);
  const navTo = (name) => page.locator(`.bottom-nav .nav-item[data-view="${name}"]`).click();
  const setTheme = (theme) => page.evaluate(async (name) => {
    const prefs = await import('/src/preferencesService.js');
    await prefs.setTheme(name);
    prefs.applyThemeToDocument(name);
  }, theme);
  const toastsGone = () => page.waitForFunction(() => ![...document.querySelectorAll('#toast-container > *')].some((el) => el.getBoundingClientRect().height > 0), null, { timeout: 15000 });

  // 12. Two entries while on; the old five come back when it is off.
  assert.deepEqual(await visibleNav(), ['tasks', 'partner'], 'lite on: only 今天 and 夥伴');
  assert.equal(await page.locator('.nav-item[data-view="tasks"] .nav-label').textContent(), '今天');
  const navIcon = (name) => page.locator(`.bottom-nav .nav-item[data-view="${name}"] .twilight-icon svg`).innerHTML();
  const [todayIcon, partnerIcon] = [await navIcon('tasks'), await navIcon('partner')];
  assert.ok(todayIcon && partnerIcon && todayIcon !== partnerIcon, '今天 and 夥伴 have different icons');
  await view('settings');
  assert.equal(await activeNav(), 'partner', 'settings selects 夥伴');
  await page.locator('label[for="lite-home-toggle"]').click();
  await page.waitForFunction(() => document.body.dataset.liteHome === undefined);
  assert.deepEqual(await visibleNav(), ['tasks', 'gacha', 'collection', 'expedition', 'more'], 'lite off: the five entries');
  assert.equal(await page.locator('.nav-item[data-view="tasks"] .nav-label').textContent(), '任務');
  assert.equal(await activeNav(), 'more', 'settings selects 更多 again');
  await view('partner');
  assert.equal(await activeView(), 'view-tasks', 'lite off: the partner page is not reachable');
  await view('settings');
  await page.locator('label[for="lite-home-toggle"]').click();
  await page.waitForFunction(() => document.body.dataset.liteHome === 'on');
  assert.deepEqual(await visibleNav(), ['tasks', 'partner']);
  step('nav: two entries on, five entries off, partner unreachable while off');

  // 13. The partner page, light (sweet), dark (default) and 320 wide.
  await navTo('partner');
  await page.locator('#view-partner.active').waitFor();
  assert.equal(await activeNav(), 'partner');
  await page.waitForFunction(() => ['gacha', 'collection', 'expedition', 'workshop', 'achievements']
    .every((row) => document.querySelector(`[data-lh-word="${row}"]`)?.textContent.trim()));
  const words = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-lh-word]')].map((el) => [el.dataset.lhWord, el.textContent])));
  assert.match(words.collection, /^\d+ \/ \d+$/, `collection word: ${words.collection}`);
  assert.ok(['可以召喚', '星塵還不夠'].includes(words.gacha), words.gacha);
  assert.ok(['探險中', '有人回來了', '隊伍待命'].includes(words.expedition), words.expedition);
  assert.ok(['可以製作', '材料還不夠'].includes(words.workshop), words.workshop);
  assert.ok(['有可以領取的', '慢慢來'].includes(words.achievements), words.achievements);
  assert.equal(await page.locator('#view-partner .lp-name').textContent(), '灰影幼狼');
  assert.match(await page.locator('#view-partner .lp-bond').textContent(), /^親密度 Lv\.\d+$/);
  const rowHeights = await page.locator('#view-partner .lp-row').evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect().height));
  assert.ok(rowHeights.length === 6 && rowHeights.every((height) => height >= 48), `rows at least 48px: ${rowHeights}`);
  assert.ok(await overflow() <= 0, 'partner 390: no horizontal overflow');
  await toastsGone();
  await shot('partner-light.png');
  await setTheme('default');
  await page.waitForFunction(() => document.body.dataset.theme === 'default' || document.documentElement.dataset.theme === 'default');
  await toastsGone();
  await shot('partner-dark.png');
  await setTheme('twilight');
  await page.waitForFunction(() => document.body.dataset.theme === 'twilight' || document.documentElement.dataset.theme === 'twilight');
  await toastsGone();
  await shot('partner-twilight.png');
  await setTheme('default');
  await page.waitForFunction(() => document.body.dataset.theme === 'default' || document.documentElement.dataset.theme === 'default');
  await page.setViewportSize({ width: 320, height: 700 });
  assert.ok(await overflow() <= 0, 'partner 320: no horizontal overflow');
  await shot('partner-320.png');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#view-partner .lp-art-button').click();
  await page.locator('#modal-overlay.open .pet-detail__feed-button').waitFor();
  await page.locator('#modal-close').click();
  await page.locator('#modal-overlay.open').waitFor({ state: 'detached' }).catch(() => page.waitForFunction(() => !document.querySelector('#modal-overlay.open')));
  step('partner page: real words, 48px rows, no overflow at 390 and 320, art opens the detail with 餵食');

  // 14. Every row reaches its screen with 夥伴 selected; workshop and achievements go back to the partner page.
  for (const [row, target] of [['gacha', 'view-gacha'], ['collection', 'view-collection'], ['expedition', 'view-expedition'],
    ['workshop', 'view-workshop'], ['achievements', 'view-achievements'], ['more', 'view-more']]) {
    await navTo('partner');
    await page.locator(`#view-partner [data-lh-go="${row}"]`).click();
    await page.locator(`#${target}.active`).waitFor();
    assert.equal(await activeNav(), 'partner', `${row}: 夥伴 stays selected`);
    if (row === 'workshop' || row === 'achievements') {
      await page.locator(`#${target} .page-back-btn`).click();
      await page.locator('#view-partner.active').waitFor();
    }
    // The first gacha visit plays the pool debut after a short delay; skip it like the layout tour does.
    const debut = page.locator('.dream-debut-skip');
    if (row === 'gacha' && await debut.waitFor({ timeout: 2000 }).then(() => true, () => false)) {
      await debut.click();
      await page.locator('.dream-debut-overlay').waitFor({ state: 'hidden' });
    }
  }
  // Entered from 更多, the same back button keeps going to 更多. Since V3.23.0 the lite 更多 hides its 工坊 row,
  // so the switch from 更多 goes through switchView (other entries such as teaching targets still land there).
  assert.equal(await page.locator('#view-more [data-goto="workshop"]').isVisible(), false, 'lite 更多 hides 工坊');
  await view('workshop');
  await page.locator('#view-workshop.active').waitFor();
  await page.locator('#view-workshop .page-back-btn').click();
  await page.locator('#view-more.active').waitFor();
  await page.locator('#view-more .lp-back').click();
  await page.locator('#view-partner.active').waitFor();
  step('rows reach their screens; back goes to 夥伴 from the partner page and to 更多 from 更多');

  // 15. 更多 -> 每日 screen -> back to 更多 -> 今天.
  // The summon page's 「前往每日祝福」 entry (shown only before checking in) lands on the 每日 screen, not the hidden old home.
  await view('gacha');
  await page.locator('#view-gacha.active').waitFor();
  await page.evaluate(() => {
    const entry = document.querySelector('#view-gacha [data-action="go-home-daily-blessing"]');
    if (entry) { entry.dataset.testRealEntry = 'yes'; return; }
    const stub = Object.assign(document.createElement('button'), { type: 'button', id: 'test-daily-entry' });
    stub.dataset.action = 'go-home-daily-blessing';
    document.getElementById('view-gacha').append(stub);
  });
  // A DOM click: the real entry may sit under the pool debut layer; the delegated handler is what is under test.
  await page.evaluate(() => document.querySelector('#view-gacha [data-action="go-home-daily-blessing"]').click());
  await page.waitForFunction(() => document.body.dataset.litePeek === 'daily');
  assert.equal(await activeView(), 'view-tasks', '前往每日祝福 lands on the tasks view in the 每日 screen');
  await page.locator('#homeDailyBlessingContainer').waitFor({ state: 'visible' });
  assert.equal(await page.locator('.home-hub__dot').evaluateAll((els) => els.filter((el) => el.getClientRects().length).length), 0, '每日: no visible hub dots');
  await page.evaluate(() => document.getElementById('test-daily-entry')?.remove());
  await navTo('partner');
  await page.locator('#view-partner [data-lh-go="more"]').click();
  await page.locator('#view-more.active').waitFor();
  const dailyRow = page.locator('#view-more [data-scroll-daily-blessing]');
  assert.equal(await dailyRow.locator('.more-menu-label').textContent(), '每日祝福與冒險任務');
  await dailyRow.click();
  await page.waitForFunction(() => document.body.dataset.litePeek === 'daily');
  await page.locator('#homeDailyBlessingContainer').waitFor({ state: 'visible' });
  assert.equal(await home.isHidden(), true, 'the lite home is hidden on the 每日 screen');
  assert.equal(await page.locator('#lite-peek-back').isVisible(), true);
  assert.equal(await page.locator('[data-lh="dock"]').isVisible(), false, 'no quick-add dock on the 每日 screen');
  assert.equal(await activeNav(), 'partner');
  assert.ok(await overflow() <= 0, '每日: no horizontal overflow');
  await toastsGone();
  await shot('daily-peek.png');
  await page.locator('#lite-peek-back').click();
  await page.locator('#view-more.active').waitFor();
  assert.equal(await page.evaluate(() => document.body.dataset.litePeek), undefined, 'leaving clears the 每日 screen');
  await dailyRow.click();
  await page.waitForFunction(() => document.body.dataset.litePeek === 'daily');
  await navTo('tasks');
  await home.waitFor({ state: 'visible' });
  assert.equal(await page.evaluate(() => document.body.dataset.litePeek), undefined);
  assert.equal(await page.locator('#lite-add-input').isVisible(), true, 'the quick add is back on 今天');
  assert.equal(await activeNav(), 'tasks');
  step('更多 -> 每日 screen with the blessing panel, back to 更多, 今天 restores the lite home');

  // 16. 更多 rows for the mailbox and the casino open their windows.
  await navTo('partner');
  await page.locator('#view-partner [data-lh-go="more"]').click();
  await page.locator('#view-more.active').waitFor();
  assert.equal(await page.locator('#view-more [data-lite-row="mailbox"]').isVisible(), true);
  assert.equal(await page.locator('#view-more [data-lite-row="casino"]').isVisible(), true);
  assert.equal(await page.locator('#view-more .more-menu-badge').evaluateAll((els) => els.filter((el) => el.getClientRects().length).length), 0, '更多: no visible badges');
  const rowIcon = (key) => page.locator(`#view-more [data-lite-row="${key}"] .twilight-icon svg`).innerHTML();
  const [mailIcon, casinoIcon] = [await rowIcon('mailbox'), await rowIcon('casino')];
  assert.ok(mailIcon && casinoIcon && mailIcon !== casinoIcon, 'mailbox and casino rows have different icons');
  assert.equal(await page.locator('#lite-peek-back').getAttribute('aria-label'), '返回更多');
  assert.equal(await page.locator('#view-more .lp-back').getAttribute('aria-label'), '返回夥伴');
  await toastsGone();
  await shot('more-lite.png');
  await page.locator('#view-more [data-lite-row="mailbox"]').click();
  await page.locator('#global-mailbox-modal.open').waitFor();
  await page.evaluate(async () => (await import('/src/ui.js')).closeGlobalMailbox());
  await page.waitForFunction(() => !document.querySelector('#global-mailbox-modal.open'));
  await page.locator('#view-more [data-lite-row="casino"]').click();
  await page.locator('#modal-overlay.open #daily-race-panel').waitFor();
  await page.locator('#modal-close').click();
  await page.waitForFunction(() => !document.querySelector('#modal-overlay.open'));
  step('更多: mailbox and casino rows open their windows');

  // 17. Senior mode: the old navigation, the partner page unreachable, the lite-only rows gone.
  await navTo('partner');
  await page.locator('#view-partner.active').waitFor();
  await view('settings');
  await openAdvanced();
  await page.locator('label[for="reading-mode-toggle"]').click();
  await page.waitForFunction(() => document.body.dataset.readingMode === 'senior' && !document.getElementById('reading-mode-toggle').disabled);
  const seniorNav = await visibleNav();
  assert.ok(!seniorNav.includes('partner') && seniorNav.includes('tasks') && seniorNav.includes('more'), `senior nav: ${seniorNav}`);
  assert.equal(await page.locator('.nav-item[data-view="tasks"] .nav-label').textContent(), '任務');
  await view('partner');
  assert.equal(await activeView(), 'view-tasks', 'senior: the partner page is not reachable');
  await view('more');
  assert.equal(await page.locator('#view-more .lite-only').evaluateAll((els) => els.filter((el) => el.getClientRects().length).length), 0, 'senior: no lite-only rows');
  await view('settings');
  await page.locator('label[for="reading-mode-toggle"]').click();
  await page.waitForFunction(() => document.body.dataset.readingMode === 'normal' && !document.getElementById('reading-mode-toggle').disabled);
  await page.waitForFunction(() => document.body.dataset.liteHome === 'on');
  step('senior mode restores the old navigation and hides the partner page');

  /* ---------- V3.20.0 collection page (docs/lite-collection-spec.md) ---------- */
  const cells = (kind = '') => page.locator(`#lite-collection .lc-cell${kind}`);
  const countText = async () => (await page.locator('#lite-collection .lc-count').textContent()).match(/已遇見 (\d+) \/ (\d+)/).slice(1).map(Number);
  const visibleIds = (ids) => page.evaluate((list) => list.filter((id) => document.getElementById(id)?.getClientRects().length > 0), ids);
  // Text colour against the first opaque background above it, or the page colour; returns the lowest ratio.
  const lowestContrast = (selectors) => page.evaluate((list) => {
    const parse = (color) => color.match(/[\d.]+/g).map(Number);
    const channel = (value) => { const v = value / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    const lum = ([r, g, b]) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
    const probe = document.createElement('i');
    probe.style.color = 'var(--lh-bg)';
    document.body.append(probe);
    const pageColor = parse(getComputedStyle(probe).color).slice(0, 3);
    probe.remove();
    const found = [];
    for (const selector of list) {
      for (const el of [...document.querySelectorAll(selector)].filter((node) => node.getClientRects().length).slice(0, 4)) {
        let background = pageColor;
        for (let node = el; node; node = node.parentElement) {
          const value = parse(getComputedStyle(node).backgroundColor);
          if (value.length === 3 || value[3] >= 0.99) { background = value.slice(0, 3); break; }
        }
        found.push({ selector, ratio: ratio(parse(getComputedStyle(el).color).slice(0, 3), background) });
      }
    }
    return found;
  }, selectors);
  const MILESTONE_TEXT = ['.collection-milestone__title', '.collection-milestone__description', '.collection-milestone__progress',
    '.collection-milestone-filter', '.collection-milestone__status', '.collection-milestone__claim', '.reward-claim-all'];

  // 19. Partner -> 圖鑑: only met pets, old filters and cards hidden, no overflow, dark / light / 320.
  await setTheme('default');
  await page.waitForFunction(() => document.body.dataset.theme === 'default' || document.documentElement.dataset.theme === 'default');
  await navTo('partner');
  await page.locator('#view-partner [data-lh-go="collection"]').click();
  await page.locator('#view-collection.active').waitFor();
  await cells().first().waitFor();
  const [met, total] = await countText();
  assert.ok(met >= 6 && total > met, `met ${met} of ${total}`);
  assert.equal(await cells(':not(.is-unmet)').count(), met, 'one cell per met pet');
  assert.equal(await cells('.is-unmet').count(), 0, 'unmet pets stay folded away');
  assert.equal(await page.locator('#lite-collection .lc-title').textContent(), '圖鑑');
  assert.equal(await page.locator('#lite-collection [data-lc-action="back"]').getAttribute('aria-label'), '返回夥伴');
  const allRows = await page.evaluate(() => [...document.querySelectorAll('#lite-collection .lc-row')].map((el) => el.textContent.replace(/\s+/g, ' ').trim()));
  assert.ok(allRows.some((text) => /^里程碑 \d+ \/ \d+/.test(text)), `milestone row: ${allRows}`);
  assert.ok(allRows.some((text) => text.startsWith(`還有 ${total - met} 位沒遇見`)), `unmet row: ${allRows}`);
  assert.deepEqual(await visibleIds(['collection-progress-summary', 'collection-companion', 'collection-series-filters', 'collection-filters', 'collection-grid', 'collection-milestones-panel']), [], 'old pieces are hidden');
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#view-collection > :not(#lite-collection)')]
    .filter((el) => el.getClientRects().length > 0).map((el) => el.id || el.className)), [], 'no other child of the view is visible, even ones a theme inserts');
  const firstArt = await page.locator('#lite-collection .lc-cell .lc-art').first().boundingBox();
  assert.ok(firstArt.width >= 80 && Math.abs(firstArt.width - firstArt.height) < 2, `square art ${firstArt.width}x${firstArt.height}`);
  assert.ok((await page.locator('#lite-collection .lc-cell').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height))).every((h) => h >= 44));
  const companionCell = page.locator('#lite-collection .lc-cell', { has: page.locator('.lc-mark') });
  assert.equal(await companionCell.count(), 1, 'exactly one companion mark');
  assert.equal(await companionCell.locator('.lc-mark').textContent(), '陪伴中');
  assert.ok(await overflow() <= 0, 'collection 390: no horizontal overflow');
  await toastsGone();
  await shot('collection-dark.png');
  await setTheme('sweet');
  await page.waitForFunction(() => document.body.dataset.theme === 'sweet' || document.documentElement.dataset.theme === 'sweet');
  await toastsGone();
  await shot('collection-light.png');
  await setTheme('default');
  await page.waitForFunction(() => document.body.dataset.theme === 'default' || document.documentElement.dataset.theme === 'default');
  await page.setViewportSize({ width: 320, height: 700 });
  assert.ok(await overflow() <= 0, 'collection 320: no horizontal overflow');
  const columns = await page.locator('#lite-collection .lc-grid').first().evaluate((grid) => getComputedStyle(grid).gridTemplateColumns.split(' ').length);
  assert.equal(columns, 3, '320 wide is still three columns');
  await toastsGone();
  await shot('collection-320.png');
  await page.setViewportSize({ width: 390, height: 844 });
  step('collection: only met pets in a grid, old pieces hidden, companion mark, no overflow at 390 and 320, dark and light');

  // 20. Search: fewer cells, the input keeps focus; an unknown name shows the empty line.
  const search = page.locator('#lite-collection-search');
  await search.click();
  await search.pressSequentially('灰影');
  assert.equal(await cells().count(), 1, 'name search narrows the grid');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'lite-collection-search', 'the input keeps focus while typing');
  await search.fill('ur');
  assert.equal(await cells(':not(.is-unmet)').count(), 1, 'rarity search, any case');
  await search.fill('不存在的名字');
  assert.equal(await cells().count(), 0);
  assert.equal(await page.locator('#lite-collection .lc-empty-text').first().textContent(), '找不到符合的夥伴');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'lite-collection-search');
  await search.fill('');
  assert.equal(await cells(':not(.is-unmet)').count(), met, 'clearing restores every met pet');
  step('search: name and rarity narrow the grid, the input keeps focus, empty state, clearing restores');

  // 21. A cell opens the existing detail window; closing returns to the collection.
  await cells(':not(.is-unmet)').first().click();
  await page.locator('#modal-overlay.open .pet-detail').waitFor();
  await page.locator('#modal-close').click();
  await page.waitForFunction(() => !document.querySelector('#modal-overlay.open'));
  assert.equal(await page.locator('#lite-collection').isVisible(), true, 'back on the lite collection');
  step('a cell opens the existing detail window');

  // 22. 「還有 N 位沒遇見」 unfolds N more cells and folds again.
  const unmetRow = page.locator('#lite-collection [data-lc-action="unmet"]');
  assert.equal(await unmetRow.getAttribute('aria-expanded'), 'false');
  await unmetRow.click();
  assert.equal(await unmetRow.getAttribute('aria-expanded'), 'true');
  await cells('.is-unmet').first().waitFor();
  assert.equal(await cells('.is-unmet').count(), total - met, 'N more cells');
  assert.equal(await page.locator('#lite-collection .lc-cell.is-unmet .lc-name-text').first().textContent(), '???', 'names stay hidden like the old collection');
  assert.ok(await overflow() <= 0, 'unmet: no horizontal overflow');
  await unmetRow.scrollIntoViewIfNeeded();
  await shot('collection-unmet.png');
  await cells('.is-unmet').first().click();
  await page.locator('#modal-overlay.open .pet-detail').waitFor();
  await page.locator('#modal-close').click();
  await page.waitForFunction(() => !document.querySelector('#modal-overlay.open'));
  await unmetRow.click();
  assert.equal(await cells('.is-unmet').count(), 0, 'folded again');
  assert.equal(await unmetRow.getAttribute('aria-expanded'), 'false');
  step('unmet row: N more cells, names hidden, detail opens, folds again');

  // 23. Milestones: one row, the old panel appears on tap, readable in dark and light, folds again.
  const milestoneRow = page.locator('#lite-collection [data-lc-action="milestones"]');
  await page.evaluate(() => window.scrollTo(0, 0));
  assert.equal(await milestoneRow.getAttribute('aria-expanded'), 'false');
  assert.equal(await page.locator('#collection-milestones-panel').isVisible(), false, 'folded: the panel is hidden');
  await milestoneRow.click();
  assert.equal(await milestoneRow.getAttribute('aria-expanded'), 'true');
  await page.locator('#collection-milestones-panel .collection-milestones-content').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#collection-milestones-panel .collection-milestones-toggle').isVisible(), false, 'its own header is replaced by our row');
  const panelBox = await page.locator('#collection-milestones-panel').boundingBox();
  const rowBox = await milestoneRow.boundingBox();
  const searchBox = await search.boundingBox();
  assert.ok(panelBox.y >= rowBox.y + rowBox.height - 1 && panelBox.y + panelBox.height <= searchBox.y + 1, 'the panel sits between the row and the search box');
  const darkContrast = await lowestContrast(MILESTONE_TEXT);
  assert.ok(darkContrast.length >= 3, `milestone text found: ${darkContrast.length}`);
  for (const { selector, ratio } of darkContrast) assert.ok(ratio >= 4.5, `dark ${selector} contrast ${ratio.toFixed(2)}`);
  assert.ok(await overflow() <= 0, 'milestones: no horizontal overflow');
  await toastsGone();
  await shot('collection-milestones.png');
  await setTheme('sweet');
  await page.waitForFunction(() => document.body.dataset.theme === 'sweet' || document.documentElement.dataset.theme === 'sweet');
  await settle(); // colours transition when the theme changes
  for (const { selector, ratio } of await lowestContrast(MILESTONE_TEXT)) assert.ok(ratio >= 4.5, `light ${selector} contrast ${ratio.toFixed(2)}`);
  await toastsGone();
  await shot('collection-milestones-light.png');
  await setTheme('default');
  await page.waitForFunction(() => document.body.dataset.theme === 'default' || document.documentElement.dataset.theme === 'default');
  await milestoneRow.click();
  assert.equal(await page.locator('#collection-milestones-panel').isVisible(), false, 'folded again');
  step('milestones: one row, the old panel between row and search, readable in dark and light, folds again');

  // 24. Back goes to 夥伴; with the switch off the old collection returns and the lite one is gone.
  await page.locator('#lite-collection [data-lc-action="back"]').click();
  await page.locator('#view-partner.active').waitFor();
  assert.equal(await activeNav(), 'partner');
  await view('settings');
  await page.locator('label[for="lite-home-toggle"]').click();
  await page.waitForFunction(() => document.body.dataset.liteHome === undefined);
  await view('collection');
  await page.locator('#view-collection.active').waitFor();
  assert.equal(await page.locator('#lite-collection').isVisible(), false, 'switch off: the lite collection is gone');
  await page.locator('#view-collection .identity-surface').waitFor({ state: 'visible' });
  await page.locator('#view-collection .identity-surface .collection-card').first().waitFor({ state: 'visible' });
  await view('settings');
  await page.locator('label[for="lite-home-toggle"]').click();
  await page.waitForFunction(() => document.body.dataset.liteHome === 'on');
  await view('collection');
  await page.locator('#lite-collection .lc-cell').first().waitFor();
  assert.equal(await page.locator('#lite-collection').isVisible(), true, 'switch on again: shown without another refresh');
  step('back to 夥伴; switch off restores the old collection, on again restores the lite one');

  // 25. The switch flips while the collection page stays open (the same attribute senior mode and the guided tour set).
  const flipSwitch = (on) => page.evaluate(() => document.getElementById('lite-home-toggle').click())
    .then(() => page.waitForFunction((want) => (document.body.dataset.liteHome === 'on') === want, on));
  const oldSurface = async () => {
    await page.locator('#view-collection .identity-surface').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#lite-collection').isVisible(), false, 'lite collection hidden while off');
  };
  const litePage = async () => {
    await page.locator('#lite-collection .lc-cell').first().waitFor({ state: 'visible' });
    assert.equal(await cells().count(), met, 'met cells only');
    assert.equal(await page.locator('#view-collection .identity-surface').isVisible(), false, 'old surface hidden while on');
  };
  await flipSwitch(false);
  await oldSurface();
  assert.ok(await page.locator('#encounter-collection-milestones .collection-milestones-toggle').count() > 0, 'encounter milestones have content');
  await flipSwitch(true);
  await litePage();
  step('switch flips on the open collection page: both directions redraw');

  // 26. Milestones open here, collapsed on the encounter page, then back: our row and the old panel agree.
  await milestoneRow.click();
  await page.locator('#collection-milestones-panel .collection-milestones-content').waitFor({ state: 'visible' });
  await flipSwitch(false);
  await oldSurface();
  const encounterToggle = page.locator('#encounter-collection-milestones .collection-milestones-toggle');
  await encounterToggle.waitFor({ state: 'visible' });
  if (await encounterToggle.getAttribute('aria-expanded') === 'true') await encounterToggle.click();
  await page.waitForFunction(() => document.querySelector('#encounter-collection-milestones .collection-milestones-toggle')?.getAttribute('aria-expanded') === 'false');
  await flipSwitch(true);
  await litePage();
  assert.equal(await milestoneRow.getAttribute('aria-expanded'), 'false', 'our row starts folded after a flip');
  await milestoneRow.click();
  await page.locator('#collection-milestones-panel .collection-milestones-content').waitFor({ state: 'visible' });
  await milestoneRow.click();
  step('milestone state does not drift across a switch flip');

  // 27. Unmet cells name themselves 「???」 first; searching updates the polite live line.
  await search.fill('不存在的名字');
  await page.waitForFunction(() => document.querySelector('#lite-collection [data-lc="live"]')?.textContent === '找不到符合的夥伴');
  await search.fill('ur');
  await page.waitForFunction(() => /^找到 \d+ 位$/.test(document.querySelector('#lite-collection [data-lc="live"]')?.textContent || ''));
  assert.equal(await page.locator('#lite-collection [data-lc="live"]').getAttribute('aria-live'), 'polite');
  assert.equal(await page.locator('#lite-collection [role="status"]').count(), 0, 'one live region only');
  await search.fill('');
  await page.locator('#lite-collection [data-lc-action="unmet"]').click();
  await cells('.is-unmet').first().waitFor();
  assert.ok((await cells('.is-unmet').first().getAttribute('aria-label')).startsWith('???'), 'unmet label starts with the visible text');
  assert.ok((await cells('.is-unmet').first().getAttribute('data-lc-focus')).startsWith('pet-'));
  await page.locator('#lite-collection [data-lc-action="unmet"]').click();
  step('unmet label starts with ???, search updates the live line');

  /* ---------- V3.21.0 summon page (docs/lite-summon-spec.md) ---------- */
  const lite = page.locator('#lite-gacha');
  const single = page.locator('#lite-gacha [data-lg-action="pull"][data-lg-count="1"]');
  const ten = page.locator('#lite-gacha [data-lg-action="pull"][data-lg-count="10"]');
  const pityText = () => page.locator('#lite-gacha [data-lg="pity"]').textContent();
  const pityNumbers = async () => (await pityText()).match(/^再 (\d+) 次必得 SSR · 再 (\d+) 次必得 UR$/)?.slice(1).map(Number);
  const summonFacts = () => page.evaluate(async () => {
    const [gacha, reward, collection, economy] = await Promise.all(['gachaService', 'rewardService', 'collectionService', 'encounterEconomyService'].map((name) => import(`/src/${name}.js`)));
    const stats = await gacha.getGachaStats();
    return { stats, stardust: (await reward.getWallet()).stardust, owned: (await collection.getCollection()).length,
      fragments: (await economy.getEncounterEconomy())?.balance || 0 };
  });
  const skipDebut = async () => {
    const debut = page.locator('.dream-debut-overlay [data-role="skip"]');
    if (await debut.waitFor({ timeout: 2500 }).then(() => true, () => false)) {
      await debut.click().catch(() => {});
      await page.locator('.dream-debut-overlay').waitFor({ state: 'detached' });
    }
  };
  const seedStardust = async (amount) => {
    await page.evaluate(async (value) => {
      if (!window.__questNoteOnboardingTest) throw Error('No database guard: refusing to seed');
      await (await import('/src/rewardService.js')).setStardust(value);
    }, amount);
    await page.reload();
    await page.locator('#app-loader').waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.body.dataset.liteHome === 'on');
  };
  const openSummon = async () => {
    await navTo('partner');
    await page.locator('#view-partner [data-lh-go="gacha"]').click();
    await page.locator('#view-gacha.active').waitFor();
    await skipDebut();
    await lite.waitFor({ state: 'visible' });
  };
  // Skips the encounter ceremony until its committed result (one) or batch summary (ten), then closes it like a user.
  const finishReveal = async () => {
    await page.locator('#identity-reveal-dialog').waitFor({ state: 'visible', timeout: 15000 });
    const done = page.locator('#identity-reveal-dialog .reveal-shell[data-phase="result"]');
    for (let i = 0; i < 80 && !(await done.isVisible()); i += 1) {
      const skip = page.locator('[data-identity-action="skip-reveal"]:visible, .dream-bloom-overlay [data-action="skip"]:visible');
      if (await skip.count()) await skip.first().click().catch(() => {});
      await page.waitForTimeout(250);
    }
    await done.waitFor();
    await page.locator('[data-identity-action="skip-reveal"]').first().click();
    await page.locator('#identity-reveal-dialog').waitFor({ state: 'hidden' });
  };
  // Whichever kind of draw happened: skip to its end (result phase or batch summary) and close it.
  const finishAny = async () => {
    await page.locator('#identity-reveal-dialog').waitFor({ state: 'visible', timeout: 15000 });
    const end = page.locator('#identity-reveal-dialog .reveal-shell[data-phase="result"], #identity-reveal-dialog .batch-summary');
    for (let i = 0; i < 80 && !(await end.first().isVisible().catch(() => false)); i += 1) {
      const skip = page.locator('[data-identity-action="skip-reveal"]:visible, .dream-bloom-overlay [data-action="skip"]:visible');
      if (await skip.count()) await skip.first().click().catch(() => {});
      await page.waitForTimeout(250);
    }
    await end.first().waitFor();
    if (await page.locator('#identity-reveal-dialog .batch-summary').isVisible()) await page.locator('#identity-reveal-dialog .batch-summary [data-identity-action="close-reveal"]').last().click();
    else await page.locator('[data-identity-action="skip-reveal"]').first().click();
    await page.locator('#identity-reveal-dialog').waitFor({ state: 'hidden' });
  };
  const SUMMON_HIDDEN = ['.identity-surface', '.pool-navigation', '.summon-wallet', '.guided-feature-hint', '#gacha-ssr-bar', '#gacha-ur-bar',
    '#gacha-theme-stage', '#gacha-daily-blessing-entry', '#gacha-panel', '.summon-sanctuary'];
  const visibleSummonOld = () => page.evaluate((list) => list.filter((selector) => [...document.querySelectorAll(`#view-gacha ${selector}`)].some((el) => el.getClientRects().length > 0)), SUMMON_HIDDEN);

  // 28. Partner -> 召喚: hero, two buttons, wallet and pity; the old rail, bars and hint are hidden; dark / light / 320.
  await setTheme('default');
  await seedStardust(1050);
  await openSummon();
  await single.waitFor({ state: 'visible' });
  assert.equal(await page.locator('#lite-gacha .lg-title').textContent(), '召喚');
  assert.equal(await page.locator('#lite-gacha [data-lg-action="back"]').getAttribute('aria-label'), '返回夥伴');
  await page.locator('#lite-gacha .lg-art').waitFor({ state: 'visible' });
  await page.waitForFunction(() => document.querySelector('#lite-gacha .lg-art')?.complete && document.querySelector('#lite-gacha .lg-art').naturalWidth > 0);
  const artBox = await page.locator('#lite-gacha .lg-art').boundingBox();
  assert.ok(artBox.width <= 260.5 && Math.abs(artBox.width - artBox.height) < 2, `square art up to 260px: ${artBox.width}x${artBox.height}`);
  const cost = Number((await single.textContent()).match(/^召喚一次 · (\d+) 星塵$/)?.[1]);
  assert.ok(cost > 0, `single text: ${await single.textContent()}`);
  assert.equal(await ten.textContent(), `召喚十次 · ${cost * 10} 星塵`);
  assert.equal(await single.isEnabled(), true);
  assert.equal(await ten.isEnabled(), true);
  assert.equal(await page.locator('#lite-gacha [data-lg="wallet"]').textContent(), '現有 1,050 星塵');
  const pityBefore = await pityNumbers();
  assert.ok(pityBefore, `pity line: ${await pityText()}`);
  assert.deepEqual(await visibleSummonOld(), [], 'old pieces are hidden');
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#view-gacha > :not(#lite-gacha)')]
    .filter((el) => el.getClientRects().length > 0).map((el) => el.id || el.className)), [], 'no other child of the view is visible');
  const accentButtons = await page.evaluate(() => {
    const accent = getComputedStyle(document.querySelector('#lite-gacha .lg-pull')).backgroundColor;
    return [...document.querySelectorAll('#lite-gacha button')].filter((el) => el.getClientRects().length && getComputedStyle(el).backgroundColor === accent).length;
  });
  assert.equal(accentButtons, 1, 'one accent button on the page');
  const targets = await page.locator('#lite-gacha button').evaluateAll((els) => els.filter((el) => el.getClientRects().length).map((el) => el.getBoundingClientRect().height));
  assert.ok(targets.every((height) => height >= 44), `tap targets at least 44px: ${targets}`);
  assert.ok(await overflow() <= 0, 'summon 390: no horizontal overflow');
  await toastsGone();
  await shot('summon-dark.png');
  await setTheme('sweet');
  await page.waitForFunction(() => document.body.dataset.theme === 'sweet' || document.documentElement.dataset.theme === 'sweet');
  await toastsGone();
  await shot('summon-light.png');
  await setTheme('default');
  await page.waitForFunction(() => document.body.dataset.theme === 'default' || document.documentElement.dataset.theme === 'default');
  await page.setViewportSize({ width: 320, height: 700 });
  assert.ok(await overflow() <= 0, 'summon 320: no horizontal overflow');
  await toastsGone();
  await shot('summon-320.png');
  await page.setViewportSize({ width: 390, height: 844 });
  step('summon: hero, buttons, wallet and pity line; old pieces hidden; one accent; 44px targets; no overflow at 390 and 320');

  // 29. A single draw through the main button: the old reveal plays, then wallet, pity and collection move once.
  const beforePull = await summonFacts();
  await single.click();
  await finishReveal();
  await page.waitForFunction(() => !document.querySelector('#lite-gacha [data-lg-count="1"]').disabled);
  const afterPull = await summonFacts();
  assert.equal(afterPull.stats.totalPulls - beforePull.stats.totalPulls, 1, 'one draw');
  assert.equal(beforePull.stardust - afterPull.stardust, cost, 'charged one price');
  assert.ok(afterPull.owned > beforePull.owned || afterPull.fragments > beforePull.fragments, 'a new collection record or encounter fragments');
  assert.equal(await page.locator('#lite-gacha [data-lg="wallet"]').textContent(), `現有 ${afterPull.stardust.toLocaleString('zh-TW')} 星塵`);
  const pityAfter = await pityNumbers();
  const counters = afterPull.stats.poolPity?.[afterPull.stats.selectedPoolId] || {};
  assert.ok(pityAfter[1] === pityBefore[1] - 1 || counters.urPity === 0, `UR count went down by one (or reset): ${pityBefore} -> ${pityAfter}`);
  assert.ok(pityAfter[0] === pityBefore[0] - 1 || counters.ssrPity === 0, `SSR count went down by one (or reset): ${pityBefore} -> ${pityAfter}`);
  assert.equal(await lite.isVisible(), true, 'back on the lite summon page');
  step('single draw: old reveal, one charge, pity and wallet redrawn, collection grows');

  // 30. Two taps in the same tick draw once.
  const beforeDouble = await summonFacts();
  await page.evaluate(() => {
    const button = document.querySelector('#lite-gacha [data-lg-count="1"]');
    button.click();
    button.click();
  });
  await finishReveal();
  await page.waitForFunction(() => !document.querySelector('#lite-gacha [data-lg-count="1"]').disabled);
  await quiet();
  const afterDouble = await summonFacts();
  assert.equal(afterDouble.stats.totalPulls - beforeDouble.stats.totalPulls, 1, 'double tap draws once');
  assert.equal(beforeDouble.stardust - afterDouble.stardust, cost, 'double tap charges once');
  step('double tap draws and charges once');

  // 31. Not enough stardust: the main button is off and names the gap.
  await seedStardust(40);
  await openSummon();
  await page.waitForFunction((text) => document.querySelector('#lite-gacha [data-lg-count="1"]')?.textContent === text, `還差 ${cost - 40} 星塵`);
  assert.equal(await single.isDisabled(), true);
  assert.equal(await ten.isDisabled(), true);
  assert.equal(await ten.textContent(), `十次還差 ${cost * 10 - 40} 星塵`);
  await toastsGone();
  await shot('summon-short.png');
  // The off state of both buttons stays readable in dark and light.
  const offText = ['#lite-gacha .lg-pull', '#lite-gacha .lg-pull-ten'];
  assert.equal((await lowestContrast(offText)).length, 2, 'both off buttons measured');
  for (const { selector, ratio } of await lowestContrast(offText)) assert.ok(ratio >= 4.5, `dark off ${selector} contrast ${ratio.toFixed(2)}`);
  await setTheme('sweet');
  await page.waitForFunction(() => document.body.dataset.theme === 'sweet' || document.documentElement.dataset.theme === 'sweet');
  await settle();
  for (const { selector, ratio } of await lowestContrast(offText)) assert.ok(ratio >= 4.5, `light off ${selector} contrast ${ratio.toFixed(2)}`);
  await setTheme('default');
  await page.waitForFunction(() => document.body.dataset.theme === 'default' || document.documentElement.dataset.theme === 'default');
  step('short of stardust: both buttons off with the gap, readable in dark and light');

  // 32. Pools: the name opens a text list; another pool changes the name, hero and price through the old switch path.
  const poolButton = page.locator('#lite-gacha [data-lg-action="pools"]');
  assert.equal(await poolButton.getAttribute('aria-expanded'), 'false');
  const poolBefore = await poolButton.textContent();
  const heroBefore = await page.locator('#lite-gacha .lg-art').getAttribute('src');
  await poolButton.click();
  assert.equal(await poolButton.getAttribute('aria-expanded'), 'true');
  const rows = page.locator('#lite-gacha [data-lg-pool]');
  assert.ok(await rows.count() >= 2, 'at least two pools');
  // The app's icon language swaps the ✓ glyph for its check icon.
  const currentWord = page.locator('#lite-gacha [data-lg-pool][aria-current="true"] .lg-row-word');
  assert.equal((await currentWord.textContent()).replace('✓', '').trim(), '目前');
  assert.equal(await currentWord.locator('.qn-inline-icon').count() + ((await currentWord.textContent()).includes('✓') ? 1 : 0), 1, 'with one check mark');
  assert.ok(await overflow() <= 0, 'pools: no horizontal overflow');
  await toastsGone();
  await shot('summon-pools.png');
  const target = await page.locator('#lite-gacha [data-lg-pool]:not([aria-current])').first().getAttribute('data-lg-pool');
  await page.locator(`#lite-gacha [data-lg-pool="${target}"]`).click();
  await skipDebut();
  await page.waitForFunction((id) => document.querySelector('#gacha-pool-select')?.value === id, target);
  await page.waitForFunction((before) => document.querySelector('#lite-gacha [data-lg-action="pools"]')?.textContent !== before, poolBefore);
  assert.equal(await page.locator('#lite-gacha [data-lg-pool]').count(), 0, 'the list folded');
  assert.equal((await summonFacts()).stats.selectedPoolId, target, 'stored through the old switch');
  assert.notEqual(await page.locator('#lite-gacha .lg-art').getAttribute('src'), heroBefore, 'hero follows the pool');
  assert.match(await single.textContent(), /^(召喚一次 · \d+ 星塵|還差 \d+ 星塵)$/);
  step('pools: text list, ✓ 目前, another pool switches name, hero and price');

  // 33. 「機率與詳情」 shows the old rates (readable), folds again.
  const details = page.locator('#lite-gacha [data-lg-action="details"]');
  assert.equal(await page.locator('#gacha-rates').isVisible(), false, 'folded: no rates');
  await details.click();
  assert.equal(await details.getAttribute('aria-expanded'), 'true');
  await page.locator('#gacha-rates .rate-tag').first().waitFor({ state: 'visible' });
  await page.locator('#gacha-theme-details dl').waitFor({ state: 'visible' });
  const detailText = ['#gacha-rates .rate-tag__label', '#gacha-rates .rate-tag__value', '#gacha-theme-details dt', '#gacha-theme-details dd'];
  const detailContrast = await lowestContrast(detailText);
  assert.ok(detailContrast.length >= 4, `detail text found: ${detailContrast.length}`);
  for (const { selector, ratio } of detailContrast) assert.ok(ratio >= 4.5, `dark ${selector} contrast ${ratio.toFixed(2)}`);
  assert.ok(await overflow() <= 0, 'details: no horizontal overflow');
  await details.evaluate((row) => row.scrollIntoView({ block: 'start' }));
  await toastsGone();
  await shot('summon-details.png');
  await setTheme('sweet');
  await page.waitForFunction(() => document.body.dataset.theme === 'sweet' || document.documentElement.dataset.theme === 'sweet');
  await settle();
  for (const { selector, ratio } of await lowestContrast(detailText)) assert.ok(ratio >= 4.5, `light ${selector} contrast ${ratio.toFixed(2)}`);
  await setTheme('default');
  await page.waitForFunction(() => document.body.dataset.theme === 'default' || document.documentElement.dataset.theme === 'default');
  await details.click();
  assert.equal(await page.locator('#gacha-rates').isVisible(), false, 'folded again');
  step('details: the old rates and pool details, readable in dark and light, fold again');

  // 33b. A pool whose awakening is still locked: 「機率與詳情」 shows no partner name or picture from the expansion.
  const poolsOnPage = async () => { await page.locator('#lite-gacha [data-lg-action="pools"]').click(); };
  const choose = async (id) => {
    await poolsOnPage();
    await page.locator(`#lite-gacha [data-lg-pool="${id}"]`).click();
    await skipDebut();
    await page.waitForFunction((value) => document.querySelector('#gacha-pool-select')?.value === value, id);
    await page.waitForFunction(() => !document.querySelector('#lite-gacha [data-lg-count="1"]').disabled);
  };
  const price = async (button) => Number((await button.textContent()).match(/(\d+) 星塵$/)[1]);
  await seedStardust(30000);
  await openSummon();
  await choose('eternal_slumber_bloom');
  await page.waitForFunction(() => document.getElementById('lite-gacha').dataset.awakeningLocked === 'true');
  const hiddenNames = await page.evaluate(async (poolId) => {
    const { resolvePoolPresentationModel } = await import('/src/poolContentContract.js');
    const pools = (await (await fetch('/data/pools.json')).json()).pools;
    const pets = await (await fetch('/data/pets.json')).json();
    const model = resolvePoolPresentationModel(pools.find((pool) => pool.id === poolId), Array.isArray(pets) ? pets : pets.pets, {}, { visualLocked: true });
    return [...model.unlock.previewPets, model.unlock.rewardPet].filter(Boolean).map((pet) => pet.name);
  }, 'eternal_slumber_bloom');
  assert.ok(hiddenNames.length >= 2, `expansion partner names from the catalog: ${hiddenNames}`);
  await page.locator('#lite-gacha [data-lg-action="details"]').click();
  await page.locator('#gacha-awakening-panel').evaluate((panel) => { panel.open = true; });
  await page.locator('#gacha-awakening-progress').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#gacha-awakening-preview').isVisible(), false, 'locked: no partner preview');
  assert.equal(await page.locator('#gacha-awakening-rate-note').isVisible(), false, 'locked: no reward line');
  const visibleText = await page.evaluate(() => document.body.innerText);
  for (const name of hiddenNames) assert.ok(!visibleText.includes(name), `locked: ${name} is not on the page`);
  await toastsGone();
  await page.locator('#gacha-awakening-panel').evaluate((panel) => panel.scrollIntoView({ block: 'center' }));
  await shot('summon-awakening-locked.png');
  await page.locator('#lite-gacha [data-lg-action="details"]').click();
  step('locked awakening pool: details show title, bar and progress only; no expansion partner name or picture');

  // 33c. A ten-draw through the second button: the old ceremony, one ten-price charge, ten pulls counted.
  // Not the awakening pool: ten more draws there would reach its unlock threshold and start that ceremony.
  await openSummon();
  await choose('standard');
  const tenPrice = await price(ten);
  const singlePrice = await price(single);
  const beforeTen = await summonFacts();
  await ten.click();
  await finishAny();
  await page.waitForFunction(() => !document.querySelector('#lite-gacha [data-lg-count="10"]').disabled);
  const afterTen = await summonFacts();
  assert.equal(afterTen.stats.totalPulls - beforeTen.stats.totalPulls, 10, 'ten draws counted');
  assert.equal(beforeTen.stardust - afterTen.stardust, tenPrice, 'charged the ten price');
  step('ten draw: old ceremony, ten pulls counted, one ten-price charge');

  // 33d. One single and one ten tap in the same tick draw only one of them.
  const beforeMix = await summonFacts();
  await page.evaluate(() => {
    document.querySelector('#lite-gacha [data-lg-count="1"]').click();
    document.querySelector('#lite-gacha [data-lg-count="10"]').click();
  });
  await finishAny();
  await page.waitForFunction(() => !document.querySelector('#lite-gacha [data-lg-count="1"]').disabled);
  await quiet();
  const afterMix = await summonFacts();
  const mixPulls = afterMix.stats.totalPulls - beforeMix.stats.totalPulls;
  assert.ok(mixPulls === 1 || mixPulls === 10, `one kind of draw only: ${mixPulls}`);
  assert.equal(beforeMix.stardust - afterMix.stardust, mixPulls === 1 ? singlePrice : tenPrice, 'charged once, at the matching price');
  step('single and ten in the same tick: one draw, one charge');

  // 33e. Draw right after a pool switch: the new pool's price, and the new pool is the stored one.
  await openSummon();
  await poolsOnPage();
  const other = await page.locator('#lite-gacha [data-lg-pool]:not([aria-current])').first().getAttribute('data-lg-pool');
  await page.locator('#lite-gacha [data-lg-action="pools"]').click();
  await choose(other);
  const newPrice = await price(single);
  const beforeSwitch = await summonFacts();
  await single.click();
  await finishReveal();
  await page.waitForFunction(() => !document.querySelector('#lite-gacha [data-lg-count="1"]').disabled);
  const afterSwitch = await summonFacts();
  assert.equal(afterSwitch.stats.selectedPoolId, other, 'the new pool is stored');
  assert.equal(beforeSwitch.stardust - afterSwitch.stardust, newPrice, 'charged the new pool price');
  assert.equal(afterSwitch.stats.totalPulls - beforeSwitch.stats.totalPulls, 1);
  step('draw right after a pool switch uses the new pool');

  // 34. The switch flips while the summon page stays open; both directions redraw.
  await flipSwitch(false);
  await page.locator('#view-gacha .identity-surface').waitFor({ state: 'visible' });
  assert.equal(await lite.isVisible(), false, 'off: the lite summon page is gone');
  await page.locator('#view-gacha .pool-navigation').waitFor({ state: 'visible' });
  await flipSwitch(true);
  await lite.waitFor({ state: 'visible' });
  assert.equal(await page.locator('#view-gacha .identity-surface').isVisible(), false, 'on: the old surface is hidden');
  assert.deepEqual(await visibleSummonOld(), []);
  step('switch flips on the open summon page: both directions redraw');

  // 35. Switch off: the old summon page is back.
  await view('settings');
  await page.locator('label[for="lite-home-toggle"]').click();
  await page.waitForFunction(() => document.body.dataset.liteHome === undefined);
  await view('gacha');
  await page.locator('#view-gacha .summon-sanctuary').waitFor({ state: 'visible' });
  assert.equal(await lite.isVisible(), false);
  assert.ok(await page.locator('#view-gacha [data-identity-action="summon"]').isVisible(), 'the old summon button is back');
  await view('settings');
  await page.locator('label[for="lite-home-toggle"]').click();
  await page.waitForFunction(() => document.body.dataset.liteHome === 'on');
  step('switch off restores the old summon page');

  /* ---------- V3.22.0 expedition page (docs/lite-rest-spec.md A) ---------- */
  const liteExp = page.locator('#lite-expedition');
  const teamLine = page.locator('#lite-expedition .le-team');
  const claimButton = page.locator('#lite-expedition [data-le-action="claim"]');
  const expFacts = () => page.evaluate(async () => {
    const [reward, expedition] = await Promise.all(['rewardService', 'expeditionService'].map((name) => import(`/src/${name}.js`)));
    const wallet = await reward.getWallet();
    return { energy: wallet.adventureEnergy, stardust: wallet.stardust, active: await expedition.getActiveExpedition(), journeys: (await expedition.getRecentExpeditions()).length };
  });
  const reloadLite = async () => {
    await page.reload();
    await page.locator('#app-loader').waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.body.dataset.liteHome === 'on');
  };
  const openExpedition = async () => {
    await navTo('partner');
    // The row, not the 「探險隊回來了 · 去看看」 notice, which goes to the same page once a team is back.
    await page.locator('#view-partner .lp-row[data-lh-go="expedition"]').click();
    await page.locator('#view-expedition.active').waitFor();
    await liteExp.waitFor({ state: 'visible' });
  };
  const visibleExpOld = () => page.evaluate(() => [...document.querySelectorAll('#view-expedition > :not(#lite-expedition)')]
    .filter((el) => el.getClientRects().length > 0).map((el) => el.id || el.className));

  // 36. Partner -> 探險: energy, area rows with thumbnails, 更多探險; the old page is hidden; dark / light / 320.
  await setTheme('default');
  await page.evaluate(async () => {
    if (!window.__questNoteOnboardingTest) throw Error('No database guard: refusing to seed');
    await (await import('/src/rewardService.js')).addAdventureEnergy(5);
  });
  await reloadLite();
  await openExpedition();
  const expBefore = await expFacts();
  assert.ok(expBefore.energy >= 5 && !expBefore.active, `seeded energy, no team out: ${JSON.stringify({ energy: expBefore.energy, active: Boolean(expBefore.active) })}`);
  assert.equal(await page.locator('#lite-expedition .le-title').textContent(), '探險');
  assert.equal(await page.locator('#lite-expedition [data-le-action="back"]').getAttribute('aria-label'), '返回夥伴');
  assert.equal(await page.locator('#lite-expedition [data-le="energy"]').textContent(), `冒險能量 ${expBefore.energy}`);
  assert.equal(await teamLine.count(), 0, 'no team line while nobody is out');
  const areaCount = await page.evaluate(async () => (await (await fetch('/data/expeditions.json')).json()).areas?.length ?? 0);
  assert.ok(areaCount >= 2, `areas in the catalog: ${areaCount}`);
  assert.equal(await page.locator('#lite-expedition [data-le-area]').count(), areaCount, 'one row per area');
  const mist = page.locator('#lite-expedition [data-le-area="mist_forest"]');
  assert.equal(await mist.locator('.le-area-word').textContent(), '可派遣');
  assert.match(await mist.locator('.le-area-meta').textContent(), /^\d+ (分鐘|小時.*) · 能量 \d+( · 首次)?$/);
  await page.waitForFunction(() => {
    const img = document.querySelector('#lite-expedition [data-le-area="mist_forest"] .le-thumb');
    return img?.complete && img.naturalWidth > 0;
  });
  const thumb = await mist.locator('.le-thumb').boundingBox();
  assert.ok(Math.abs(thumb.width - 56) < 1 && Math.abs(thumb.height - 56) < 1, `56px thumbnail: ${thumb.width}x${thumb.height}`);
  assert.equal(await mist.locator('.le-thumb').getAttribute('loading'), 'lazy');
  assert.deepEqual(await visibleExpOld(), [], 'no other child of the view is visible');
  assert.equal(await page.locator('#lite-expedition [data-le-action="more"]').getAttribute('aria-expanded'), 'false');
  const expTargets = await page.locator('#lite-expedition button').evaluateAll((els) => els.filter((el) => el.getClientRects().length).map((el) => el.getBoundingClientRect().height));
  assert.ok(expTargets.every((height) => height >= 44), `tap targets at least 44px: ${expTargets}`);
  const expText = ['#lite-expedition .le-area-name', '#lite-expedition .le-area-meta', '#lite-expedition .le-area-word', '#lite-expedition .le-energy'];
  for (const { selector, ratio } of await lowestContrast(expText)) assert.ok(ratio >= 4.5, `dark ${selector} contrast ${ratio.toFixed(2)}`);
  assert.ok(await overflow() <= 0, 'expedition 390: no horizontal overflow');
  await toastsGone();
  await shot('expedition-dark.png');
  await setTheme('sweet');
  await page.waitForFunction(() => document.body.dataset.theme === 'sweet' || document.documentElement.dataset.theme === 'sweet');
  await settle();
  for (const { selector, ratio } of await lowestContrast(expText)) assert.ok(ratio >= 4.5, `light ${selector} contrast ${ratio.toFixed(2)}`);
  await toastsGone();
  await shot('expedition-light.png');
  await setTheme('default');
  await page.waitForFunction(() => document.body.dataset.theme === 'default' || document.documentElement.dataset.theme === 'default');
  await page.setViewportSize({ width: 320, height: 700 });
  assert.ok(await overflow() <= 0, 'expedition 320: no horizontal overflow');
  await toastsGone();
  await shot('expedition-320.png');
  await page.setViewportSize({ width: 390, height: 844 });
  step('expedition: energy, area rows with 56px thumbnails, old page hidden, 44px targets, readable, no overflow at 390 and 320');

  // 37. A row opens the old dispatch window; one real dispatch spends energy and the team line appears.
  await mist.click();
  const dispatch = page.locator('#expedition-dispatch-modal');
  await dispatch.waitFor({ state: 'visible' });
  await page.locator('#expedition-dispatch-modal [data-action="dispatch-select-pet"]:not([disabled])').first().click();
  await page.locator('#expedition-dispatch-modal [data-action="dispatch-confirm"]:not([disabled])').click();
  await dispatch.waitFor({ state: 'detached' });
  await teamLine.waitFor({ state: 'visible' });
  const away = await expFacts();
  assert.ok(away.active, 'a team is out');
  assert.ok(away.energy < expBefore.energy, `energy spent: ${expBefore.energy} -> ${away.energy}`);
  await page.waitForFunction((energy) => document.querySelector('#lite-expedition [data-le="energy"]')?.textContent === `冒險能量 ${energy}`, away.energy);
  assert.match(await teamLine.textContent(), /^迷霧森林 · 還要 \d+ 分鐘$/);
  assert.equal(await claimButton.count(), 0, 'no 領取 while the team is away');
  assert.equal(await mist.locator('.le-area-word').textContent(), '探險中');
  assert.equal(await page.locator('#lite-expedition [data-le-area]:not([data-le-area="mist_forest"]) .le-area-word').first().textContent().then((text) => ['隊伍在外', '未解鎖'].includes(text)), true);
  step('row opens the old dispatch window; one dispatch spends energy; the team line shows the time left');

  // 38. Time moves past the return: 「領取」 is the accent and runs the old claim once (a double tap claims once).
  await page.evaluate(async () => {
    if (!window.__questNoteOnboardingTest) throw Error('No database guard: refusing to seed');
    await (await import('/src/expeditionService.js')).forceCompleteActiveExpedition();
  });
  await reloadLite();
  await openExpedition();
  await claimButton.waitFor({ state: 'visible' });
  assert.equal(await page.locator('#lite-expedition .le-team-text').textContent(), '迷霧森林回來了');
  assert.equal(await claimButton.isEnabled(), true);
  const claimColors = await claimButton.evaluate((el) => {
    const probe = document.createElement('i');
    probe.style.color = 'var(--lh-accent)';
    document.body.append(probe);
    const accent = getComputedStyle(probe).color;
    probe.remove();
    return { background: getComputedStyle(el).backgroundColor, accent };
  });
  assert.equal(claimColors.background, claimColors.accent, '領取 is the accent');
  const beforeClaim = await expFacts();
  await page.evaluate(() => {
    const button = document.querySelector('#lite-expedition [data-le-action="claim"]');
    button.click();
    button.click();
  });
  await page.locator('#expedition-reward-close').waitFor({ state: 'visible' });
  await page.locator('#expedition-reward-close').click();
  await teamLine.waitFor({ state: 'detached' });
  await quiet();
  const afterClaim = await expFacts();
  assert.equal(afterClaim.active, null, 'the team is home');
  assert.ok(afterClaim.stardust > beforeClaim.stardust, `reward paid: ${beforeClaim.stardust} -> ${afterClaim.stardust}`);
  assert.equal(afterClaim.journeys - beforeClaim.journeys, 1, 'claimed once');
  assert.equal(await page.locator('#lite-expedition [data-le="live"]').textContent(), '已領取探險收穫');
  assert.equal(await mist.locator('.le-area-word').textContent().then((text) => ['可派遣', '能量不足'].includes(text)), true);
  step('returned team: 領取 is the accent, runs the old claim and report once, reward paid');

  // 39. 「更多探險」 opens the old camp, exploration and archive in place, readable; folds again.
  const more = page.locator('#lite-expedition [data-le-action="more"]');
  await more.click();
  assert.equal(await more.getAttribute('aria-expanded'), 'true');
  await page.locator('#expedition-camp .camp-card').waitFor({ state: 'visible' });
  await page.locator('#exploration-panel .exploration-panel__wrap').waitFor({ state: 'visible' });
  await page.locator('#expedition-archive .journey-archive').waitFor({ state: 'visible' });
  const moreText = ['#expedition-camp .camp-card__summary strong', '#expedition-camp .camp-card__summary small', '#exploration-panel .exploration-panel__toggle-title', '#expedition-archive .journey-archive__summary strong'];
  const moreContrast = await lowestContrast(moreText);
  assert.ok(moreContrast.length >= 3, `more text found: ${moreContrast.length}`);
  for (const { selector, ratio } of moreContrast) assert.ok(ratio >= 4.5, `dark ${selector} contrast ${ratio.toFixed(2)}`);
  assert.ok(await overflow() <= 0, 'more: no horizontal overflow');
  await more.evaluate((row) => row.scrollIntoView({ block: 'start' }));
  await toastsGone();
  await shot('expedition-more.png');
  await more.click();
  assert.equal(await page.locator('#expedition-camp').isVisible(), false, 'folded again');
  step('更多探險: the old camp, exploration and archive, readable; folds again');

  // 40. The switch flips while the expedition page stays open; both directions redraw.
  await more.click();
  await flipSwitch(false);
  await page.locator('#expedition-areas').waitFor({ state: 'visible' });
  assert.equal(await liteExp.isVisible(), false, 'off: the lite expedition page is gone');
  await flipSwitch(true);
  await liteExp.waitFor({ state: 'visible' });
  assert.deepEqual(await visibleExpOld(), [], 'on: the old page is hidden and 更多探險 starts folded');
  assert.equal(await more.getAttribute('aria-expanded'), 'false');
  step('switch flips on the open expedition page: both directions redraw');

  // 41. Switch off: the old expedition page is back.
  await view('settings');
  await page.locator('label[for="lite-home-toggle"]').click();
  await page.waitForFunction(() => document.body.dataset.liteHome === undefined);
  await view('expedition');
  await page.locator('#expedition-energy').waitFor({ state: 'visible' });
  await page.locator('#expedition-areas [data-action="open-dispatch"]').first().waitFor({ state: 'visible' });
  assert.equal(await liteExp.isVisible(), false);
  await view('settings');
  await page.locator('label[for="lite-home-toggle"]').click();
  await page.waitForFunction(() => document.body.dataset.liteHome === 'on');
  step('switch off restores the old expedition page');

  /* ---------- V3.23.0 更多 and 設定 (docs/lite-rest-spec.md B) ---------- */
  // Visible elements in screen order (CSS order moves them, so DOM order is not enough).
  const shown = (selector, read) => page.evaluate(([css, how]) => [...document.querySelectorAll(css)]
    .filter((el) => el.getClientRects().length > 0)
    .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
    .map((el) => (how === 'text' ? el.textContent.trim() : el.className.split(' ').find((name) => name.startsWith('settings-')) || el.id || el.className)), [selector, read]);
  const MORE_ROWS = ['習慣', '每日祝福與冒險任務', '信箱', '星辰賭場', '冒險手冊', '每週回顧', '設定', '使用教學', '意見與問題回報', '分享 QuestNote'];
  const FIRST_LAYER = ['settings-lite-home', 'settings-font-size', 'settings-reminders', 'settings-backup', 'lite-settings-advanced'];
  const settingsSections = () => shown('#view-settings > :is(section, #lite-settings-advanced)');
  const advanced = page.locator('#lite-settings-advanced [data-ls-action="advanced"]');

  // 42. 更多: two text groups, no emoji, descriptions or badges; 成就 and 工坊 hidden; 48px rows.
  await setTheme('default');
  await page.waitForFunction(() => document.body.dataset.theme === 'default' || document.documentElement.dataset.theme === 'default');
  await navTo('partner');
  await page.locator('#view-partner [data-lh-go="more"]').click();
  await page.locator('#view-more.active').waitFor();
  assert.deepEqual(await shown('#view-more .more-group', 'text'), ['日常', '其他']);
  assert.deepEqual(await shown('#view-more .more-menu-label', 'text'), MORE_ROWS, 'rows in the two groups');
  const groupTops = await page.locator('#view-more .more-group').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top));
  const weeklyTop = await page.locator('#view-more [data-goto="weekly-review"]').evaluate((el) => el.getBoundingClientRect().top);
  // 每週回顧 follows 冒險手冊 in the DOM, so it stays in 其他 to keep screen and reading order the same.
  assert.ok(groupTops[1] < weeklyTop, '每週回顧 sits in 其他');
  for (const hidden of ['.more-menu-icon', '.more-menu-desc', '.more-menu-badge', '[data-goto="achievements"]', '[data-goto="workshop"]', '.more-support > summary', '.more-version-section']) {
    assert.equal(await page.locator(`#view-more ${hidden}`).evaluateAll((els) => els.filter((el) => el.getClientRects().length).length), 0, `更多: ${hidden} hidden`);
  }
  assert.equal(await page.locator('#view-more').evaluate((el) => /\p{Extended_Pictographic}/u.test(el.innerText)), false, '更多: no emoji');
  const moreHeights = await page.locator('#view-more .more-menu-item').evaluateAll((els) => els.filter((el) => el.getClientRects().length).map((el) => el.getBoundingClientRect().height));
  // Sub-pixel layout can report 47.99998 for a 48px row.
  assert.ok(moreHeights.length === MORE_ROWS.length && moreHeights.every((height) => height >= 47.9), `rows at least 48px: ${moreHeights}`);
  for (const { selector, ratio } of await lowestContrast(['#view-more .more-menu-label', '#view-more .more-group'])) assert.ok(ratio >= 4.5, `dark ${selector} contrast ${ratio.toFixed(2)}`);
  assert.ok(await overflow() <= 0, '更多 390: no horizontal overflow');
  await toastsGone();
  await shot('more-lite-groups.png');
  await page.setViewportSize({ width: 320, height: 700 });
  assert.ok(await overflow() <= 0, '更多 320: no horizontal overflow');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#view-more .more-menu-item[data-goto="guide"]').click();
  await page.locator('#view-guide.active').waitFor();
  await view('more');
  await flipSwitch(false);
  assert.equal(await page.locator('#view-more .more-support').evaluate((el) => el.open), false, 'off: 教學與支援 folded again');
  assert.equal(await page.locator('#view-more [data-goto="achievements"]').isVisible(), true, 'off: 成就 is back');
  assert.ok(await page.locator('#view-more .more-menu-desc').first().isVisible(), 'off: descriptions are back');
  assert.equal(await page.locator('#view-more .more-group').evaluateAll((els) => els.filter((el) => el.getClientRects().length).length), 0, 'off: no group headings');
  await flipSwitch(true);
  assert.deepEqual(await shown('#view-more .more-menu-label', 'text'), MORE_ROWS, 'on again: the groups are back');
  step('更多: two text groups, no emoji, descriptions or badges, 成就 and 工坊 hidden, 48px rows, off restores the old page');

  // 43. 設定: the four first-layer sections without frames, 「進階」 folded; font size works from the first layer.
  await page.locator('#view-more .more-menu-item[data-goto="settings"]').click();
  await page.locator('#view-settings.active').waitFor();
  assert.deepEqual(await settingsSections(), FIRST_LAYER, 'first layer only, in order');
  assert.equal(await advanced.getAttribute('aria-expanded'), 'false');
  assert.equal(await page.locator('#view-settings .page-subtitle').isVisible(), false);
  assert.equal(await page.locator('#view-settings .settings-backup').evaluate((el) => getComputedStyle(el).boxShadow === 'none' && getComputedStyle(el).backgroundColor === 'rgba(0, 0, 0, 0)'), true, 'no card frame');
  assert.ok((await advanced.boundingBox()).height >= 44, '進階 is a 44px target');
  for (const { selector, ratio } of await lowestContrast(['#view-settings .section-title', '#view-settings .ls-advanced-name'])) assert.ok(ratio >= 4.5, `dark ${selector} contrast ${ratio.toFixed(2)}`);
  assert.ok(await overflow() <= 0, '設定 390: no horizontal overflow');
  await toastsGone();
  await shot('settings-dark.png');
  await setTheme('sweet');
  await page.waitForFunction(() => document.body.dataset.theme === 'sweet' || document.documentElement.dataset.theme === 'sweet');
  await settle();
  for (const { selector, ratio } of await lowestContrast(['#view-settings .section-title', '#view-settings .ls-advanced-name'])) assert.ok(ratio >= 4.5, `light ${selector} contrast ${ratio.toFixed(2)}`);
  await toastsGone();
  await shot('settings-light.png');
  await setTheme('default');
  await page.waitForFunction(() => document.body.dataset.theme === 'default' || document.documentElement.dataset.theme === 'default');
  await page.setViewportSize({ width: 320, height: 700 });
  assert.ok(await overflow() <= 0, '設定 320: no horizontal overflow');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#font-size-picker label', { has: page.locator('input[value="large"]') }).click();
  await page.waitForFunction(() => document.documentElement.dataset.fontSize === 'large');
  assert.equal(await page.evaluate(async () => (await (await import('/src/preferencesService.js')).getUserPreferences()).fontSize), 'large', 'stored');
  await page.locator('#font-size-picker label', { has: page.locator('input[value="standard"]') }).click();
  await page.waitForFunction(() => document.documentElement.dataset.fontSize === 'standard');
  step('設定: four first-layer sections without frames, 進階 folded, readable in dark and light, font size works');

  // 44. 「進階」 shows the other sections in their old order; reading mode switches the lite home off and the page back.
  await advanced.click();
  assert.equal(await advanced.getAttribute('aria-expanded'), 'true');
  const opened = await settingsSections();
  assert.deepEqual(opened.slice(0, FIRST_LAYER.length), FIRST_LAYER, 'first layer stays on top');
  assert.deepEqual(opened.slice(FIRST_LAYER.length).filter((name) => name !== 'dev-tools-section'),
    ['settings-reading-mode', 'settings-theme', 'card', 'settings-stats', 'settings-version', 'settings-danger'], 'the rest in the old order');
  assert.equal(await page.locator('#lite-settings-advanced [data-ls="live"]').textContent(), '已展開進階設定');
  assert.ok(await overflow() <= 0, '進階: no horizontal overflow');
  await advanced.evaluate((row) => row.scrollIntoView({ block: 'start' }));
  await toastsGone();
  await shot('settings-advanced.png');
  await page.locator('label[for="reading-mode-toggle"]').click();
  await page.waitForFunction(() => document.body.dataset.readingMode === 'senior' && !document.getElementById('reading-mode-toggle').disabled);
  assert.equal(await page.evaluate(() => document.body.dataset.liteHome), undefined, 'reading mode turns the lite home off');
  const seniorSections = await settingsSections();
  assert.equal(seniorSections[0], 'settings-reading-mode', `the old order is back: ${seniorSections}`);
  assert.ok(!seniorSections.includes('lite-settings-advanced'), 'no 進階 row');
  await page.locator('label[for="reading-mode-toggle"]').click();
  await page.waitForFunction(() => document.body.dataset.readingMode === 'normal' && !document.getElementById('reading-mode-toggle').disabled);
  await page.waitForFunction(() => document.body.dataset.liteHome === 'on');
  assert.deepEqual(await settingsSections(), FIRST_LAYER, 'on again: folded');
  assert.equal(await advanced.getAttribute('aria-expanded'), 'false');
  step('進階: the other sections in the old order; reading mode restores the old page and folds 進階 on return');

  // 45. The switch flips while 設定 stays open; both directions redraw.
  await advanced.click();
  await flipSwitch(false);
  const offSections = await settingsSections();
  assert.equal(offSections[0], 'settings-reading-mode', `off: the old order: ${offSections}`);
  assert.ok(offSections.includes('settings-danger') && !offSections.includes('lite-settings-advanced'));
  assert.equal(await page.locator('#view-settings .page-subtitle').isVisible(), true, 'off: the subtitle is back');
  await flipSwitch(true);
  assert.deepEqual(await settingsSections(), FIRST_LAYER, 'on: folded again');
  assert.equal(await advanced.getAttribute('aria-expanded'), 'false');
  step('switch flips on the open settings page: both directions redraw');

  /* ---------- V3.24.0 工坊 and 成就 (docs/lite-rest-spec.md C) ---------- */
  const liteWs = page.locator('#lite-workshop');
  const liteAch = page.locator('#lite-achievements');
  // Children of the view other than the old header and our container that still take space.
  const visibleOld = (viewName, keep) => page.evaluate(([name, id]) => [...document.querySelectorAll(`#view-${name} > :not(.page-header, #${id})`)]
    .filter((el) => el.getClientRects().length > 0).map((el) => el.id || el.className), [viewName, keep]);
  const wsFacts = () => page.evaluate(async () => {
    const [reward, workshop] = await Promise.all(['rewardService', 'workshopService'].map((name) => import(`/src/${name}.js`)));
    const wallet = await reward.getWallet();
    return { leaf: wallet.materials?.forest_leaf || 0, food: (await workshop.getInventory()).items?.item_small_spirit_food || 0 };
  });
  const accentOf = (locator) => locator.evaluate((el) => {
    const probe = document.createElement('i');
    probe.style.color = 'var(--lh-accent)';
    document.body.append(probe);
    const accent = getComputedStyle(probe).color;
    probe.remove();
    return getComputedStyle(el).backgroundColor === accent;
  });
  const lightTheme = async () => {
    await setTheme('sweet');
    await page.waitForFunction(() => document.body.dataset.theme === 'sweet' || document.documentElement.dataset.theme === 'sweet');
    await settle();
  };
  const darkTheme = async () => {
    await setTheme('default');
    await page.waitForFunction(() => document.body.dataset.theme === 'default' || document.documentElement.dataset.theme === 'default');
  };

  // 46. Partner -> 工坊: 製作 / 送禮, recipe rows with craftable ones first, the old page hidden; dark / light.
  await darkTheme();
  await page.evaluate(async () => {
    if (!window.__questNoteOnboardingTest) throw Error('No database guard: refusing to seed');
    await (await import('/src/rewardService.js')).addMaterial('forest_leaf', 6);
  });
  await reloadLite();
  await navTo('partner');
  await page.locator('#view-partner [data-lh-go="workshop"]').click();
  await page.locator('#view-workshop.active').waitFor();
  await liteWs.waitFor({ state: 'visible' });
  assert.equal(await page.locator('#view-workshop .page-back-btn').getAttribute('aria-label'), '返回夥伴');
  assert.equal(await page.locator('#view-workshop .page-subtitle').isVisible(), false, 'no subtitle');
  assert.deepEqual(await visibleOld('workshop', 'lite-workshop'), [], 'only the header and the lite page');
  assert.equal(await liteWs.locator('[data-lw-tab="craft"]').getAttribute('aria-pressed'), 'true', 'the old 材料 tab gives way to 製作');
  const craftStates = await liteWs.locator('.lw-craft').evaluateAll((els) => els.map((el) => !el.disabled));
  assert.ok(craftStates.length >= 2 && craftStates[0], `rows: ${craftStates}`);
  assert.deepEqual(craftStates, [...craftStates].sort((a, b) => Number(b) - Number(a)), 'craftable rows first');
  const foodCraft = liteWs.locator('[data-lw-craft="item_small_spirit_food"]');
  const foodMeta = liteWs.locator('.lw-row', { has: page.locator('[data-lw-craft="item_small_spirit_food"]') }).locator('.lw-meta');
  assert.match(await foodMeta.textContent(), /^材料：.+ \d+\/2$/);
  assert.equal(await foodCraft.isEnabled(), true);
  assert.equal(await accentOf(foodCraft), true, '製作 is the accent');
  const wsTargets = await page.locator('#view-workshop button').evaluateAll((els) => els.filter((el) => el.getClientRects().length).map((el) => el.getBoundingClientRect().height));
  assert.ok(wsTargets.every((height) => height >= 44), `tap targets at least 44px: ${wsTargets}`);
  const wsText = ['#lite-workshop .lw-name', '#lite-workshop .lw-meta', '#lite-workshop .lw-tab', '#view-workshop .page-title'];
  for (const { selector, ratio } of await lowestContrast(wsText)) assert.ok(ratio >= 4.5, `dark ${selector} contrast ${ratio.toFixed(2)}`);
  assert.ok(await overflow() <= 0, 'workshop 390: no horizontal overflow');
  await toastsGone();
  await shot('workshop-dark.png');
  await lightTheme();
  for (const { selector, ratio } of await lowestContrast(wsText)) assert.ok(ratio >= 4.5, `light ${selector} contrast ${ratio.toFixed(2)}`);
  await toastsGone();
  await shot('workshop-light.png');
  await darkTheme();
  await page.setViewportSize({ width: 320, height: 700 });
  assert.ok(await overflow() <= 0, 'workshop 320: no horizontal overflow');
  await page.setViewportSize({ width: 390, height: 844 });
  step('workshop: 製作 tab, craftable rows first with materials, old page hidden, 44px targets, readable, no overflow');

  // 47. 製作 runs the old craft once (a double tap crafts once): the material goes down, the item up.
  const wsBefore = await wsFacts();
  await page.evaluate(() => {
    const button = document.querySelector('#lite-workshop [data-lw-craft="item_small_spirit_food"]');
    button.click();
    button.click();
  });
  await page.waitForFunction(() => document.querySelector('#lite-workshop [data-lw="live"]')?.textContent.startsWith('已製作'));
  await quiet();
  const wsAfter = await wsFacts();
  assert.equal(wsBefore.leaf - wsAfter.leaf, 2, `materials spent once: ${wsBefore.leaf} -> ${wsAfter.leaf}`);
  assert.equal(wsAfter.food - wsBefore.food, 1, 'crafted once');
  assert.ok((await foodMeta.textContent()).endsWith(` ${wsAfter.leaf}/2`), 'the row shows the new count');
  step('製作: the old craft runs once, materials go down, the row updates');

  // 48. 送禮 shows the old gift UI in place, flat; 製作 comes back.
  await liteWs.locator('[data-lw-tab="gift"]').click();
  await page.locator('#workshop-content .workshop-gift-layout').waitFor({ state: 'visible' });
  assert.equal(await liteWs.locator('[data-lw-tab="gift"]').getAttribute('aria-pressed'), 'true');
  assert.equal(await liteWs.locator('[data-lw="list"]').isVisible(), false);
  assert.deepEqual(await visibleOld('workshop', 'lite-workshop'), ['workshop-content'], 'only the old gift content joins');
  assert.equal(await page.locator('#workshop-content .workshop-gift-section').first().evaluate((el) => getComputedStyle(el).boxShadow), 'none', 'no card shadow');
  assert.ok(await page.locator('#workshop-content .workshop-gift-item').first().isVisible(), 'the crafted gift is offered');
  assert.ok(await overflow() <= 0, '送禮: no horizontal overflow');
  await liteWs.locator('[data-lw-tab="craft"]').click();
  await liteWs.locator('[data-lw="list"]').waitFor({ state: 'visible' });
  assert.deepEqual(await visibleOld('workshop', 'lite-workshop'), []);
  await page.locator('#view-workshop .page-back-btn').click();
  await page.locator('#view-partner.active').waitFor();
  step('送禮: the old gift UI in place without card shadows; back goes to 夥伴');

  // 49. Partner -> 成就: 全部 / 可領取 / 已完成, the claimable row first with 領取; dark / light.
  await page.locator('#view-partner [data-lh-go="achievements"]').click();
  await page.locator('#view-achievements.active').waitFor();
  await liteAch.waitFor({ state: 'visible' });
  const craftClaim = liteAch.locator('[data-la-claim="ach_first_craft"]');
  await craftClaim.waitFor({ state: 'visible' });
  assert.equal(await page.locator('#view-achievements .page-back-btn').getAttribute('aria-label'), '返回夥伴');
  assert.deepEqual(await visibleOld('achievements', 'lite-achievements'), [], 'only the header and the lite page');
  assert.deepEqual(await liteAch.locator('[data-la-filter]').evaluateAll((els) => els.map((el) => `${el.textContent}:${el.getAttribute('aria-pressed')}`)),
    ['全部:true', '可領取:false', '已完成:false']);
  const claimOrder = await liteAch.locator('.la-row').evaluateAll((els) => els.map((el) => el.classList.contains('is-claimable')));
  assert.ok(claimOrder.length > 2, `rows: ${claimOrder.length}`);
  assert.deepEqual(claimOrder, [...claimOrder].sort((a, b) => Number(b) - Number(a)), 'claimable rows first');
  assert.match(await liteAch.locator('.la-row:not(.is-claimable) .la-meta').first().textContent(), /^(\d+ \/ \d+|已完成)$/);
  assert.equal(await accentOf(craftClaim), true, '領取 is the accent');
  const claimableCount = claimOrder.filter(Boolean).length;
  const claimAll = liteAch.locator('[data-claim-all="achievements"]');
  assert.ok(await claimAll.isVisible(), 'the existing 一鍵領取 shows in lite');
  assert.equal((await claimAll.locator('.reward-claim-all__count').textContent()).trim(), String(claimableCount), '一鍵領取 count matches the claimable rows');
  assert.ok(await liteAch.locator('[data-la-action="titles"]').isVisible(), '稱號管理 stays as the last row');
  const achTargets = await page.locator('#view-achievements button').evaluateAll((els) => els.filter((el) => el.getClientRects().length).map((el) => el.getBoundingClientRect().height));
  assert.ok(achTargets.every((height) => height >= 44), `tap targets at least 44px: ${achTargets}`);
  const achText = ['#lite-achievements .la-name', '#lite-achievements .la-meta', '#lite-achievements .la-filter', '#lite-achievements .la-titles'];
  for (const { selector, ratio } of await lowestContrast(achText)) assert.ok(ratio >= 4.5, `dark ${selector} contrast ${ratio.toFixed(2)}`);
  assert.ok(await overflow() <= 0, 'achievements 390: no horizontal overflow');
  await toastsGone();
  await shot('achievements-dark.png');
  await lightTheme();
  for (const { selector, ratio } of await lowestContrast(achText)) assert.ok(ratio >= 4.5, `light ${selector} contrast ${ratio.toFixed(2)}`);
  await toastsGone();
  await shot('achievements-light.png');
  await darkTheme();
  await page.setViewportSize({ width: 320, height: 700 });
  assert.ok(await overflow() <= 0, 'achievements 320: no horizontal overflow');
  await page.setViewportSize({ width: 390, height: 844 });
  step('achievements: toggle, claimable first with 領取, old page hidden, 44px targets, readable, no overflow');

  // 50. 領取 runs the old claim once (a double tap claims once); the reward lands and the row leaves the claimable group.
  const craftReward = await page.evaluate(async () => (await (await fetch('/data/achievements.json')).json()).find((a) => a.id === 'ach_first_craft').reward.stardust);
  const stardustBefore = await wallet();
  await page.evaluate(() => {
    const button = document.querySelector('#lite-achievements [data-la-claim="ach_first_craft"]');
    button.click();
    button.click();
  });
  await page.waitForFunction(() => document.querySelector('#lite-achievements [data-la="live"]')?.textContent === '已領取：初次製作');
  await quiet();
  assert.equal(await wallet() - stardustBefore, craftReward, 'paid once');
  assert.equal(await craftClaim.count(), 0, 'no 領取 left on that row');
  const craftRow = liteAch.locator('.la-row', { has: page.locator('.la-name', { hasText: /^初次製作$/ }) });
  assert.equal(await craftRow.locator('.la-meta').textContent(), '已完成');
  assert.equal(await craftRow.evaluate((el) => el.classList.contains('is-claimable')), false, 'left the claimable group');
  await liteAch.locator('[data-la-filter="claimable"]').click();
  assert.equal(await liteAch.locator('[data-la-filter="claimable"]').getAttribute('aria-pressed'), 'true');
  assert.equal(await craftRow.count(), 0, '可領取 no longer lists it');
  await liteAch.locator('[data-la-filter="done"]').click();
  assert.equal(await craftRow.count(), 1, '已完成 lists it');
  assert.ok(await liteAch.locator('.la-meta').evaluateAll((els) => els.every((el) => el.textContent === '已完成')), '已完成 lists finished ones only');
  step('領取: the old claim runs once, the reward lands, the row moves to 已完成; the toggle is the old filter');

  // 51. The switch flips on the open achievements page; an old category filter gives way to 全部 when it comes back.
  await flipSwitch(false);
  await page.locator('#achievement-filters').waitFor({ state: 'visible' });
  assert.equal(await liteAch.isVisible(), false, 'off: the lite page is gone');
  assert.equal(await page.locator('#view-achievements .page-subtitle').isVisible(), true, 'off: the subtitle is back');
  await page.locator('#achievement-filters [data-ach-filter="task"]').click();
  await flipSwitch(true);
  await liteAch.waitFor({ state: 'visible' });
  assert.deepEqual(await visibleOld('achievements', 'lite-achievements'), []);
  assert.equal(await liteAch.locator('[data-la-filter="all"]').getAttribute('aria-pressed'), 'true', 'a category filter reads as 全部');
  await view('workshop');
  await liteWs.waitFor({ state: 'visible' });
  await flipSwitch(false);
  await page.locator('#workshop-tabs').waitFor({ state: 'visible' });
  assert.equal(await liteWs.isVisible(), false, 'off: the lite workshop is gone');
  assert.ok(await page.locator('#workshop-summary').isVisible(), 'off: the old summary is back');
  await flipSwitch(true);
  await liteWs.waitFor({ state: 'visible' });
  assert.deepEqual(await visibleOld('workshop', 'lite-workshop'), []);
  step('switch flips on the open workshop and achievements pages: both directions redraw');

  /* ---------- V3.25.0 lessons and old-page state (docs/lite-followup-spec.md A) ---------- */
  // A2: the old workshop tab and achievements filter come back when the lite pages are switched off.
  await flipSwitch(false);
  await view('workshop');
  await page.locator('#workshop-tabs [data-workshop-tab="materials"]').click();
  await flipSwitch(true);
  await liteWs.waitFor({ state: 'visible' });
  await liteWs.locator('[data-lw-tab="gift"]').click();
  await page.waitForFunction(() => document.querySelector('#lite-workshop [data-lw-tab="gift"]')?.getAttribute('aria-pressed') === 'true');
  await flipSwitch(false);
  await page.waitForFunction(() => document.querySelector('#workshop-tabs [data-workshop-tab="materials"]')?.classList.contains('active'));
  assert.equal(await page.locator('#workshop-tabs [data-workshop-tab="materials"]').getAttribute('aria-selected'), 'true', 'the old workshop is back on 材料');
  await flipSwitch(true);
  await view('achievements');
  await flipSwitch(false);
  await page.locator('#achievement-filters [data-ach-filter="task"]').click();
  await flipSwitch(true);
  await liteAch.waitFor({ state: 'visible' });
  assert.equal(await liteAch.locator('[data-la-filter="all"]').getAttribute('aria-pressed'), 'true');
  await view('tasks');
  await flipSwitch(false);
  await page.waitForFunction(() => document.querySelector('#achievement-filters [data-ach-filter="task"]')?.classList.contains('active'));
  assert.equal(await page.locator('#achievement-filters [data-ach-filter="all"]').evaluate((el) => el.classList.contains('active')), false, 'the old filter is back on 任務, even from another screen');
  await page.evaluate(async () => (await import('/src/ui/achievementsView.js')).setAchievementFilter('all'));
  await flipSwitch(true);
  step('A2: switching off restores the old workshop tab and achievements filter');

  // A1: every lesson step frames something visible and on the current screen while the lite pages are on.
  const lessons = await page.evaluate(async () => (await import('/src/onboardingLessons.js')).LESSONS.map((lesson) => ({ id: lesson.id, steps: lesson.steps.length })));
  for (const lesson of lessons) {
    await view('guide');
    await page.locator(`#guide-chapters [data-onboarding-action="lesson:${lesson.id}"]`).click();
    for (let index = 0; index < lesson.steps; index += 1) {
      await page.waitForFunction(() => document.querySelector('.onboarding-target'), null, { timeout: 5000 }).catch(() => {});
      await settle();
      const framed = await page.evaluate(() => {
        const el = document.querySelector('.onboarding-target');
        return { found: Boolean(el), rects: el?.getClientRects().length || 0, view: document.querySelector('.view.active')?.id, inside: Boolean(el?.closest('.view.active, dialog[open], .modal-overlay.open, #expedition-dispatch-modal')) };
      });
      assert.ok(framed.found && framed.rects > 0 && framed.inside, `${lesson.id} step ${index + 1} frames a visible element: ${JSON.stringify(framed)}`);
      const coach = await page.evaluate(() => {
        const next = document.querySelector('[data-onboarding-action="lesson-next"]');
        const chain = [];
        for (let el = next; el && el !== document.body; el = el.parentElement) chain.push(`${el.tagName.toLowerCase()}#${el.id}.${el.className}:${getComputedStyle(el).display}:${el.hidden}`);
        return { rects: next?.getClientRects().length || 0, chain };
      });
      assert.ok(coach.rects > 0, `${lesson.id} step ${index + 1} keeps the coach visible: ${JSON.stringify(coach)}`);
      await page.locator('[data-onboarding-action="lesson-next"]').click();
      await settle();
    }
    await page.locator('[data-onboarding-action="lesson-close"]').click().catch(() => {});
    // A lesson can leave the pet detail open; close it so the next lesson can be started.
    if (await page.locator('#modal-overlay.open').count()) await page.locator('#modal-close').click();
    await settle();
  }
  step('A1: every lesson step frames a visible element while the lite pages are on');

  /* ---------- V3.26.0 sub pages (docs/lite-followup-spec.md B) ---------- */
  // Every screen the lite pages leave in the old look, once dark and once light: sub-<name>-dark.png / -light.png.
  // Collected over every screen and asserted once at the end, so one run lists all of them.
  const subProblems = [];
  const subChecks = async (name, container) => {
    if ((await overflow()) > 0) subProblems.push(`${name}: horizontal overflow at 390`);
    const facts = await page.evaluate((selector) => {
      const root = document.querySelector(selector);
      if (!root) return { missing: true };
      const small = [...root.querySelectorAll('button, summary, select, textarea, input:not([type="checkbox"]), a.share-link')]
        .filter((el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden')
        .map((el) => ({ label: `${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]}`, height: el.getBoundingClientRect().height }))
        .filter((item) => item.height < 43.9);
      return { shadow: getComputedStyle(root).boxShadow, small };
    }, container);
    if (facts.missing) subProblems.push(`${name}: container ${container} not found`);
    else {
      if (facts.shadow !== 'none') subProblems.push(`${name}: box-shadow ${facts.shadow}`);
      for (const item of facts.small) subProblems.push(`${name}: ${item.label} is ${item.height.toFixed(1)}px high`);
    }
  };
  const subShots = async (name, container) => {
    await darkTheme();
    await toastsGone();
    await shot(`sub-${name}-dark.png`);
    await subChecks(name, container);
    if (container.startsWith('#view-')) {
      await page.setViewportSize({ width: 320, height: 700 });
      if ((await overflow()) > 0) subProblems.push(`${name}: horizontal overflow at 320`);
      await page.setViewportSize({ width: 390, height: 844 });
    }
    await lightTheme();
    await toastsGone();
    await shot(`sub-${name}-light.png`);
    await darkTheme();
  };
  await page.evaluate(async () => {
    if (!window.__questNoteOnboardingTest) throw Error('No database guard: refusing to seed');
    await (await import('/src/rewardService.js')).addAdventureEnergy(5);
  });
  await reloadLite();
  await openExpedition();
  await mist.click();
  await dispatch.waitFor({ state: 'visible' });
  await subShots('dispatch', '#expedition-dispatch-modal .expedition-dispatch-modal__content');
  await page.locator('#expedition-dispatch-modal [data-action="dispatch-select-pet"]:not([disabled])').first().click();
  await page.locator('#expedition-dispatch-modal [data-action="dispatch-confirm"]:not([disabled])').click();
  await dispatch.waitFor({ state: 'detached' });
  await page.evaluate(async () => (await import('/src/expeditionService.js')).forceCompleteActiveExpedition());
  await reloadLite();
  await openExpedition();
  await claimButton.waitFor({ state: 'visible' });
  await claimButton.click();
  await page.locator('#expedition-reward-close').waitFor({ state: 'visible' });
  await subShots('report', '#modal-overlay .modal');
  await page.locator('#expedition-reward-close').click();
  await page.waitForFunction(() => !document.querySelector('#modal-overlay.open'));
  for (const [name, target] of [['handbook', 'handbook'], ['weekly', 'weekly-review'], ['guide', 'guide'], ['feedback', 'feedback'], ['share', 'share'], ['habits', 'habits']]) {
    await view(target);
    await page.locator(`#view-${target}.active`).waitFor();
    await subShots(name, `#view-${target}`);
  }
  await view('more');
  await page.locator('#view-more [data-lite-row="mailbox"]').click();
  await page.locator('#global-mailbox-modal.open').waitFor();
  await subShots('mailbox', '.global-mailbox-modal__sheet');
  await page.evaluate(async () => (await import('/src/ui.js')).closeGlobalMailbox());
  await page.waitForFunction(() => !document.querySelector('#global-mailbox-modal.open'));
  await page.evaluate(async () => (await import('/src/ui/modalHost.js')).openConfirmModal('刪除這個習慣？', '刪除後不能復原。', () => {}, { danger: true, confirmLabel: '刪除' }));
  await page.locator('#modal-overlay.open #confirm-ok').waitFor();
  await subShots('confirm', '#modal-overlay .modal');
  await page.locator('#confirm-cancel').click();
  await page.waitForFunction(() => !document.querySelector('#modal-overlay.open'));
  assert.deepEqual(subProblems, [], 'sub pages: no overflow, 44px targets, no shadow');
  step('sub pages: dispatch, report, handbook, weekly, guide, feedback, share, habits, mailbox, confirm in dark and light');

  // 18. No errors.
  const errors = await page.evaluate(() => window.__questNoteOnboardingTest.errors);
  assert.deepEqual(errors, []);
  assert.deepEqual(pageErrors, []);
  await fs.writeFile(`${output}/browser.json`, JSON.stringify({ status: 'PASS', steps }, null, 2));
  console.log(`PASS lite home: ${steps.length} steps`);
  await context.close();
} finally { await browser.close(); server?.close(); }
