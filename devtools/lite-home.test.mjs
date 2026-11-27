// Lite home foundation (spec: docs/lite-home-spec.md): switch, quick-add parser, today list, text helpers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LITE_HOME_KEY, isLiteHomeAvailable, readLiteHomeFlag, writeLiteHomeFlag, shouldUseLiteHome } from '../src/liteHome.js';
import {
  parseQuickAdd, buildLiteTodayList, splitContent, joinContent, completionStatusText, habitStatusText,
  formatLiteDate, formatShortDate, pickCompanionLine, CALM_LINE, UNDO_COMPLETE_TEXT, UNDO_HABIT_TEXT,
} from '../src/liteHomeCore.js';
import { APP_VERSION, CACHE_NAME } from '../src/version.js';

const TODAY = '2026-11-28';
const iso = (date, time = '10:00:00') => new Date(`${date}T${time}`).toISOString();
const task = (id, extra = {}) => ({ id, title: id, content: id, completed: false, completedAt: null,
  dueDate: null, startDate: null, plannedDate: null, plannedTime: null, createdAt: iso('2026-11-01'), ...extra });
const habit = (id, extra = {}) => ({ id, name: id, frequency: 'daily', isActive: true, logs: {}, ...extra });
const fakeStorage = () => {
  const map = new Map();
  return { map, getItem: (key) => map.get(key) ?? null, setItem: (key, value) => map.set(key, String(value)), removeItem: (key) => map.delete(key) };
};

test('availability: hidden on production and ios, otherwise on', () => {
  assert.equal(isLiteHomeAvailable('production'), false);
  assert.equal(isLiteHomeAvailable('ios'), false);
  assert.equal(isLiteHomeAvailable('preview'), true);
  assert.equal(isLiteHomeAvailable(undefined), true);
  assert.equal(isLiteHomeAvailable(), true, 'source checkout has a null release profile');
});

test('flag read/write uses "1", removes the key when off and survives a throwing storage', () => {
  const storage = fakeStorage();
  assert.equal(readLiteHomeFlag(storage), false);
  writeLiteHomeFlag(true, storage);
  assert.equal(storage.map.get(LITE_HOME_KEY), '1');
  assert.equal(readLiteHomeFlag(storage), true);
  writeLiteHomeFlag(false, storage);
  assert.equal(storage.map.has(LITE_HOME_KEY), false);
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() { throw new Error('denied'); } };
  assert.equal(readLiteHomeFlag(broken), false);
  assert.doesNotThrow(() => writeLiteHomeFlag(true, broken));
  assert.doesNotThrow(() => writeLiteHomeFlag(false, broken));
  assert.equal(readLiteHomeFlag(null), false);
});

test('shouldUseLiteHome truth table', () => {
  for (const available of [true, false]) for (const flag of [true, false]) {
    for (const senior of [true, false]) for (const guided of [true, false]) {
      assert.equal(shouldUseLiteHome({ available, flag, senior, guided }), available && flag && !senior && !guided);
    }
  }
});

test('quick add: blank, default today, prefixes and rollover', () => {
  assert.equal(parseQuickAdd('   ', TODAY), null);
  assert.equal(parseQuickAdd(undefined, TODAY), null);
  assert.deepEqual(parseQuickAdd('買牛奶', TODAY), { content: '買牛奶', date: TODAY, when: 'today', strippedPrefix: false, original: '買牛奶' });
  for (const text of ['明天 買牛奶', '明天，買牛奶', '明天, 買牛奶', '明天買牛奶']) {
    assert.deepEqual(parseQuickAdd(text, TODAY), { content: '買牛奶', date: '2026-11-29', when: 'tomorrow', strippedPrefix: true, original: text });
  }
  const todayPrefixed = parseQuickAdd('今天 倒垃圾', TODAY);
  assert.deepEqual([todayPrefixed.content, todayPrefixed.date, todayPrefixed.when, todayPrefixed.strippedPrefix], ['倒垃圾', TODAY, 'today', true]);
  for (const word of ['明天', '今天']) {
    assert.deepEqual(parseQuickAdd(word, TODAY), { content: word, date: TODAY, when: 'today', strippedPrefix: false, original: word });
  }
  assert.equal(parseQuickAdd('提醒我明天開會', TODAY).date, TODAY);
  assert.equal(parseQuickAdd('提醒我明天開會', TODAY).strippedPrefix, false);
  assert.equal(parseQuickAdd('明天 x', '2026-11-30').date, '2026-12-01');
  assert.equal(parseQuickAdd('明天 x', '2026-12-31').date, '2027-01-01');
});

test('today list: order, de-duplication, marks and done bucket', () => {
  const tasks = [
    task('due', { dueDate: TODAY }),
    task('plan', { plannedDate: TODAY, plannedTime: '09:30' }),
    task('late', { dueDate: '2026-11-20' }),
    task('start', { startDate: TODAY }),
    task('planDue', { plannedDate: TODAY, dueDate: TODAY }),
    task('planLate', { plannedDate: TODAY, dueDate: '2026-11-25', plannedTime: '08:00' }),
    task('future', { plannedDate: '2026-11-29' }),
    task('plannedDone', { plannedDate: TODAY, completed: true, completedAt: iso(TODAY) }),
    task('doneToday', { completed: true, completedAt: iso(TODAY) }),
    task('doneOld', { completed: true, completedAt: iso('2026-11-20') }),
  ];
  const habits = [habit('hDone', { logs: { [TODAY]: { completed: true } } }), habit('hOpen'), habit('weekly', { frequency: 'weekly' })];
  const before = structuredClone(tasks);
  const { pending, done } = buildLiteTodayList({ tasks, habits, today: TODAY });
  assert.deepEqual(tasks, before);
  const ids = pending.map((item) => item.id);
  assert.equal(ids[0], 'late', 'overdue first');
  assert.ok(ids.indexOf('plan') < ids.indexOf('due') && ids.indexOf('due') < ids.indexOf('start'));
  assert.equal(ids.at(-1), 'hOpen');
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(!ids.includes('future') && !ids.includes('weekly'));
  const by = (id) => pending.find((item) => item.id === id);
  assert.equal(by('late').mark, '逾期');
  assert.equal(by('late').overdue, true);
  assert.equal(by('planLate').mark, '逾期', 'overdue wins over planned time');
  assert.equal(by('plan').mark, '09:30');
  assert.equal(by('due').mark, '');
  assert.equal(by('hOpen').mark, '習慣');
  assert.deepEqual(done.map((item) => item.id).sort(), ['doneToday', 'hDone', 'plannedDone']);
  assert.ok(done.every((item) => item.done && !item.overdue));
  assert.equal(done.at(-1).id, 'hDone');
  assert.equal(by('due').source, tasks[0]);
});

test('item flags for tutorial, demon final and habit rows', () => {
  const tasks = [task('tut', { plannedDate: TODAY, isTutorial: true }), task('demon_final_x'), task('plain', { plannedDate: TODAY })];
  const { pending } = buildLiteTodayList({ tasks, habits: [habit('h')], today: TODAY });
  const by = (id) => pending.find((item) => item.id === id);
  assert.deepEqual([by('tut').canUndoComplete, by('tut').canDelete, by('tut').canEdit], [false, true, true]);
  assert.deepEqual([by('demon_final_x').canUndoComplete, by('demon_final_x').canDelete, by('demon_final_x').canEdit], [false, false, true]);
  assert.deepEqual([by('plain').canUndoComplete, by('plain').canDelete, by('plain').canEdit], [true, true, true]);
  assert.deepEqual([by('h').kind, by('h').canDelete, by('h').canEdit, by('h').canUndoComplete], ['habit', false, false, true]);
  assert.equal(by('plain').kind, 'task');
});

test('split / join round trip', () => {
  assert.deepEqual(splitContent('標題'), { title: '標題', note: '' });
  assert.deepEqual(splitContent('標題\n第一行\n第二行\n'), { title: '標題', note: '第一行\n第二行' });
  assert.equal(joinContent('標題', ''), '標題');
  assert.equal(joinContent('標題', '第一行\n第二行'), '標題\n第一行\n第二行');
  assert.equal(joinContent('兩\n行', '備註'), '兩 行\n備註');
  for (const content of ['標題', '標題\n備註', '標題\n多行\n備註']) {
    const { title, note } = splitContent(content);
    assert.equal(joinContent(title, note), content);
    assert.deepEqual(splitContent(joinContent(title, note)), { title, note });
  }
});

test('status texts use only real result fields', () => {
  assert.equal(completionStatusText({ reward: { amount: 20, energy: 1 } }), '完成了。+20 星塵、+1 能量');
  assert.equal(completionStatusText({ reward: { amount: 20, energy: 0 } }), '完成了。+20 星塵');
  assert.equal(completionStatusText({ reward: { amount: 20, energy: 1 } }, 2), '完成了。+20 星塵、+1 能量、+2 相遇碎片');
  assert.equal(completionStatusText({ reward: null }), '完成了。');
  assert.equal(completionStatusText({ reward: null }, 1), '完成了。+1 相遇碎片');
  assert.equal(completionStatusText(null), '完成了。');
  assert.equal(habitStatusText({ stardustGiven: 10, energyGiven: 0, bondGiven: 1, stardustCapped: false }), '習慣完成了。+10 星塵、+1 親密度');
  assert.equal(habitStatusText({ stardustGiven: 0, energyGiven: 3, bondGiven: 0 }, 1), '習慣完成了。+1 相遇碎片、+3 能量');
  assert.equal(habitStatusText({ stardustGiven: 0, bondGiven: 0, stardustCapped: true }), '習慣完成了。今天的習慣星塵已達上限。');
  assert.equal(habitStatusText({ stardustGiven: 0, bondGiven: 0 }), '習慣完成了。');
  assert.equal(UNDO_COMPLETE_TEXT, '已改回未完成，領到的星塵會留著。');
  assert.equal(UNDO_HABIT_TEXT, '已取消今天的完成，領到的獎勵會留著。');
});

test('companion line: idle first, then normal, else the calm line; stable per day', () => {
  const idle = ['a', 'b', 'c'];
  const pet = { dialogues: { idle, normal: ['n1', 'n2'], praise: ['p'] } };
  const line = pickCompanionLine(pet, TODAY);
  assert.ok(idle.includes(line));
  assert.equal(pickCompanionLine(pet, TODAY), line, 'same day, same line');
  const days = new Set(['2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01'].map((day) => pickCompanionLine(pet, day)));
  assert.ok(days.size > 1, 'varies across days');
  assert.ok(['n1', 'n2'].includes(pickCompanionLine({ dialogues: { idle: [], normal: ['n1', 'n2'] } }, TODAY)));
  assert.ok(['n1', 'n2'].includes(pickCompanionLine({ dialogues: { normal: ['n1', 'n2'] } }, TODAY)));
  for (const bad of [null, {}, { dialogues: {} }, { dialogues: { idle: ['  ', 5], normal: 'x' } }]) {
    assert.equal(pickCompanionLine(bad, TODAY), CALM_LINE);
  }
  assert.ok(!/祝福/.test(CALM_LINE));
});

test('date formatting is local', () => {
  assert.equal(formatLiteDate('2026-11-28'), '11月28日 週六');
  assert.equal(formatLiteDate('2026-11-29'), '11月29日 週日');
  assert.equal(formatShortDate('2026-12-03'), '12月3日');
});

test('source guard: no DOM at top level, no IndexedDB, core never imports views', () => {
  const read = (file) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
  for (const file of ['liteHome.js', 'liteHomeCore.js']) {
    const source = read(file);
    // Top level = a line with no indentation (functions are indented), ignoring comments.
    const topLevel = source.split('\n').filter((line) => /^\S/.test(line) && !/^(\/\*|\*|\/\/)/.test(line));
    assert.ok(!topLevel.some((line) => /\b(?:document|window)\b/.test(line)), `${file} touches document/window at top level`);
    assert.ok(!/\b(?:document|window)\./.test(source.replace(/\/\*[\s\S]*?\*\//g, '')), `${file} uses document./window.`);
    assert.ok(!/indexedDB/i.test(source), `${file} mentions indexedDB`);
  }
  const imports = [...read('liteHomeCore.js').matchAll(/from '([^']+)'/g)].map((match) => match[1]);
  assert.ok(imports.length > 0);
  assert.ok(imports.every((path) => !path.includes('/ui/') && !path.endsWith('/ui.js')), imports.join(', '));
});

/* ---------- Source guards for the view and its wiring ---------- */

const readRoot = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const view = readRoot('src/ui/liteHomeView.js');
const indexHtml = readRoot('index.html');

/** Whole function body: from its declaration to the first closing brace at column 0. */
function functionSource(source, name) {
  const start = source.search(new RegExp(`^(?:export )?(?:async )?function ${name}\\(`, 'm'));
  assert.notEqual(start, -1, `${name} is declared`);
  const end = source.indexOf('\n}', start);
  assert.notEqual(end, -1, `${name} has a closing brace`);
  return source.slice(start, end + 2);
}

/** Each needle occurs in the body, after the previous one. */
function assertInOrder(body, needles) {
  let from = 0;
  for (const needle of needles) {
    const at = body.indexOf(needle, from);
    assert.notEqual(at, -1, `${needle} occurs after the previous step`);
    from = at + needle.length;
  }
}

/** Every selector of every style rule, including rules nested in @media / @supports; @keyframes are skipped. */
function cssSelectors(css) {
  const selectors = [];
  const splitList = (prelude) => {
    const parts = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < prelude.length; i += 1) {
      if (prelude[i] === '(') depth += 1;
      else if (prelude[i] === ')') depth -= 1;
      else if (prelude[i] === ',' && depth === 0) {
        parts.push(prelude.slice(start, i));
        start = i + 1;
      }
    }
    parts.push(prelude.slice(start));
    return parts.map((part) => part.trim().replace(/\s+/g, ' '));
  };
  const walk = (text) => {
    let at = 0;
    for (;;) {
      const open = text.indexOf('{', at);
      if (open < 0) return;
      let depth = 1;
      let close = open + 1;
      for (; depth > 0; close += 1) {
        assert.ok(close < text.length, 'balanced braces');
        if (text[close] === '{') depth += 1;
        else if (text[close] === '}') depth -= 1;
      }
      const prelude = text.slice(at, open).trim();
      if (/^@(?:media|supports)\b/.test(prelude)) walk(text.slice(open + 1, close - 1));
      else if (!prelude.startsWith('@')) selectors.push(...splitList(prelude));
      at = close;
    }
  };
  walk(css.replace(/\/\*[\s\S]*?\*\//g, ''));
  return selectors;
}

function liteHomeMarkup() {
  const start = indexHtml.indexOf('<section id="lite-home"');
  assert.notEqual(start, -1, '#lite-home exists in index.html');
  return indexHtml.slice(start, indexHtml.indexOf('</section>', start) + '</section>'.length);
}

test('source guard: the view never imports ui.js', () => {
  const imports = [...view.matchAll(/from '([^']+)'/g)].map((match) => match[1]);
  assert.ok(imports.length > 0);
  assert.ok(!imports.some((path) => /(^|\/)ui\.js$/.test(path)), imports.join(', '));
});

test('source guard: delete undo restores the exact record with importTasks; createTask only adds', () => {
  const undo = functionSource(view, 'undoDelete');
  assert.match(undo, /importTasks\(\[snapshot\]\)/);
  assert.ok(!undo.includes('createTask('));
  const remove = functionSource(view, 'removeTask');
  assert.match(remove, /structuredClone\(task\)/);
  assert.ok(remove.indexOf('structuredClone(') < remove.indexOf('deleteTask('), 'snapshot is taken before deleting');
  assert.ok(!remove.includes('createTask('));
  const calls = view.match(/\bcreateTask\(/g) || [];
  assert.equal(calls.length, 1, 'createTask is called once');
  assert.ok(functionSource(view, 'addTask').includes('createTask('), 'and only in the quick add');
});

test('source guard: only the two shared data-action entries exist on the lite home', () => {
  const allowed = new Set(['companion-view-detail', 'empty-go-collection']);
  const values = (text) => [...text.matchAll(/data-action="([^"]*)"/g)].map((match) => match[1]);
  assert.deepEqual(values(liteHomeMarkup()), [], 'static #lite-home markup has no data-action');
  const used = values(view);
  assert.deepEqual([...new Set(used)].sort(), [...allowed].sort());
  assert.ok(!/dataset\.action\s*=/.test(view), 'the view never assigns data-action at runtime');
  assert.ok(!/setAttribute\(\s*'data-action'/.test(view));
});

test('source guard: #lite-home is the static, hidden first child of #view-tasks', () => {
  const opening = indexHtml.match(/<main id="view-tasks"[^>]*>\s*(<[^>]+>)/);
  assert.ok(opening, '#view-tasks found');
  assert.match(opening[1], /^<section id="lite-home"[^>]*\bhidden\b/);
});

test('source guard: the switch is localStorage only, never IndexedDB or the backup', () => {
  const switchSource = readFileSync(new URL('../src/liteHome.js', import.meta.url), 'utf8');
  for (const [file, source] of [['liteHome.js', switchSource], ['ui/liteHomeView.js', view]]) {
    assert.ok(!/\b(?:dbPut|dbMutateRecords|saveUserPreferences|setUserPreference|STORES\.)/.test(source), `${file} writes through the database`);
  }
  const viewCode = view.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!viewCode.includes(LITE_HOME_KEY) && !viewCode.includes('localStorage'), 'the view only goes through liteHome.js');
  assert.match(functionSource(view, 'renderLiteHomeSetting'), /writeLiteHomeFlag\(toggle\.checked\)/);
  for (const file of ['src/backupService.js', 'src/db.js', 'src/preferencesService.js']) {
    assert.ok(!readRoot(file).includes(LITE_HOME_KEY), `${file} mentions the lite home key`);
  }
});

test('source guard: task completion keeps the old home\'s side-effect order', () => {
  const body = functionSource(view, 'toggleTask');
  assertInOrder(body, ['toggleTaskComplete(id)', "trackQuest('complete_task')", 'await onRefresh()', 'liteStatus(completionStatusText(',
    'reactCompanion()', 'showBondLevelUpToast(', 'notifyBondUnlocks(', 'handleAchievementCheckAfterAction()', "recordOnboardingEvent('task-completed'"]);
  assert.match(body, /!taskBefore\.isTutorial\) await trackQuest/);
});

test('source guard: a tap marks the row busy before anything is awaited; delete refuses busy or settling rows', () => {
  const toggle = functionSource(view, 'toggleTask');
  const busyAt = toggle.indexOf('liteUi.busy.add(id)');
  assert.ok(busyAt !== -1 && busyAt < toggle.indexOf('await '), 'toggleTask sets busy before its first await');
  assert.ok(toggle.indexOf('liteUi.busy.has(id)') < busyAt, 'and refuses a row that is already busy');
  assert.ok(busyAt < toggle.indexOf('queueWrite('), 'and before the write is queued');
  assert.match(toggle, /catch \(error\) \{[\s\S]*clearSettle\(id\)[\s\S]*renderLiteHome\(\)[\s\S]*type: 'error'[\s\S]*finally \{ liteUi\.busy\.delete\(id\); \}/,
    'a failure anywhere clears the settle and busy state, redraws and says so');
  const remove = functionSource(view, 'removeTask');
  const guard = remove.indexOf('if (!id || liteUi.busy.has(id) || liteUi.settling.has(id)) return');
  assert.ok(guard !== -1 && guard < remove.indexOf('structuredClone('), 'removeTask checks busy and settling before the snapshot');
  assert.ok(guard < remove.indexOf('queueWrite('), 'at tap time, before queuing');
});

test('source guard: every write in the view goes through the one queue', () => {
  assert.match(functionSource(view, 'queueWrite'), /liteUi\.commit = liteUi\.commit\.then\(work\)\.catch\(/, 'a failed link never leaves the chain rejected');
  for (const name of ['commitDraft', 'saveSubtasks', 'toggleSubtask', 'setTaskDate', 'toggleTask', 'toggleHabit', 'removeTask', 'undoDelete', 'addTask']) {
    assert.ok(functionSource(view, name).includes('queueWrite('), `${name} is queued`);
  }
  for (const name of ['addSubtask', 'removeSubtask']) assert.ok(functionSource(view, name).includes('saveSubtasks('), `${name} goes through saveSubtasks`);
  assert.match(functionSource(view, 'saveSubtasks'), /const task = findTask\(id\);[\s\S]*change\(task\.subtasks/, 'subtasks are read when the link runs');
  assert.ok(!/await liteUi\.commit\b/.test(view), 'no link waits on the chain it is part of');
  assert.equal((functionSource(view, 'addTask').match(/queueWrite\(/g) || []).length, 2, 'the add and its 復原 are queued');
  assert.match(functionSource(view, 'collapse'), /onAction: \(\) => queueWrite\(/, 'the reschedule 復原 is queued');
  const draft = functionSource(view, 'saveDraft');
  assert.ok(draft.indexOf('liteUi.draft.title === saved.title && liteUi.draft.note === saved.note') < draft.indexOf('updateTask('),
    'an untouched draft is never written');
});

test('source guard: every lite-home.css selector is scoped to the switched-on body', () => {
  const css = readRoot('src/lite-home.css');
  const exceptions = new Set([
    'body:not([data-lite-home="on"]) #lite-home',
    '#lite-home-toggle:disabled + .settings-toggle__switch',
    '.settings-lite-home .settings-toggle:has(#lite-home-toggle:disabled)',
  ]);
  const selectors = cssSelectors(css);
  assert.ok(selectors.length > 80, `parsed ${selectors.length} selectors`);
  assert.ok(selectors.includes('body[data-lite-home="on"]:has(#view-tasks.active) .bottom-nav'), 'rules inside @supports are checked');
  assert.ok(selectors.includes('body[data-lite-home="on"] #lite-home *::after'), 'rules inside @media are checked, comma lists split');
  assert.ok(!selectors.some((selector) => /^\d+%$/.test(selector)), '@keyframes steps are not selectors');
  const loose = selectors.filter((selector) => !selector.startsWith('body[data-lite-home="on"]') && !exceptions.has(selector));
  assert.deepEqual(loose, []);
  for (const selector of exceptions) assert.ok(selectors.includes(selector), `exception still present: ${selector}`);
});

test('status line: a second live line exists inside #lite-home and toasts go to liteNotify', () => {
  const markup = liteHomeMarkup();
  assert.match(markup, /<p class="lh-status-extra" id="lite-status-extra"[^>]*role="status"/);
  assert.match(markup, /id="lite-status-text"[^>]*role="status"/);
  const notify = functionSource(view, 'liteNotify');
  assert.ok(notify.indexOf('if (liteUi.live)') < notify.indexOf('queueExtra(entry)'), 'a live 復原 is never replaced');
  assert.match(notify, /type === 'error' \? Math\.max\(duration \|\| 0, ERROR_MS\)/);
  assert.match(functionSource(view, 'liteStatus'), /showMain\(message, options\) && routed\) queueExtra\(routed\)/, 'a routed message moves instead of vanishing');
  assert.match(functionSource(view, 'queueExtra'), /extraQueue\.length > EXTRA_WAITING_MAX/);
  assert.match(view, /const EXTRA_WAITING_MAX = 2;/);
});

test('source guard: habits reuse the shared handleHabitCompletion instead of a copy', () => {
  assert.ok(functionSource(view, 'toggleHabit').includes('handleHabitCompletion('));
  assert.ok(!/\b(?:completeHabitToday|uncompleteHabitToday)\(/.test(view));
  const shared = functionSource(readRoot('src/ui/taskListView.js'), 'handleHabitCompletion');
  assert.match(shared, /notify = null/);
  assert.match(shared, /trackQuest\('complete_habit'\)/);
});

test('source guard: showToast routes to the status line only on the active lite home', () => {
  const body = functionSource(readRoot('src/ui.js'), 'showToast');
  assertInOrder(body, ['seniorFeedback(message, type);', 'if (isSeniorMode()) return;', 'isLiteHomeActive()', "getCurrentViewName() === 'tasks'",
    '!isModalOpen()', 'liteNotify(message, type, duration);', 'return;', "getElementById('toast-container')"]);
  assert.ok(!body.includes('liteStatus('), 'toasts never use the own-action status (it would wipe 復原)');
});

test('version, precache and stylesheet registration', () => {
  const worker = readRoot('service-worker.js');
  assert.match(APP_VERSION, /^\d+\.\d+\.\d+$/);
  assert.ok(CACHE_NAME.includes(`-v${APP_VERSION.replace(/\./g, '')}`), `${CACHE_NAME} carries ${APP_VERSION}`);
  assert.ok(worker.includes(`const CACHE_NAME = '${CACHE_NAME}';`));
  assert.ok(worker.includes(`V${APP_VERSION}`), 'service worker header names the version');
  for (const file of ['src/lite-home.css', 'src/liteHome.js', 'src/liteHomeCore.js', 'src/ui/liteHomeView.js']) {
    assert.ok(worker.includes(`'${file}',`), `${file} missing from PRECACHE_URLS`);
  }
  assert.match(indexHtml, /<link rel="stylesheet" href="src\/lite-home\.css">\s*<link rel="stylesheet" href="src\/seniorMode\.css">/);
});
