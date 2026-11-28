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
  // Entered from 更多, the same back button keeps going to 更多.
  await page.locator('#view-more [data-goto="workshop"]').click();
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

  // 18. No errors.
  const errors = await page.evaluate(() => window.__questNoteOnboardingTest.errors);
  assert.deepEqual(errors, []);
  assert.deepEqual(pageErrors, []);
  await fs.writeFile(`${output}/browser.json`, JSON.stringify({ status: 'PASS', steps }, null, 2));
  console.log(`PASS lite home: ${steps.length} steps`);
  await context.close();
} finally { await browser.close(); server?.close(); }
