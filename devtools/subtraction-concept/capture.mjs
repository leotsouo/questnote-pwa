// Captures both halves of the UI-subtraction comparison in one browser: "before" seeds the real app with
// demo-save.json in the throwaway test origin; "after" drives the prototype (concept.html?demo=1) served by the
// same origin. Both take phone screenshots and measure the same numbers with the same helpers.
// Usage: node devtools/subtraction-concept/capture.mjs [--only before|after] [--out <dir>]
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startTestOrigin, skipGuidedTour, closeMigrationNotice } from '../browser-test-origin.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');

function argValue(name) {
  const index = process.argv.indexOf(name);
  return index === -1 ? null : process.argv[index + 1];
}

function localDate() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Every page or console error seen in any capture; a non-empty list fails the run. */
const allErrors = [];

/** Counts taps (clicks) and key actions (key presses) the same way for both sides; typing text is neither. */
function makeCounter() {
  const counts = { taps: 0, keyActions: 0 };
  return {
    counts,
    tap: async (locator) => { counts.taps += 1; await locator.click(); },
    key: async (locator, key) => { counts.keyActions += 1; await locator.press(key); },
  };
}

/** Commit and dirty flag stamped into each metrics half. */
function provenance() {
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  return { capturedAt: new Date().toISOString(), commit: git('rev-parse', '--short', 'HEAD'), dirty: git('status', '--porcelain') !== '' };
}

// Wait out view fades and modal slides (finite animations only, capped at 1.5 s) so a shot is never mid-transition.
const settle = (page) => page.evaluate(async () => {
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const finite = document.getAnimations().filter((animation) => Number.isFinite(animation.effect?.getComputedTiming().endTime));
  await Promise.race([Promise.allSettled(finite.map((animation) => animation.finished)), new Promise((resolve) => setTimeout(resolve, 1500))]);
});

/** Runs in the page: visible, enabled interactive elements on home. cfg = { cardSelector, dotSelector, navSelector }. */
function measureHome(cfg) {
  const selector = 'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], summary';
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const visible = [...document.querySelectorAll(selector)].filter((el) => {
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
    if (!el.checkVisibility({ checkVisibilityCSS: true })) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  });
  const inViewport = visible.filter((el) => {
    const rect = el.getBoundingClientRect();
    return rect.right > 0 && rect.bottom > 0 && rect.left < vw && rect.top < vh;
  });
  const firstCard = [...document.querySelectorAll(cfg.cardSelector)].find((el) => el.checkVisibility({ checkVisibilityCSS: true }));
  // A badge/dot-like indicator: visible, class contains "badge" or "dot", and not part of a task check circle (cfg.checkSelector).
  const dotsIn = (scopes) => [...new Set(scopes.flatMap((scope) => [...document.querySelectorAll(`${scope} [class*="badge"], ${scope} [class*="dot"]`)]))]
    .filter((el) => {
      if (el.closest(cfg.checkSelector)) return false;
      if (!el.checkVisibility({ checkVisibilityCSS: true })) return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });
  const chromeDots = dotsIn(cfg.chromeScopes);
  const homeDots = dotsIn(cfg.homeScopes);
  return {
    scrollY: window.scrollY,
    firstTaskTopPx: firstCard ? Math.round(firstCard.getBoundingClientRect().top * 10) / 10 : null,
    homeInteractiveVisible: visible.length,
    homeInteractiveInViewport: inViewport.length,
    redDotsChrome: chromeDots.length,
    redDotsHome: homeDots.length,
    redDotClasses: [...new Set(homeDots.map((el) => String(el.className)))],
    navItems: [...document.querySelectorAll(cfg.navSelector)].filter((el) => el.checkVisibility({ checkVisibilityCSS: true })).length,
  };
}

const BEFORE_CFG = {
  cardSelector: '#task-view-content .task-card',
  chromeScopes: ['#view-tasks .page-header--tasks', '.bottom-nav', '#btn-global-mailbox'],
  homeScopes: ['#view-tasks', '.bottom-nav'],
  checkSelector: '[data-action="toggle"]',
  navSelector: '.bottom-nav .nav-item',
  toastSelector: '.toast, .reward-toast, .bond-unlock-toast',
};
// The prototype's check circle is .check > .dot; checkSelector excludes it, like the app's toggle button.
const AFTER_CFG = {
  cardSelector: '.list-pending .row',
  chromeScopes: ['.today-head', '.nav'],
  homeScopes: ['#screen', '.nav'],
  checkSelector: '.check',
  navSelector: '.nav a',
  toastSelector: '.status-text',
};

/** Starts a 3 s in-page poll (every 100 ms) of visible message elements; read it later via window.__toastPoll. */
function startToastPoll(page, selector) {
  return page.evaluate((sel) => {
    window.__toastPoll = new Promise((resolve) => {
      let max = 0;
      const classes = new Set();
      const started = performance.now();
      const timer = setInterval(() => {
        const live = [...document.querySelectorAll(sel)].filter((el) => {
          const rect = el.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0 && getComputedStyle(el).visibility !== 'hidden';
        });
        if (live.length > max) max = live.length;
        live.forEach((el) => classes.add(el.className));
        if (performance.now() - started > 3000) { clearInterval(timer); resolve({ max, classes: [...classes] }); }
      }, 100);
    });
  }, selector);
}

/** New phone-sized page that can only reach the test origin. */
async function openPage(browser, origin, shots, extra = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', ...extra });
  await context.route('**/*', (route) => (new URL(route.request().url()).origin === origin ? route.continue() : route.abort()));
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(`console: ${message.text()}`); });
  const shoot = async (name) => { await settle(page); await page.screenshot({ path: path.join(shots, name) }); };
  return { context, page, errors, shoot };
}

async function seed(page, demo) {
  await page.evaluate(async ({ demo: save }) => {
    if (!window.__questNoteOnboardingTest) throw Error('No database guard: refusing to seed');
    const names = ['db', 'collectionService', 'taskService', 'habitService', 'rewardService'];
    const s = Object.fromEntries(await Promise.all(names.map(async (name) => [name, await import(`/src/${name}.js`)])));
    const dbName = (await s.db.openDB()).name;
    if (!/^QuestNoteTest-Onboarding-/.test(dbName)) throw Error(`Unexpected database ${dbName}`);
    const pad = (n) => String(n).padStart(2, '0');
    const dayOffset = (days) => {
      const d = new Date();
      d.setDate(d.getDate() + days);
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    };
    for (const t of save.tasks) {
      // The task model has no separate note field; the form's own convention is a line break after the title.
      const data = { content: t.note ? `${t.content}\n${t.note}` : t.content, priority: t.priority,
        subtasks: (t.subtasks || []).map((text) => ({ text })) };
      if (t.when === 'today') data.planToday = true;
      if (t.when === 'overdue') { data.startDate = dayOffset(-3); data.dueDate = dayOffset(-1); }
      if (t.when === 'tomorrow') data.plannedDate = dayOffset(1);
      const task = await s.taskService.createTask(data);
      if (t.done) await s.taskService.toggleTaskComplete(task.id);
    }
    for (const h of save.habits) {
      const { habit } = await s.habitService.createHabit({ name: h.name, frequency: h.frequency });
      if (h.doneToday) await s.habitService.completeHabitToday(habit.id);
    }
    for (const id of save.collection) await s.collectionService.addPetToCollection(id);
    await s.collectionService.setCompanion(save.companion);
    await s.db.dbPut('meta', s.rewardService.normalizeWallet(save.wallet));
  }, { demo });
}

async function captureBefore({ browser, origin, outDir, demo }) {
  const shots = path.join(outDir, 'before');
  await fs.mkdir(shots, { recursive: true });
  const notes = [];
  const { context, page, errors, shoot } = await openPage(browser, origin, shots);
  const nav = (view) => page.locator(`.bottom-nav .nav-item[data-view="${view}"]`);

  await page.goto(`${origin}/index.html`);
  await skipGuidedTour(page);
  await seed(page, demo);
  await page.reload();
  await page.locator('#app-loader').waitFor({ state: 'hidden' });
  await closeMigrationNotice(page);
  const hint = page.locator('[data-guided-hint-dismiss]');
  if (await hint.isVisible()) await hint.click();
  await page.locator('#task-view-content .task-card').first().waitFor();
  await page.evaluate(() => scrollTo(0, 0));

  // 01 home + home measurements
  await shoot('01-home.png');
  const home = await page.evaluate(measureHome, BEFORE_CFG);
  assert.equal(home.scrollY, 0);

  // 02 add-task wizard: every tap is counted by tap().
  const { counts, tap } = makeCounter();
  await tap(page.locator('#view-tasks .twilight-add-task'));
  await page.locator('#modal-overlay #task-form').waitFor();
  await page.locator('#task-content').fill('買牛奶');
  const stepShot = async (n) => { await shoot(`02-add-step${n}.png`); };
  const waitStep = (n) => page.locator(`.task-wizard__step[data-wizard-step="${n}"]`).waitFor({ state: 'visible' });
  await waitStep(0);
  const addTaskSteps = await page.locator('.task-wizard__step').count();
  await stepShot(1);
  await tap(page.locator('.task-wizard__next')); await waitStep(1); await stepShot(2);
  await tap(page.locator('[data-plan-date="today"]')); await waitStep(2); await stepShot(3);
  await tap(page.locator('#task-priority-group button').nth(1)); await waitStep(3); await stepShot(4);
  await tap(page.locator('.task-wizard__next')); await waitStep(4); await stepShot(5);
  await tap(page.locator('.task-wizard__next')); await waitStep(5); await stepShot(6);
  await tap(page.locator('#task-form [type="submit"]'));
  await page.locator('#modal-overlay #task-form').waitFor({ state: 'hidden' });
  await page.locator('#task-view-content .task-card', { has: page.locator('.task-card__title', { hasText: /^買牛奶$/ }) }).first().waitFor();
  await page.evaluate(() => scrollTo(0, 0));

  // 03 complete a task: poll every 100 ms inside the page while the real toasts show.
  const card = page.locator('#task-view-content .task-card', { hasText: '買牛奶和雞蛋' }).first();
  // Let the "任務已新增" toast from the add flow expire so it is not counted as a completion toast.
  await page.waitForFunction(() => !document.querySelector('.toast, .reward-toast, .bond-unlock-toast'), null, { timeout: 8000 });
  await card.scrollIntoViewIfNeeded();
  await startToastPoll(page, BEFORE_CFG.toastSelector);
  await card.locator('[data-action="toggle"]').click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(shots, '03-complete-toasts.png') });
  const toastPoll = await page.evaluate(() => window.__toastPoll);

  // 04-08 other screens
  await page.evaluate(() => scrollTo(0, 0));
  await nav('gacha').click();
  const debut = page.locator('.dream-debut-skip');
  if (await debut.waitFor({ timeout: 2000 }).then(() => true, () => false)) {
    await debut.click();
    await page.locator('.dream-debut-overlay').waitFor({ state: 'hidden' });
  }
  await page.locator('#view-gacha.active').waitFor();
  await shoot('04-summon.png');
  await nav('collection').click();
  await page.locator('#view-collection.active').waitFor();
  await shoot('05-collection.png');
  await nav('expedition').click();
  await page.locator('#view-expedition.active').waitFor();
  await shoot('06-expedition.png');
  await nav('more').click();
  await page.locator('#view-more.active').waitFor();
  await shoot('07-more.png');
  const moreRows = await page.evaluate(() => [...document.querySelectorAll('#view-more .more-menu-item')]
    .filter((el) => el.checkVisibility({ checkVisibilityCSS: true })).length);
  const moreRowsAll = await page.locator('#view-more .more-menu-item').count();
  await page.locator('.more-menu-item[data-goto="settings"]').click();
  await page.locator('#view-settings.active').waitFor();
  await shoot('08-settings.png');
  const recentErrors = await page.locator('[data-version-recent-errors]').allInnerTexts();

  notes.push('Seeded task "note" values are appended to the task content after a line break because the task model has no note field.');
  notes.push(`navDestinations = ${home.navItems} bottom-nav items + ${moreRows} visible rows on 更多 (collapsed 使用教學/回報/分享 group not counted; ${moreRowsAll} rows exist in the DOM).`);
  notes.push('redDotsChrome counts visible elements whose class contains "badge" or "dot" in the header (.page-header--tasks), .bottom-nav and the mailbox button; redDotsHome counts the same in the whole home view (#view-tasks incl. task cards, plus .bottom-nav). Both exclude anything inside a task check control ([data-action="toggle"]); matched classes are in redDotClasses. It measures presence, not colour.');
  notes.push('homeInteractive* is measured right after seeding and before the add-task and complete steps; hidden/closed dialogs are excluded via checkVisibility.');
  notes.push('toastsAfterComplete counts .toast, .reward-toast and .bond-unlock-toast elements with a non-zero box, polled every 100 ms for 3 s after the tap; elements fading in or out are counted.');
  notes.push('addTaskTaps counts every click from the home "+" to the save button (open, 繼續, 今天, priority, 繼續, 查看摘要, 儲存); typing the title is not a tap. Choosing a date, priority or category auto-advances the wizard.');
  if (errors.length) notes.push(`Page errors during capture: ${errors.join(' | ').slice(0, 300)}`);
  if (recentErrors.length) notes.push(`Settings "最近錯誤" was not empty: ${recentErrors.join(' | ').slice(0, 300)}`);
  await context.close();
  allErrors.push(...errors.map((message) => `before: ${message}`));
  return {
    ...provenance(),
    firstTaskTopPx: home.firstTaskTopPx,
    homeInteractiveVisible: home.homeInteractiveVisible,
    homeInteractiveInViewport: home.homeInteractiveInViewport,
    addTaskTaps: counts.taps,
    addTaskKeyActions: counts.keyActions,
    addTaskSteps,
    toastsAfterComplete: toastPoll.max,
    toastClasses: toastPoll.classes,
    navDestinations: home.navItems + moreRows,
    navBottomItems: home.navItems,
    moreRows,
    redDotsChrome: home.redDotsChrome,
    redDotsHome: home.redDotsHome,
    redDotClasses: home.redDotClasses,
    notes,
  };
}

async function captureAfter({ browser, origin, outDir }) {
  const shots = path.join(outDir, 'after');
  await fs.mkdir(shots, { recursive: true });
  const notes = [];
  const { context, page, errors, shoot } = await openPage(browser, origin, shots, { colorScheme: 'dark' });
  await page.goto(`${origin}/devtools/subtraction-concept/concept.html?demo=1`);
  await page.locator('.list-pending .row').first().waitFor();
  await page.evaluate(() => scrollTo(0, 0));

  // 01 home + home measurements
  await shoot('01-home.png');
  const home = await page.evaluate(measureHome, AFTER_CFG);
  assert.equal(home.scrollY, 0);

  // 02 add a task: type, then one Enter (a key action, not a tap).
  const input = page.locator('#quick-add');
  const { counts, key } = makeCounter();
  // A "step" is a distinct surface the user passes through: the route plus any open dialog.
  const surfaces = new Set();
  const surface = async () => surfaces.add(await page.evaluate(() => `${location.hash}|${document.querySelectorAll('[role="dialog"], dialog[open], [aria-modal="true"]').length}`));
  await surface();
  await input.fill('買牛奶');
  await surface();
  await shoot('02-add-typed.png');
  await key(input, 'Enter');
  await page.locator('.list-pending .row', { has: page.locator('.title', { hasText: /^買牛奶$/ }) }).first().waitFor();
  await surface();
  await shoot('02-add-done.png');
  assert.equal(surfaces.size, 1, `adding should stay on one surface, saw ${[...surfaces].join(' -> ')}`);

  // 03 complete a task: same 3 s poll, here over the one status line.
  await page.waitForFunction(() => !document.getElementById('status-text').textContent, null, { timeout: 8000 });
  const row = page.locator('.list-pending .row', { hasText: '買牛奶和雞蛋' }).first();
  await startToastPoll(page, AFTER_CFG.toastSelector);
  await row.locator('[data-act="toggle"]').click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(shots, '03-complete.png') });
  assert.ok(await page.locator('#status-action').isVisible(), '復原 should be visible');
  const toastPoll = await page.evaluate(() => window.__toastPoll);

  // 04-08 other screens, reached by clicking real links.
  const open = async (href, name, ready) => {
    await page.locator(`a[href="${href}"]`).first().click();
    await page.locator(ready).first().waitFor();
    await page.waitForFunction(() => !document.querySelector('.skeleton')
      && [...document.querySelectorAll('img')].every((img) => img.complete || img.getBoundingClientRect().top > innerHeight));
    await shoot(name);
  };
  // Let the completion message expire so it does not sit over the other screens.
  await page.waitForFunction(() => !document.getElementById('status-text').textContent, null, { timeout: 8000 });
  await open('#/companion', '07-companion.png', '.link-list');
  const companionRows = await page.locator('.link-list .link-row, .quiet-link')
    .evaluateAll((els) => els.filter((el) => el.checkVisibility({ checkVisibilityCSS: true })).length);
  await open('#/companion/summon', '04-summon.png', '.feature');
  await page.locator('.back-link').click();
  await open('#/companion/collection', '05-collection.png', '.grid');
  await page.locator('.back-link').click();
  await open('#/companion/expedition', '06-expedition.png', '.areas');
  await page.locator('.back-link').click();
  await page.locator('.quiet-link').click();
  await page.locator('#g-size').waitFor();
  await shoot('08-settings.png');

  notes.push('The prototype is served by the same loopback test origin (it serves devtools/); ?demo=1 uses demo-save.json held in page memory, nothing is written.');
  notes.push(`navDestinations = ${home.navItems} bottom-nav items + ${companionRows} rows on 夥伴 (5 sub-screens + the 設定 link).`);
  notes.push('homeInteractive* uses the same selector, visibility rules and viewport test as before, measured right after load and before the add and complete steps; the bottom input and the nav are included.');
  notes.push('redDotsChrome counts visible "badge"/"dot" class elements in .today-head and .nav; redDotsHome counts the same in the whole home (#screen, which holds the list rows, plus .nav). Both exclude anything inside a task check (.check, the prototype check circle .check > .dot), mirroring the app exclusion of [data-action="toggle"]. The prototype has no badges; its overdue marker uses another class, so this is presence only, not colour.');
  notes.push('toastsAfterComplete counts visible .status-text elements (the single status line, which carries the 復原 button) with the same 100 ms poll for 3 s after the tap; the 復原 button is part of that one message.');
  notes.push('addTaskTaps and addTaskKeyActions come from the same counter helper as before (clicks are taps, key presses are key actions; typing is neither); addTaskSteps is the number of distinct surfaces (route plus open dialogs) passed through, asserted to be 1. On a phone the input must also be tapped once to focus it (not counted, as typing the title was not counted before); the before count does include its home "+" tap.');
  if (errors.length) notes.push(`Page errors during capture: ${errors.join(' | ').slice(0, 300)}`);
  await context.close();
  allErrors.push(...errors.map((message) => `after: ${message}`));
  return {
    ...provenance(),
    firstTaskTopPx: home.firstTaskTopPx,
    homeInteractiveVisible: home.homeInteractiveVisible,
    homeInteractiveInViewport: home.homeInteractiveInViewport,
    addTaskTaps: counts.taps,
    addTaskKeyActions: counts.keyActions,
    addTaskSteps: surfaces.size,
    toastsAfterComplete: toastPoll.max,
    toastClasses: toastPoll.classes,
    navDestinations: home.navItems + companionRows,
    navBottomItems: home.navItems,
    companionRows,
    redDotsChrome: home.redDotsChrome,
    redDotsHome: home.redDotsHome,
    redDotClasses: home.redDotClasses,
    notes,
  };
}

async function main() {
  const only = argValue('--only');
  assert.ok([null, 'before', 'after'].includes(only), '--only must be before or after');
  const outDir = path.resolve(argValue('--out') || path.join(root, '.dev-backups', 'evidence', localDate(), 'subtraction'));
  await fs.mkdir(outDir, { recursive: true });
  const demo = JSON.parse(await fs.readFile(path.join(here, 'demo-save.json'), 'utf8'));
  const server = await startTestOrigin();
  try {
    const metricsPath = path.join(outDir, 'metrics.json');
    const existing = await fs.readFile(metricsPath, 'utf8').then(JSON.parse, () => ({}));
    const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--mute-audio'] });
    try {
      const result = { ...existing };
      if (only !== 'after') result.before = await captureBefore({ browser, origin: server.origin, outDir, demo });
      if (only !== 'before') result.after = await captureAfter({ browser, origin: server.origin, outDir });
      await fs.writeFile(metricsPath, `${JSON.stringify(result, null, 2)}\n`);
    } finally {
      await browser.close();
    }
    console.log(`Output directory: ${outDir}`);
  } finally {
    server.close();
  }
  if (allErrors.length) {
    console.error(`Page or console errors during capture:\n${allErrors.join('\n')}`);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
