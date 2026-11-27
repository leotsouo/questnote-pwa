// Captures the "before" half of the UI-subtraction comparison: seeds the real app with demo-save.json in the
// throwaway test origin, takes phone screenshots of the current UI and measures a few numbers.
// Usage: node devtools/subtraction-concept/capture.mjs [--only before|after] [--out <dir>]
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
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

const settle = (page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

/** Runs in the page: visible, enabled interactive elements on home. */
function measureHome() {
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
  const firstCard = [...document.querySelectorAll('#task-view-content .task-card')].find((el) => el.checkVisibility({ checkVisibilityCSS: true }));
  const dots = [...document.querySelectorAll('#view-tasks [class*="badge"], #view-tasks [class*="dot"], .bottom-nav [class*="badge"], .bottom-nav [class*="dot"], #btn-global-mailbox [class*="badge"]')]
    .filter((el) => {
      if (!el.checkVisibility({ checkVisibilityCSS: true })) return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });
  return {
    scrollY: window.scrollY,
    firstTaskTopPx: firstCard ? Math.round(firstCard.getBoundingClientRect().top * 10) / 10 : null,
    homeInteractiveVisible: visible.length,
    homeInteractiveInViewport: inViewport.length,
    redDots: dots.length,
    redDotClasses: dots.map((el) => String(el.className)),
    navItems: [...document.querySelectorAll('.bottom-nav .nav-item')].filter((el) => el.checkVisibility({ checkVisibilityCSS: true })).length,
  };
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

async function captureBefore({ origin, outDir, demo }) {
  const shots = path.join(outDir, 'before');
  await fs.mkdir(shots, { recursive: true });
  const notes = [];
  const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--mute-audio'] });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    await context.route('**/*', (route) => (new URL(route.request().url()).origin === origin ? route.continue() : route.abort()));
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const shoot = async (name) => { await settle(page); await page.screenshot({ path: path.join(shots, name) }); };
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
    const home = await page.evaluate(measureHome);
    assert.equal(home.scrollY, 0);

    // 02 add-task wizard: every tap is counted by tap().
    let taps = 0;
    const tap = async (locator) => { taps += 1; await locator.click(); };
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
    await page.locator('#task-view-content .task-card', { hasText: '買牛奶' }).first().waitFor();
    await page.evaluate(() => scrollTo(0, 0));

    // 03 complete a task: poll every 100 ms inside the page while the real toasts show.
    const card = page.locator('#task-view-content .task-card', { hasText: '買牛奶和雞蛋' }).first();
    // Let the "任務已新增" toast from the add flow expire so it is not counted as a completion toast.
    await page.waitForFunction(() => !document.querySelector('.toast, .reward-toast, .bond-unlock-toast'), null, { timeout: 8000 });
    await card.scrollIntoViewIfNeeded();
    await page.evaluate(() => {
      window.__toastPoll = new Promise((resolve) => {
        let max = 0;
        const classes = new Set();
        const started = performance.now();
        const timer = setInterval(() => {
          const live = [...document.querySelectorAll('.toast, .reward-toast, .bond-unlock-toast')].filter((el) => {
            const rect = el.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0 && getComputedStyle(el).visibility !== 'hidden';
          });
          if (live.length > max) max = live.length;
          live.forEach((el) => classes.add(el.className));
          if (performance.now() - started > 3000) { clearInterval(timer); resolve({ max, classes: [...classes] }); }
        }, 100);
      });
    });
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
    notes.push('redDots counts visible elements whose class contains "badge" or "dot" inside #view-tasks, .bottom-nav and the mailbox button; classes are listed in redDotClasses. It measures presence, not colour.');
    notes.push('homeInteractive* is measured right after seeding and before the add-task and complete steps; hidden/closed dialogs are excluded via checkVisibility.');
    notes.push('toastsAfterComplete counts .toast, .reward-toast and .bond-unlock-toast elements with a non-zero box, polled every 100 ms for 3 s after the tap; elements fading in or out are counted.');
    notes.push('addTaskTaps counts every click from the home "+" to the save button (open, 繼續, 今天, priority, 繼續, 查看摘要, 儲存); typing the title is not a tap. Choosing a date, priority or category auto-advances the wizard.');
    if (errors.length) notes.push(`Page errors during capture: ${errors.join(' | ').slice(0, 300)}`);
    if (recentErrors.length) notes.push(`Settings "最近錯誤" was not empty: ${recentErrors.join(' | ').slice(0, 300)}`);
    await context.close();
    return {
      firstTaskTopPx: home.firstTaskTopPx,
      homeInteractiveVisible: home.homeInteractiveVisible,
      homeInteractiveInViewport: home.homeInteractiveInViewport,
      addTaskTaps: taps,
      addTaskSteps,
      toastsAfterComplete: toastPoll.max,
      toastClasses: toastPoll.classes,
      navDestinations: home.navItems + moreRows,
      navBottomItems: home.navItems,
      moreRows,
      redDots: home.redDots,
      redDotClasses: home.redDotClasses,
      notes,
    };
  } finally {
    await browser.close();
  }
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
    if (only !== 'after') {
      const before = await captureBefore({ origin: server.origin, outDir, demo });
      await fs.writeFile(metricsPath, `${JSON.stringify({ ...existing, before }, null, 2)}\n`);
    }
    if (only === 'after') console.log('after capture: not implemented yet');
    console.log(`Output directory: ${outDir}`);
  } finally {
    server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
