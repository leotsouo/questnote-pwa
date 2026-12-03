// Lite home foundation (spec: docs/lite-home-spec.md): switch, quick-add parser, today list, text helpers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LITE_HOME_KEY, isLiteHomeAvailable, readLiteHomeFlag, writeLiteHomeFlag, shouldUseLiteHome } from '../src/liteHome.js';
import {
  parseQuickAdd, buildLiteTodayList, splitContent, joinContent, completionStatusText, habitStatusText,
  formatLiteDate, formatShortDate, pickCompanionLine, CALM_LINE, UNDO_COMPLETE_TEXT, UNDO_HABIT_TEXT,
  expeditionPhase, liteNavTarget, partnerNotice, partnerRowWords,
  matchesCollectionQuery, groupCollection, collectionMilestoneLine, petSeriesKey,
  summonPityLine, summonButtons, summonPoolRows,
  expeditionRemainingText, expeditionTeamLine, expeditionAreaWord,
  LITE_ACHIEVEMENT_FILTERS, achievementRows, workshopCraftRows, workshopMaterialsText, liteTargetSelectors,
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
    'body:not([data-lite-home="on"]) .lite-only',
    'body:not([data-lite-home="on"]) #lite-collection',
    'body:not([data-lite-home="on"]) #lite-gacha',
    'body:not([data-lite-home="on"]) #lite-expedition',
    'body:not([data-lite-home="on"]) #lite-workshop',
    'body:not([data-lite-home="on"]) #lite-achievements',
  ]);
  const selectors = cssSelectors(css);
  assert.ok(selectors.length > 80, `parsed ${selectors.length} selectors`);
  // The nav rules no longer need @supports (V3.19.0 applies them on every view); the walker still enters it.
  assert.deepEqual(cssSelectors('@supports selector(:has(*)) { a:has(b) { x: 1 } } @media (min-width: 1px) { c, d { x: 1 } }'), ['a:has(b)', 'c', 'd'],
    'rules inside @supports and @media are checked');
  assert.ok(selectors.includes('body[data-lite-home="on"] .bottom-nav'), 'the two-entry nav look is scoped to the switched-on body');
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
  for (const file of ['src/lite-home.css', 'src/liteHome.js', 'src/liteHomeCore.js', 'src/ui/liteHomeView.js', 'src/ui/litePartnerView.js']) {
    assert.ok(worker.includes(`'${file}',`), `${file} missing from PRECACHE_URLS`);
  }
  assert.match(indexHtml, /<link rel="stylesheet" href="src\/lite-home\.css">\s*<link rel="stylesheet" href="src\/lite-subpages\.css">\s*<link rel="stylesheet" href="src\/seniorMode\.css">/);
});

test('source guard: lite-subpages.css is scoped to the switched-on body and brings no color codes of its own', () => {
  const css = readRoot('src/lite-subpages.css');
  const selectors = cssSelectors(css);
  assert.ok(selectors.length > 40, `parsed ${selectors.length} selectors`);
  assert.deepEqual(selectors.filter((selector) => !selector.startsWith('body[data-lite-home="on"]')), []);
  const code = css.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.deepEqual(code.match(/#[0-9a-fA-F]{3,8}\b(?![\w-])|\brgba?\(|\bhsla?\(/g) || [], [], 'only the --lh-* variables give color');
  assert.ok(!/box-shadow:\s*(?!none)\S/.test(code), 'no shadows');
  assert.ok(!/(?:linear|radial|conic)-gradient/.test(code), 'no gradients');
  const worker = readRoot('service-worker.js');
  assert.ok(worker.includes("'src/lite-subpages.css',"), 'precached');
  assert.match(indexHtml, /<link rel="stylesheet" href="src\/lite-home\.css">\s*<link rel="stylesheet" href="src\/lite-subpages\.css">\s*<link rel="stylesheet" href="src\/seniorMode\.css">/);
});

/* ---------- V3.19.0 partner page and two entries (spec: docs/lite-partner-spec.md) ---------- */

const partnerView = readRoot('src/ui/litePartnerView.js');
const uiSource = readRoot('src/ui.js');
const NOW = new Date('2026-11-28T12:00:00+08:00').getTime();
const away = { endsAt: new Date(NOW + 60000).toISOString(), claimed: false };
const back = { endsAt: new Date(NOW - 60000).toISOString(), claimed: false };

test('partner row words: real facts, each one empty when it cannot be read', () => {
  const full = partnerRowWords({ gacha: { stardust: 100, singleCost: 100 }, collection: { owned: 3, total: 40 },
    expedition: null, workshop: { canCraft: true }, achievements: { claimable: 2 }, now: NOW });
  assert.deepEqual(full, { gacha: '可以召喚', collection: '3 / 40', expedition: '隊伍待命', workshop: '可以製作', achievements: '有可以領取的' });
  const short = partnerRowWords({ gacha: { stardust: 99, singleCost: 100 }, collection: { owned: 0, total: 40 },
    expedition: away, workshop: { canCraft: false }, achievements: { claimable: 0 }, now: NOW });
  assert.deepEqual(short, { gacha: '星塵還不夠', collection: '0 / 40', expedition: '探險中', workshop: '材料還不夠', achievements: '慢慢來' });
  assert.equal(partnerRowWords({ expedition: back, now: NOW }).expedition, '有人回來了');
  assert.equal(partnerRowWords({ expedition: { ...back, claimed: true }, now: NOW }).expedition, '隊伍待命');
  const empty = { gacha: '', collection: '', expedition: '', workshop: '', achievements: '' };
  assert.deepEqual(partnerRowWords(), empty, 'nothing known: every word empty, no throw');
  assert.deepEqual(partnerRowWords({ gacha: { stardust: 5 }, collection: { owned: 1, total: 0 }, expedition: { endsAt: 'bad' },
    workshop: { canCraft: 'yes' }, achievements: { claimable: NaN } }), empty, 'malformed facts stay empty');
  assert.equal(partnerRowWords({ gacha: { stardust: 500, singleCost: 0 } }).gacha, '', 'a zero price is not a real price');
});

test('partner notice: only a returned expedition, and it only navigates', () => {
  assert.deepEqual(partnerNotice({ expedition: back, now: NOW }), { text: '探險隊回來了', action: '去看看', goto: 'expedition' });
  for (const expedition of [null, undefined, away, { ...back, claimed: true }]) {
    assert.equal(partnerNotice({ expedition, now: NOW }), null);
  }
  assert.equal(partnerNotice(), null);
  assert.deepEqual([expeditionPhase(undefined), expeditionPhase(null), expeditionPhase(away, NOW), expeditionPhase(back, NOW)],
    ['', 'idle', 'away', 'returned']);
});

test('nav selection: 今天 only on the lite home itself, 夥伴 everywhere else', () => {
  assert.equal(liteNavTarget('tasks'), 'tasks');
  assert.equal(liteNavTarget('tasks', true), 'partner', 'the 「每日」 screen belongs to 夥伴');
  for (const name of ['partner', 'gacha', 'collection', 'expedition', 'workshop', 'achievements', 'more', 'settings', 'habits', 'guide', 'share']) {
    assert.equal(liteNavTarget(name), 'partner', name);
  }
});

test('source guard: the partner view never imports ui.js and never writes', () => {
  const imports = [...partnerView.matchAll(/from '([^']+)'/g)].map((match) => match[1]);
  assert.ok(imports.length > 0);
  assert.ok(!imports.some((path) => /(^|\/)ui\.js$/.test(path)), imports.join(', '));
  assert.ok(!imports.some((path) => /(taskService|rewardService|collectionService|expeditionService|achievementService|db)\.js$/.test(path)), imports.join(', '));
  const code = partnerView.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!/\b(?:dbPut|dbMutateRecords|claim\w*\(|craftItem\(|localStorage|indexedDB)/i.test(code), 'no writes or claims');
  const actions = [...new Set([...partnerView.matchAll(/data-action="([^"]*)"/g)].map((match) => match[1]))].sort();
  assert.deepEqual(actions, ['companion-view-detail', 'empty-go-collection']);
  assert.match(functionSource(partnerView, 'readFacts'), /catch \{ return undefined; \}/, 'each fact is read on its own');
});

test('source guard: lite-only markup is hidden unless the lite home is on (production and ios never set it)', () => {
  assert.equal(isLiteHomeAvailable('production'), false);
  assert.equal(isLiteHomeAvailable('ios'), false);
  assert.match(readRoot('src/lite-home.css'), /body:not\(\[data-lite-home="on"\]\) \.lite-only \{ display: none !important; \}/);
  const tag = (pattern) => {
    const match = indexHtml.match(pattern);
    assert.ok(match, `${pattern} exists`);
    return match[0];
  };
  assert.match(tag(/<button class="nav-item[^"]*" data-view="partner"[^>]*>/), /\blite-only\b/);
  assert.match(tag(/<button class="more-menu-item[^"]*" data-action="open-mailbox"[^>]*>/), /\blite-only\b/);
  assert.match(tag(/<button class="more-menu-item[^"]*" data-action="daily-open-race"[^>]*>/), /\blite-only\b/);
  assert.match(tag(/<button[^>]*data-goto="partner"[^>]*>/), /\blite-only\b/);
  assert.match(tag(/<nav id="lite-peek-bar"[^>]*>/), /\bhidden\b/);
  assert.match(indexHtml, /<main id="view-partner" class="view lp"/);
  for (const row of ['gacha', 'collection', 'expedition', 'workshop', 'achievements', 'more']) assert.ok(indexHtml.includes(`data-lh-go="${row}"`), row);
  const start = indexHtml.indexOf('<main id="view-tasks"');
  assert.ok(indexHtml.slice(start, indexHtml.indexOf('</main>', start)).includes('id="lite-peek-bar"'), 'the 「每日」 back bar lives in the tasks view');
});

test('source guard: switchView keeps every view reachable and wires the lite navigation', () => {
  const body = functionSource(uiSource, 'switchView');
  assertInOrder(body, ["if (viewName === 'partner' && !isLiteHomeActive()) viewName = 'tasks';", 'clearDailyPeek();',
    'syncPartnerBack(getCurrentViewName(), viewName);', "classList.add('active')", 'markNavFor(viewName);', "if (viewName === 'partner')", 'renderLitePartner();']);
  assert.ok(!/isLiteHomeActive\(\)\)\s*return/.test(body), 'no view is refused because of the lite home');
  assert.match(functionSource(uiSource, 'markNavFor'), /liteNavItem\(viewName\) \|\|/);
  assert.match(functionSource(uiSource, 'renderView'), /case 'partner':\s*renderLitePartner\(\);/);
  assert.equal((uiSource.match(/openDailyRace\(/g) || []).length, 1, 'the casino opener is shared, not copied');
  assert.ok(uiSource.includes('trackUpdateActivity(openStarCasino)'), '更多 reuses the casino opener');
  assert.ok(uiSource.includes('trackUpdateActivity(openGlobalMailbox)'), '更多 reuses the mailbox opener');
  assert.match(functionSource(partnerView, 'syncPartnerBack'), /fromView === 'partner' && isLiteHomeActive\(\) \? 'partner' : 'more'/);
  assert.match(functionSource(partnerView, 'openDailyPeek'), /switchView\('tasks'\);[\s\S]*litePeek = 'daily'[\s\S]*openDailyBlessingHub\(\)/);
  assert.match(functionSource(uiSource, 'showToast'), /!isDailyPeekOpen\(\)/, 'the hidden lite status line never swallows toasts on the 「每日」 screen');
});

/* ---------- V3.20.0 collection page (spec: docs/lite-collection-spec.md) ---------- */

const collectionView = readRoot('src/ui/liteCollectionView.js');
const pets = [
  { id: 'a', name: '灰影幼狼', displayName: '灰影幼狼', rarity: 'N', owned: true, seriesId: 'wild' },
  { id: 'b', name: '月光狐', displayName: '小月', nickname: '小月', rarity: 'SSR', owned: true, seriesId: 'moon' },
  { id: 'c', name: '雲中鯨', displayName: '雲中鯨', rarity: 'SR', owned: false, seriesId: 'moon' },
  { id: 'd', name: '石像', rarity: 'UR', owned: false },
];
const seriesNames = { wild: '荒野', moon: '月之庭' };
const ids = (list) => list.map((pet) => pet.id);

test('collection search: empty, rarity (whole string, any case), name and series; unmet names stay hidden', () => {
  const find = (query) => ids(pets.filter((pet) => matchesCollectionQuery(pet, query, seriesNames[petSeriesKey(pet)] || '')));
  assert.equal(find('').length, 4);
  assert.equal(find('   ').length, 4);
  assert.deepEqual(find('ssr'), ['b']);
  assert.deepEqual(find('R'), [], 'R is a rarity, not a substring of SR or SSR');
  assert.deepEqual(find('sR'), ['c']);
  assert.deepEqual(find('灰影'), ['a']);
  assert.deepEqual(find('月光'), ['b'], 'the original name matches');
  assert.deepEqual(find('小月'), ['b'], 'the nickname matches');
  assert.deepEqual(find('月之庭'), ['b', 'c'], 'series name matches met and unmet');
  assert.deepEqual(find('雲中'), [], 'an unmet pet is not found by its name');
  assert.deepEqual(find('不存在'), []);
  assert.equal(petSeriesKey({}), 'legacy');
  assert.equal(petSeriesKey({ seriesId: ' x ' }), 'x');
});

test('collection groups: met and unmet keep order; the unmet count ignores the query', () => {
  const all = groupCollection(pets, '', seriesNames);
  assert.deepEqual([ids(all.met), ids(all.unmet), all.metTotal, all.unmetTotal, all.total], [['a', 'b'], ['c', 'd'], 2, 2, 4]);
  const some = groupCollection(pets, 'UR', seriesNames);
  assert.deepEqual([ids(some.met), ids(some.unmet), some.unmetTotal], [[], ['d'], 2]);
  assert.deepEqual(groupCollection(undefined), { met: [], unmet: [], metTotal: 0, unmetTotal: 0, total: 0 });
});

test('collection milestone line: none without data, quiet without claimable, a word with it', () => {
  for (const bad of [undefined, null, {}, { total: 0, metCount: 0 }, { total: 18 }, { total: 18, metCount: 'x' }]) assert.equal(collectionMilestoneLine(bad), null);
  assert.deepEqual(collectionMilestoneLine({ total: 18, metCount: 1, claimableCount: 0 }), { text: '里程碑 1 / 18', word: '', claimable: false });
  assert.deepEqual(collectionMilestoneLine({ total: 18, metCount: 1 }), { text: '里程碑 1 / 18', word: '', claimable: false });
  assert.deepEqual(collectionMilestoneLine({ total: 18, metCount: 3, claimableCount: 2 }), { text: '里程碑 3 / 18', word: '有可以領取的', claimable: true });
});

test('source guard: the collection view never imports ui.js, never writes, never stores', () => {
  const imports = [...collectionView.matchAll(/from '([^']+)'/g)].map((match) => match[1]);
  assert.ok(imports.length > 0);
  assert.ok(!imports.some((path) => /(^|\/)ui\.js$/.test(path)), imports.join(', '));
  assert.ok(!imports.some((path) => /(taskService|rewardService|collectionService|collectionMilestoneService|db|preferencesService)\.js$/.test(path)), imports.join(', '));
  const code = collectionView.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!/\b(?:dbPut|dbMutateRecords|claim\w*\(|setCompanion|localStorage|sessionStorage|indexedDB|STORES\.)/i.test(code), 'no writes, claims or storage');
  assert.deepEqual([...new Set([...collectionView.matchAll(/data-action="([^"]*)"/g)].map((match) => match[1]))], ['empty-go-gacha'], 'only the existing 去召喚 entry');
  // Every dynamic value that lands in markup goes through escapeHtml.
  assert.match(functionSource(collectionView, 'cellHtml'), /data-lc-pet="\$\{escapeHtml\(pet\.id\)\}" data-lc-focus="pet-\$\{escapeHtml\(pet\.id\)\}" aria-label="\$\{escapeHtml\(label\)\}"/);
  assert.match(functionSource(collectionView, 'cellHtml'), /<span class="lc-name-text">\$\{escapeHtml\(name\)\}<\/span>/);
  assert.match(functionSource(collectionView, 'headHtml'), /\$\{escapeHtml\(line\.text\)\}/);
});

test('source guard: the collection container is static and hidden; old children are only hidden by CSS', () => {
  const start = indexHtml.indexOf('<main id="view-collection"');
  const main = indexHtml.slice(start, indexHtml.indexOf('</main>', start));
  assert.match(main, /<main id="view-collection" class="view">\s*<section id="lite-collection"[^>]*\bhidden\b/, 'first child, hidden');
  for (const id of ['collection-progress-summary', 'collection-milestones-panel', 'collection-companion', 'collection-series-filters', 'collection-filters', 'collection-grid']) {
    assert.ok(main.includes(`id="${id}"`), `${id} is still in the page`);
  }
  assert.match(main, /<input id="lite-collection-search"/, 'the search box is static, so typing never replaces it');
  assert.ok(!/data-action=/.test(main.slice(0, main.indexOf('</section>'))), 'no data-action in the static container');
  const css = readRoot('src/lite-home.css');
  assert.ok(css.includes('body[data-lite-home="on"] #view-collection > :not(#lite-collection):not(#collection-milestones-panel) { display: none !important; }'));
  assert.ok(css.includes('body:not([data-lite-home="on"]) #lite-collection { display: none !important; }'));
  assert.match(functionSource(readRoot('src/ui/collectionView.js'), 'renderCollectionView'), /renderLiteCollection\?\.\(\);\s*collectionRenderGate\.clear\(\);\s*\}$/, 'called last, before the gate clears');
  assert.match(functionSource(uiSource, 'switchView'), /liteCollectionModeChanged\(\);\s*if \(!collectionRenderGate\.flush\(renderCollectionView\) && liteChanged\) renderCollectionView\(\);/);
  const renderBody = functionSource(readRoot('src/ui/collectionView.js'), 'renderCollectionView');
  assert.match(renderBody, /!liteOn && renderLocalIdentityView\(/, 'the lite page replaces the encounter surface, only while it is on');
  assert.match(renderBody, /!liteOn && renderEncounterView\(/);
});

test('collection view tolerates the lite hooks not being injected', () => {
  const source = readRoot('src/ui/collectionView.js');
  assert.ok(source.includes("typeof isLiteHomeActive === 'function' && isLiteHomeActive()"));
  assert.ok(functionSource(source, 'renderCollectionView').includes('renderLiteCollection?.()'));
  assert.match(functionSource(source, 'renderCollectionMilestones'), /!liteHomeOn\(\)/);
  assert.match(functionSource(source, 'renderCollectionView'), /const liteOn = liteHomeOn\(\)/);
  assert.ok(!/[^.]\bisLiteHomeActive\(\)/.test(source.replace("typeof isLiteHomeActive === 'function' && isLiteHomeActive()", '')), 'no bare call left');
});

test('precache includes the collection view', () => {
  assert.ok(readRoot('service-worker.js').includes("'src/ui/liteCollectionView.js',"));
  assert.ok(readRoot('src/uiSourceParts.js').includes("'src/ui/liteCollectionView.js',"));
});

/* ---------- V3.21.0 summon page (spec: docs/lite-summon-spec.md) ---------- */

const gachaLite = readRoot('src/ui/liteGachaView.js');
const gachaViewSource = readRoot('src/ui/gachaView.js');

test('summon pity line: both, one, none, and a counter at the limit', () => {
  assert.equal(summonPityLine({ ssr: 30, ur: 100 }, { ssrPity: 4, urPity: 10 }), '再 26 次必得 SSR · 再 90 次必得 UR');
  assert.equal(summonPityLine({ ssr: 30, ur: 100 }, {}), '再 30 次必得 SSR · 再 100 次必得 UR', 'missing counters count as zero');
  assert.equal(summonPityLine({ ssr: 30 }, { ssrPity: 1, urPity: 1 }), '再 29 次必得 SSR');
  assert.equal(summonPityLine({ ur: 100 }, { ssrPity: 1, urPity: 1 }), '再 99 次必得 UR');
  for (const none of [undefined, null, {}, { ssr: 0, ur: 0 }, { ssr: 'x' }]) assert.equal(summonPityLine(none, { ssrPity: 1 }), '');
  // The draw made at limit - 1 is the guaranteed one (gachaTransactionCore.determineRarity).
  assert.equal(summonPityLine({ ssr: 30, ur: 100 }, { ssrPity: 29, urPity: 99 }), '再 1 次必得 SSR · 再 1 次必得 UR');
  assert.equal(summonPityLine({ ssr: 30, ur: 100 }, { ssrPity: 35, urPity: 120 }), '再 1 次必得 SSR · 再 1 次必得 UR', 'never zero or negative');
});

test('summon buttons: enough, short and exactly enough; no pool means no draw', () => {
  assert.deepEqual(summonButtons({ stardust: 1020, singleCost: 100, tenCost: 1000 }), {
    single: { text: '召喚一次 · 100 星塵', enabled: true }, ten: { text: '召喚十次 · 1000 星塵', enabled: true } });
  assert.deepEqual(summonButtons({ stardust: 40, singleCost: 100, tenCost: 1000 }), {
    single: { text: '還差 60 星塵', enabled: false }, ten: { text: '十次還差 960 星塵', enabled: false } });
  assert.deepEqual(summonButtons({ stardust: 100, singleCost: 100, tenCost: 1000 }), {
    single: { text: '召喚一次 · 100 星塵', enabled: true }, ten: { text: '十次還差 900 星塵', enabled: false } });
  assert.deepEqual(summonButtons({ stardust: 1000, singleCost: 100, tenCost: 1000 }).ten, { text: '召喚十次 · 1000 星塵', enabled: true });
  assert.deepEqual(summonButtons({ stardust: 500, singleCost: null, tenCost: null }), {
    single: { text: '召喚一次', enabled: false }, ten: { text: '召喚十次', enabled: false } });
  assert.deepEqual(summonButtons({ singleCost: 100, tenCost: 1000 }).single, { text: '還差 100 星塵', enabled: false }, 'an unread wallet is empty');
});

test('summon pool rows: active pools only, catalog order, the current one and the featured word', () => {
  const pools = [
    { id: 'standard', name: '星旅之原', active: true },
    { id: 'old', name: '已停用', active: false },
    { id: 'bloom', name: '永眠花庭', active: true },
    { name: '沒有 id', active: true },
    null,
  ];
  assert.deepEqual(summonPoolRows(pools, 'bloom', 'bloom'), [
    { id: 'standard', name: '星旅之原', word: '持續開放', current: false },
    { id: 'bloom', name: '永眠花庭', word: '最新登場', current: true },
  ]);
  assert.deepEqual(summonPoolRows(pools, 'standard').map((row) => row.word), ['持續開放', '持續開放'], 'no featured pool');
  assert.deepEqual(summonPoolRows(undefined, 'x'), []);
});

test('source guard: the summon view never imports ui.js, never writes, and draws only through the injected handlers', () => {
  const imports = [...gachaLite.matchAll(/import \{([^}]*)\} from '([^']+)'/g)].map((match) => ({ names: match[1].split(',').map((name) => name.trim()), from: match[2] }));
  assert.ok(imports.length > 0);
  assert.ok(!imports.some(({ from }) => /(^|\/)ui\.js$/.test(from)), 'no ui.js');
  assert.ok(!imports.some(({ from }) => /(gachaService|rewardService|collectionService|poolUnlockService|poolDebutService|db|preferencesService)\.js$/.test(from)),
    imports.map(({ from }) => from).join(', '));
  const names = imports.flatMap((entry) => entry.names);
  for (const write of ['handlePull', 'handleTenPull', 'handleGachaPoolSelectChange', 'pullOnce', 'performTenPull', 'spendStardust', 'setSelectedPoolId', 'addPetToCollection', 'updateGachaStats']) {
    assert.ok(!names.includes(write), `${write} is not imported`);
  }
  assert.match(gachaLite, /\(\{ handleGachaPoolSelectChange, handlePull, handleTenPull, state, switchView \} = deps\);/, 'the draw and pool switch are injected');
  const code = gachaLite.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!/\b(?:dbPut|dbMutateRecords|claim\w*\(|localStorage|sessionStorage|indexedDB|STORES\.)/i.test(code), 'no writes or storage');
  assert.ok(!/data-action=/.test(gachaLite), 'no shared data-action: the old view-gacha handler never sees our controls');
  assert.match(functionSource(gachaLite, 'pull'), /each\.disabled = true;[\s\S]*trackUpdateActivity\(button\.dataset\.lgCount === '10' \? handleTenPull : handlePull\)\(\)/,
    'disabled before the handler runs; the handler is the old one');
  assert.match(functionSource(gachaLite, 'syncPull'), /button\.disabled = !label\.enabled \|\| Boolean\(document\.getElementById\(legacyId\)\?\.disabled\)/,
    'never enabled while the old button is locked');
  assert.match(functionSource(gachaLite, 'choosePool'), /select\.value = id;\s*await trackUpdateActivity\(handleGachaPoolSelectChange\)\(\{ target: select \}\)/, 'the old switch path');
});

test('source guard: every value in the summon markup is escaped', () => {
  const pool = functionSource(gachaLite, 'poolHtml');
  for (const needle of ['${escapeHtml(pool.name)}</p>', 'data-lg-pool="${escapeHtml(row.id)}"', 'data-lg-focus="pool-${escapeHtml(row.id)}"',
    '${escapeHtml(row.name)}', "escapeHtml(row.word)", '${escapeHtml(pool.name)} · 換卡池']) assert.ok(pool.includes(needle), needle);
  const hero = functionSource(gachaLite, 'heroHtml');
  for (const needle of ['src="${escapeHtml(src)}"', 'data-fallback="${escapeHtml(absolute(', 'alt="${escapeHtml(alt)}"', '${escapeHtml(hero.name)}', '${escapeHtml(hero.title)}', '${escapeHtml(line)}']) {
    assert.ok(hero.includes(needle), needle);
  }
  assert.ok(!/\$\{(?:pool|row|hero|line|src|alt)[\w.]*\}/.test(pool + hero), 'no bare data value in the markup');
});

test('source guard: pulls and pool switches are blocked while a switch or a debut is running', () => {
  assert.ok(gachaLite.includes('const drawBusy = () => switching || Boolean(maybePlayPoolDebut._inflight);'));
  assert.ok(functionSource(gachaLite, 'pull').includes('if (button.disabled || drawBusy()) return;'));
  const choose = functionSource(gachaLite, 'choosePool');
  assert.match(choose, /drawBusy\(\)\) return;\s*switching = true;\s*try \{[\s\S]*\} finally \{\s*switching = false;\s*renderLiteGacha\(\);/);
  assert.ok(functionSource(gachaLite, 'syncPull').includes('|| drawBusy();'));
  assert.ok(functionSource(gachaLite, 'poolHtml').includes('|| drawBusy();'));
  assert.ok(choose.includes("now?.id === id) part('live')"), 'the live line only after the switch really landed');
});

test('source guard: the unmet standard hero stays a grey preview without a name', () => {
  assert.match(functionSource(gachaLite, 'heroModel'), /silhouette: pool\.id === 'standard' && !met/);
  const hero = functionSource(gachaLite, 'heroHtml');
  const caption = hero.slice(hero.indexOf('const caption = silhouette'), hero.indexOf('const alt'));
  const colon = caption.indexOf('\n    : ');
  assert.ok(colon > 0, 'the caption ternary splits into two halves');
  const greyHalf = caption.slice(0, colon);
  assert.ok(greyHalf.includes('hero.title'), 'the grey preview shows the title');
  assert.ok(!greyHalf.includes('hero.name'), 'and never the name');
  assert.ok(caption.slice(colon).includes('hero.name'), 'the name belongs to the other half');
  // The name already sits in the caption; the picture only describes the grey preview, which has no name to repeat.
  assert.ok(hero.includes("const alt = silhouette ? `${hero.title || hero.rarity || ''} 黑白預覽`.trim() : '';"));
});

test('source guard: the summon container is static and hidden; old children are only hidden by CSS', () => {
  const start = indexHtml.indexOf('<main id="view-gacha"');
  const main = indexHtml.slice(start, indexHtml.indexOf('</main>', start));
  assert.match(main, /<main id="view-gacha" class="view">\s*<section id="lite-gacha"[^>]*\bhidden\b/, 'first child, hidden');
  const lite = main.slice(0, main.indexOf('</section>'));
  assert.ok(!/data-action=/.test(lite), 'no data-action in the static container');
  assert.match(lite, /aria-label="返回夥伴"/);
  assert.match(lite, /data-lg-action="details" aria-expanded="false" aria-controls="gacha-panel"/);
  assert.match(lite, /<p class="lh-sr" data-lg="live" aria-live="polite">/);
  for (const id of ['gacha-panel', 'btn-pull', 'btn-pull-ten', 'gacha-pool-select', 'gacha-rates', 'gacha-theme-details', 'gacha-awakening-panel', 'gacha-pet-awakening-guide', 'gacha-daily-blessing-entry']) {
    assert.ok(main.includes(`id="${id}"`), `${id} is still in the page`);
  }
  const css = readRoot('src/lite-home.css');
  assert.ok(css.includes('body:not([data-lite-home="on"]) #lite-gacha { display: none !important; }'));
  assert.ok(css.includes('body[data-lite-home="on"] #app #view-gacha > :not(#lite-gacha) { display: none !important; }'));
  assert.ok(css.includes('body[data-lite-home="on"] #app #view-gacha > #lite-gacha.is-details-open:not([hidden]) ~ #gacha-panel { display: block !important; }'));
});

test('source guard: gachaView only adds the lite hooks; off, every old path returns as before', () => {
  assert.ok(gachaViewSource.includes("const liteHomeOn = () => typeof isLiteHomeActive === 'function' && isLiteHomeActive();"));
  assert.ok(!/[^.]\bisLiteHomeActive\(\)/.test(gachaViewSource.replace("typeof isLiteHomeActive === 'function' && isLiteHomeActive()", '')), 'no bare call left');
  assert.ok(!/[^?]\brenderLiteGacha\(\)/.test(gachaViewSource.replace(/renderLiteGacha\?\.\(\)/g, '')), 'every call tolerates a missing hook');
  const guard = functionSource(gachaViewSource, 'liteGuarded');
  assert.ok(guard.includes('if (!liteHomeOn()) return run();'), 'off, the old code runs directly with its own return value and exceptions');
  assert.match(guard, /try \{ run\(\); \} catch \(err\) \{ console\.warn\(.*, err\); \} finally \{ renderLiteGacha\?\.\(\); \}/, 'on, nothing is thrown and our page redraws');
  assert.ok(functionSource(gachaViewSource, 'renderGachaView').includes("return liteGuarded('renderGachaView', renderGachaViewLegacy);"));
  assert.match(functionSource(gachaViewSource, 'updateGachaAffordability'), /^export function updateGachaAffordability\(\) \{\n  return liteGuarded\('updateGachaAffordability', \(\) => \{\n[\s\S]*\n  \}\);\n\}$/);
  const render = functionSource(gachaViewSource, 'renderGachaViewLegacy');
  assert.match(render, /if \(renderEncounterView\('gacha', state, onRefresh, encounterActions\(\)\) && !liteHomeOn\(\)\) return;/,
    'the encounter surface still renders first; only the lite page goes on to the old pieces');
  assert.match(render, /renderGachaDailyBlessingEntry\(\);\s*renderLiteGacha\?\.\(\);\s*\}$/, 'redrawn last');
  const afford = functionSource(gachaViewSource, 'updateGachaAffordability');
  assert.match(afford, /if \(!LOCAL_ART_PREVIEW && !liteHomeOn\(\) && document\.querySelector\('#view-gacha \.identity-surface'\)\) \{\s*renderEncounterView\('gacha', state, onRefresh, encounterActions\(\)\);\s*return;/);
  assert.match(afford, /renderLiteGacha\?\.\(\);\s*\}\);\s*\}$/, 'redrawn last');
  for (const name of ['handlePull', 'handleTenPull', 'handleGachaPoolSelectChange', 'maybePlayPoolDebut', 'playPostPullPresentation']) {
    assert.ok(!/liteHomeOn|renderLiteGacha/.test(functionSource(gachaViewSource, name)), `${name} is untouched`);
  }
  assert.match(uiSource, /connectLiteGachaView\(\{ handleGachaPoolSelectChange, handlePull, handleTenPull, state, switchView \}\);/);
  assert.match(uiSource, /connectGachaView\(\{[^}]*\bisLiteHomeActive\b[^}]*\brenderLiteGacha\b[^}]*\}\);/);
});

test('precache includes the summon view', () => {
  assert.ok(readRoot('service-worker.js').includes("'src/ui/liteGachaView.js',"));
  assert.ok(readRoot('src/uiSourceParts.js').includes("'src/ui/liteGachaView.js',"));
});

/* ---------- V3.22.0 expedition page (spec: docs/lite-rest-spec.md A) ---------- */

const expeditionLite = readRoot('src/ui/liteExpeditionView.js');
const expeditionViewSource = readRoot('src/ui/expeditionView.js');

test('expedition remaining text: whole minutes, never zero, hours past sixty', () => {
  assert.equal(expeditionRemainingText(12 * 60000), '還要 12 分鐘');
  assert.equal(expeditionRemainingText(11 * 60000 + 1), '還要 12 分鐘', 'a part minute counts');
  assert.equal(expeditionRemainingText(1000), '還要 1 分鐘');
  for (const none of [0, -5000, NaN, undefined]) assert.equal(expeditionRemainingText(none), '還要 1 分鐘');
  assert.equal(expeditionRemainingText(60 * 60000), '還要 1 小時');
  assert.equal(expeditionRemainingText(125 * 60000), '還要 2 小時 5 分');
});

test('expedition team line: away shows the time, back offers 領取', () => {
  assert.deepEqual(expeditionTeamLine({ areaName: '迷霧森林', remainingMs: 3 * 60000, complete: false }), { text: '迷霧森林 · 還要 3 分鐘', claim: false });
  assert.deepEqual(expeditionTeamLine({ areaName: '迷霧森林', complete: true }), { text: '迷霧森林回來了', claim: true });
  assert.deepEqual(expeditionTeamLine({ complete: true }), { text: '隊伍回來了', claim: true }, 'an unknown area still reads');
});

test('expedition area word: the old card order, accent only when dispatch is possible', () => {
  assert.deepEqual(expeditionAreaWord({}), { word: '可派遣', ready: true });
  assert.deepEqual(expeditionAreaWord({ locked: true, hasActive: true, activeHere: true, lowEnergy: true }), { word: '未解鎖', ready: false });
  assert.deepEqual(expeditionAreaWord({ hasActive: true, activeHere: true, lowEnergy: true }), { word: '探險中', ready: false });
  assert.deepEqual(expeditionAreaWord({ hasActive: true, lowEnergy: true }), { word: '隊伍在外', ready: false });
  assert.deepEqual(expeditionAreaWord({ lowEnergy: true }), { word: '能量不足', ready: false });
  assert.deepEqual(expeditionAreaWord(), { word: '可派遣', ready: true });
});

test('source guard: the expedition view never imports ui.js, never writes, and acts only through the old entries', () => {
  const imports = [...expeditionLite.matchAll(/import \{([^}]*)\} from '([^']+)'/g)].map((match) => ({ names: match[1].split(',').map((name) => name.trim()), from: match[2] }));
  assert.ok(imports.length > 0);
  assert.ok(!imports.some(({ from }) => /(^|\/)ui\.js$/.test(from)), 'no ui.js');
  assert.ok(!imports.some(({ from }) => /(campService|explorationService|rewardService|collectionService|db|preferencesService)\.js$/.test(from)),
    imports.map(({ from }) => from).join(', '));
  const service = imports.find(({ from }) => from === '../expeditionService.js');
  assert.deepEqual(service.names.sort(), ['checkAreaUnlock', 'getRemainingMs', 'isExpeditionTimeComplete'], 'reads only');
  const code = expeditionLite.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!/\b(?:dbPut|dbMutateRecords|startExpedition|claimExpeditionRewards|upgradeCamp|claimExplorationMilestone|localStorage|sessionStorage|indexedDB|STORES\.)/i.test(code), 'no writes or storage');
  assert.ok(!/\sdata-action=/.test(expeditionLite), 'no shared data-action attribute: the old view handler never sees our controls');
  assert.match(functionSource(expeditionLite, 'onClick'), /if \(areaId\) \{ openExpeditionDispatchModal\(areaId\); return; \}/, 'a row opens the old dispatch window');
  const claim = functionSource(expeditionLite, 'claim');
  assertInOrder(claim, ['if (leUi.claiming || !old) return;', 'leUi.claiming = true;', 'button.disabled = true;',
    'await trackUpdateActivity(handleExpeditionClick)({ target: old });', '} finally {', 'leUi.claiming = false;']);
  assert.ok(expeditionLite.includes(`document.querySelector('#expedition-active [data-action="claim-expedition"]')`), 'the old claim button is the target');
  assert.match(functionSource(expeditionLite, 'renderLiteExpedition'), /try \{ renderParts\(\); \} catch \(err\) \{ console\.warn\(/, 'a broken render never throws into the old one');
});

test('source guard: every value in the expedition markup is escaped', () => {
  const area = functionSource(expeditionLite, 'areaHtml');
  for (const needle of ['data-le-area="${escapeHtml(area.id)}"', 'data-le-focus="area-${escapeHtml(area.id)}"', 'src="${escapeHtml(expeditionAreaImageUrl(area.id))}"',
    '${escapeHtml(area.name)}', '${escapeHtml(meta)}', '${escapeHtml(word)}', 'loading="lazy"']) assert.ok(area.includes(needle), needle);
  const team = functionSource(expeditionLite, 'teamHtml');
  assert.equal((team.match(/\$\{escapeHtml\(line\.text\)\}/g) || []).length, 2);
  assert.ok(!/\$\{(?:area|line|meta|word)[\w.]*\}/.test(area + team), 'no bare data value in the markup');
});

test('source guard: the expedition container is static and hidden; old children are only hidden by CSS', () => {
  const start = indexHtml.indexOf('<main id="view-expedition"');
  const main = indexHtml.slice(start, indexHtml.indexOf('</main>', start));
  assert.match(main, /<main id="view-expedition" class="view">\s*<section id="lite-expedition"[^>]*\bhidden\b/, 'first child, hidden');
  const lite = main.slice(0, main.indexOf('</section>'));
  assert.ok(!/data-action=/.test(lite), 'no data-action in the static container');
  assert.match(lite, /aria-label="返回夥伴"/);
  assert.match(lite, /data-le-action="more"[^>]*aria-expanded="false"/);
  assert.match(lite, /<p class="lh-sr" data-le="live" aria-live="polite">/);
  for (const id of ['expedition-energy', 'expedition-active', 'expedition-areas', 'expedition-camp', 'exploration-panel', 'expedition-archive', 'expedition-pets']) {
    assert.ok(main.includes(`id="${id}"`), `${id} is still in the page`);
  }
  const css = readRoot('src/lite-home.css');
  assert.ok(css.includes('body:not([data-lite-home="on"]) #lite-expedition { display: none !important; }'));
  assert.ok(css.includes('body[data-lite-home="on"] #app #view-expedition > :not(#lite-expedition) { display: none !important; }'));
  assert.ok(css.includes('body[data-lite-home="on"] #app #view-expedition > #lite-expedition.is-more-open:not([hidden]) ~ :is(#expedition-camp, #exploration-panel, #expedition-archive) { display: block !important; }'));
});

test('source guard: expeditionView only adds the redraw hook; the old timer and handlers stay as they were', () => {
  assert.ok(!/isLiteHomeActive/.test(expeditionViewSource), 'no lite branch in the old view');
  assert.ok(!/[^?]\brenderLiteExpedition\(\)/.test(expeditionViewSource.replace(/renderLiteExpedition\?\.\(\)/g, '')), 'every call tolerates a missing hook');
  assert.match(functionSource(expeditionViewSource, 'renderExpeditionView'), /if \(petsEl\) petsEl\.innerHTML = '';\s*renderLiteExpedition\?\.\(\);\s*\}$/, 'redrawn last');
  const timer = functionSource(expeditionViewSource, 'startExpeditionTimer');
  assertInOrder(timer, ['setInterval(', 'renderExpeditionView();', "getElementById('expedition-countdown')", 'formatRemainingTime(getRemainingMs(active))', 'renderLiteExpedition?.();']);
  for (const name of ['handleExpeditionClick', 'openExpeditionDispatchModal', 'confirmExpeditionDispatch', 'renderExpeditionDispatchModal']) {
    assert.ok(!/renderLiteExpedition|liteHome/i.test(functionSource(expeditionViewSource, name)), `${name} is untouched`);
  }
  assert.match(uiSource, /connectExpeditionView\(\{[^}]*\brenderLiteExpedition\b[^}]*\}\);/);
  assert.match(uiSource, /connectLiteExpeditionView\(\{ state, switchView \}\);/);
});

test('precache includes the expedition view', () => {
  assert.ok(readRoot('service-worker.js').includes("'src/ui/liteExpeditionView.js',"));
  assert.ok(readRoot('src/uiSourceParts.js').includes("'src/ui/liteExpeditionView.js',"));
});

/* ---------- V3.23.0 更多 and 設定 (spec: docs/lite-rest-spec.md B) ---------- */

const moreLite = readRoot('src/ui/liteMoreView.js');

test('source guard: the more view never imports, never writes, and only toggles open states', () => {
  assert.ok(!/^import /m.test(moreLite), 'no imports at all (so no ui.js and no service)');
  const code = moreLite.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!/\b(?:localStorage|sessionStorage|indexedDB|dbPut|STORES\.)|(?<!\.)\bset[A-Z]\w*\(/.test(code), 'no writes or storage');
  const sync = functionSource(moreLite, 'syncLiteMore');
  assertInOrder(sync, ['if (lmUi.modeOn === on) return;', 'lmUi.advancedOpen = false;', 'renderAdvanced();', 'support.open = true;', 'support.open = lmUi.supportWasOpen;']);
  assert.match(functionSource(moreLite, 'connectLiteMoreView'), /attributeFilter: \['data-lite-home'\]/, 'a switch flip resets 「進階」 on the open page');
  assert.match(uiSource, /\n {2}connectLiteMoreView\(\);\n/);
});

test('source guard: 更多 groups are lite-only markup; old rows keep their place', () => {
  const start = indexHtml.indexOf('<main id="view-more"');
  const main = indexHtml.slice(start, indexHtml.indexOf('</main>', start));
  assert.match(main, /<h2 class="more-group lite-only" data-more-group="daily">日常<\/h2>\s*<button class="more-menu-item" data-goto="habits"/);
  assert.match(main, /<h2 class="more-group lite-only" data-more-group="other">其他<\/h2>\s*<button class="more-menu-item normal-only" data-goto="handbook"/);
  for (const needle of ['data-goto="achievements"', 'data-goto="workshop"', 'data-goto="guide"', 'data-feedback-open', 'data-goto="share"', 'more-version-section']) {
    assert.equal(main.split(needle).length, 2, `${needle} exists exactly once`);
  }
  const css = readRoot('src/lite-home.css');
  for (const rule of [
    'body[data-lite-home="on"] #app #view-more .more-menu > :is([data-goto="achievements"], [data-goto="workshop"]) { display: none !important; }',
    'body[data-lite-home="on"] #app #view-more :is(.more-menu-icon, .more-menu-desc, .more-support > summary, .more-version-section) { display: none !important; }',
    'body[data-lite-home="on"] .more-menu-badge,',
  ]) assert.ok(css.includes(rule), rule);
});

test('source guard: 設定 first layer and 「進階」 are CSS over the old sections', () => {
  const start = indexHtml.indexOf('<main id="view-settings"');
  const main = indexHtml.slice(start, indexHtml.indexOf('</main>', start));
  assert.match(main, /<div class="ls-advanced lite-only" id="lite-settings-advanced">\s*<button type="button" class="ls-advanced-row" data-ls-action="advanced" aria-expanded="false">/);
  assert.match(main, /<p class="lh-sr" data-ls="live" aria-live="polite"><\/p>/);
  assert.ok(!/data-action=/.test(main.slice(main.indexOf('id="lite-settings-advanced"'), main.indexOf('</div>', main.indexOf('id="lite-settings-advanced"')))), 'no shared data-action');
  assert.ok(main.indexOf('settings-backup') < main.indexOf('lite-settings-advanced'), 'the row follows 備份 in the DOM, so the tab order matches when folded');
  const css = readRoot('src/lite-home.css');
  const orders = ['.page-header { order: 0; }', '.settings-lite-home { order: 1; }', '.settings-font-size { order: 2; }', '.settings-reminders { order: 3; }',
    '.settings-backup { order: 4; }', '#lite-settings-advanced { order: 5; }'];
  for (const rule of orders) assert.ok(css.includes(`body[data-lite-home="on"] #app #view-settings > ${rule}`), rule);
  assert.ok(css.includes('body[data-lite-home="on"] #app #view-settings:not(.is-advanced-open) > :not(.page-header, .settings-lite-home, .settings-font-size, .settings-reminders, .settings-backup, #lite-settings-advanced) { display: none !important; }'));
  const settingsView = functionSource(readRoot('src/ui/settingsView.js'), 'renderSettingsView');
  assertInOrder(settingsView, ['const localDevOn = isAuthorLocalDevMode();', 'devSection.hidden = false;', 'devSection.remove();']);
});

test('precache includes the more view', () => {
  assert.ok(readRoot('service-worker.js').includes("'src/ui/liteMoreView.js',"));
  assert.ok(readRoot('src/uiSourceParts.js').includes("'src/ui/liteMoreView.js',"));
});

/* ---------- V3.24.0 工坊 and 成就 (spec: docs/lite-rest-spec.md C) ---------- */

const workshopLite = readRoot('src/ui/liteWorkshopView.js');
const achievementsLite = readRoot('src/ui/liteAchievementsView.js');
const workshopViewSource = readRoot('src/ui/workshopView.js');
const achievementsViewSource = readRoot('src/ui/achievementsView.js');
const material = (name, have, need) => ({ name, have, need, enough: have >= need });
const achievementItem = (id, status, progress, target) => ({ achievement: { id, name: `名${id}` }, status, progress, target });

test('workshop materials text: the old preview numbers, empty without a recipe', () => {
  assert.equal(workshopMaterialsText([material('月光露', 2, 3), material('星砂', 5, 5)]), '材料：月光露 2/3 · 星砂 5/5');
  assert.equal(workshopMaterialsText([]), '');
  assert.equal(workshopMaterialsText(undefined), '');
});

test('workshop craft rows: craftable first, each group in catalog order; the button follows canCraft', () => {
  const rows = workshopCraftRows([
    { id: 'a', name: 'A', preview: { canCraft: false, materials: [material('葉', 1, 2)] } },
    { id: 'b', name: 'B', preview: { canCraft: true, materials: [material('葉', 4, 2)] } },
    { id: 'c', name: '', preview: null },
    { id: 'd', name: 'D', preview: { canCraft: true, materials: [] } },
  ]);
  assert.deepEqual(rows.map((row) => [row.id, row.canCraft]), [['b', true], ['d', true], ['a', false], ['c', false]]);
  assert.equal(rows[0].text, '材料：葉 4/2');
  assert.equal(rows[3].name, 'c', 'a missing name falls back to the id');
  assert.deepEqual(workshopCraftRows(null), []);
});

test('achievement rows: the old filter meanings, claimable first, progress capped at the target', () => {
  const items = [achievementItem('x', 'locked', 3, 10), achievementItem('y', 'claimed', 12, 10), achievementItem('z', 'claimable', 15, 10), { status: 'locked' }];
  assert.deepEqual(LITE_ACHIEVEMENT_FILTERS, ['all', 'claimable', 'done']);
  assert.deepEqual(achievementRows(items, 'all'), [
    { id: 'z', name: '名z', claimable: true, text: '10 / 10' },
    { id: 'x', name: '名x', claimable: false, text: '3 / 10' },
    { id: 'y', name: '名y', claimable: false, text: '已完成' },
  ]);
  assert.deepEqual(achievementRows(items, 'claimable').map((row) => row.id), ['z']);
  assert.deepEqual(achievementRows(items, 'done').map((row) => row.id), ['y'], '已完成 is the old done filter: claimed only');
  assert.equal(achievementRows([achievementItem('n', 'locked', NaN, undefined)])[0].text, '0 / 0');
  assert.deepEqual(achievementRows(undefined), []);
});

test('source guard: the workshop and achievements views never import ui.js, never write, and act only through the old entries', () => {
  for (const [source, services] of [[workshopLite, { '../workshopService.js': ['getCraftingPreview', 'getEnabledCraftables', 'getItemInventory'] }], [achievementsLite, {}]]) {
    const imports = [...source.matchAll(/import \{([^}]*)\} from '([^']+)'/g)].map((match) => ({ names: match[1].split(',').map((name) => name.trim()), from: match[2] }));
    assert.ok(imports.length > 0);
    assert.ok(!imports.some(({ from }) => /(^|\/)ui\.js$/.test(from)), 'no ui.js');
    const serviceImports = imports.filter(({ from }) => /Service\.js$|\/db\.js$/.test(from));
    assert.deepEqual(Object.fromEntries(serviceImports.map(({ from, names }) => [from, names.sort()])), services, 'reads only');
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.ok(!/\b(?:dbPut|dbMutateRecords|craftItem|useBondItem|claimAchievementReward|claimAllAchievementRewards|equipTitle|spendMaterials?|localStorage|sessionStorage|indexedDB|STORES\.)/.test(code), 'no writes or storage');
    assert.ok(!/\sdata-action=/.test(source), 'no shared data-action attribute: the old view handlers never see our controls');
    assert.match(functionSource(source, source === workshopLite ? 'renderLiteWorkshop' : 'renderLiteAchievements'), /try \{ renderParts\(\); \} catch \(err\) \{ console\.warn\(/, 'a broken render never throws into the old one');
    assert.match(source, /attributeFilter: \['data-lite-home'\]/, 'a switch flip redraws the open page');
  }
  assertInOrder(functionSource(workshopLite, 'craft'), ['if (lwUi.crafting || !old || old.disabled) return;', 'lwUi.crafting = true;', 'button.disabled = true;',
    'await trackUpdateActivity(handleWorkshopClick)({ target: old });', '} finally {', 'lwUi.crafting = false;']);
  assert.ok(workshopLite.includes('#workshop-content [data-action="craft-item"][data-item-id="${CSS.escape(id)}"][data-qty="1"]'), 'the old 製作 x1 button is the target');
  assert.match(functionSource(workshopLite, 'onClick'), /handleWorkshopTabClick\(\{ target: old \}\)/, 'tabs switch through the old tab handler');
  assertInOrder(functionSource(achievementsLite, 'claim'), ['if (laUi.claiming || !old || old.disabled) return;', 'laUi.claiming = true;', 'button.disabled = true;',
    'await trackUpdateActivity(handleAchievementClaim)(old);', '} finally {', 'laUi.claiming = false;']);
  assert.ok(achievementsLite.includes('#achievement-list [data-action="claim-achievement"][data-id="${CSS.escape(id)}"]'), 'the old 領取獎勵 button is the target');
  assert.match(functionSource(achievementsLite, 'onClick'), /setAchievementFilter\(filter\);\s*renderAchievementsView\(\);/, 'the toggle is the old filter');
});

test('source guard: every value in the workshop and achievements markup is escaped', () => {
  const craftRow = functionSource(workshopLite, 'rowHtml');
  for (const needle of ['data-lw-craft="${escapeHtml(row.id)}"', 'data-lw-focus="craft-${escapeHtml(row.id)}"', '${escapeHtml(row.name)}', '${escapeHtml(row.text)}']) assert.ok(craftRow.includes(needle), needle);
  const achRow = functionSource(achievementsLite, 'rowHtml');
  for (const needle of ['data-la-claim="${escapeHtml(row.id)}"', 'data-la-focus="claim-${escapeHtml(row.id)}"', '${escapeHtml(row.name)}', '${escapeHtml(row.text)}']) assert.ok(achRow.includes(needle), needle);
  assert.ok(!/\$\{row\.[\w.]*\}/.test(craftRow + achRow), 'no bare data value in the markup');
});

test('source guard: the workshop and achievements containers are static and hidden; old children are only hidden by CSS', () => {
  for (const [view, id, ids] of [['workshop', 'lite-workshop', ['workshop-summary', 'workshop-tabs', 'workshop-content']],
    ['achievements', 'lite-achievements', ['achievement-summary', 'achievement-title-bar', 'achievement-filters', 'achievement-list']]]) {
    const start = indexHtml.indexOf(`<main id="view-${view}"`);
    const main = indexHtml.slice(start, indexHtml.indexOf('</main>', start));
    assert.match(main, new RegExp(`</header>\\s*<section id="${id}"[^>]*\\bhidden\\b`), `${id} follows the old header, hidden`);
    const lite = main.slice(main.indexOf(`id="${id}"`), main.indexOf('</section>', main.indexOf(`id="${id}"`)));
    assert.ok(!/data-action=|data-goto=/.test(lite), 'no shared data-action or data-goto in the static container');
    assert.match(lite, /<p class="lh-sr" data-l[wa]="live" aria-live="polite"><\/p>/);
    for (const old of ids) assert.ok(main.includes(`id="${old}"`), `${old} is still in the page`);
    assert.match(main, /<button class="page-back-btn" data-goto="more" type="button" aria-label="返回更多">/, 'the old back button (syncPartnerBack retargets it)');
  }
  const css = readRoot('src/lite-home.css');
  for (const rule of [
    'body[data-lite-home="on"] #app #view-workshop > :not(.page-header, #lite-workshop) { display: none !important; }',
    'body[data-lite-home="on"] #app #view-achievements > :not(.page-header, #lite-achievements) { display: none !important; }',
    'body[data-lite-home="on"] #app #view-workshop > #lite-workshop.is-gift:not([hidden]) ~ #workshop-content { display: block !important; }',
  ]) assert.ok(css.includes(rule), rule);
  assert.match(indexHtml, /data-la-filter="all" aria-pressed="true">全部<[\s\S]*?data-la-filter="claimable"[^>]*>可領取<[\s\S]*?data-la-filter="done"[^>]*>已完成</);
});

test('source guard: the old workshop and achievements views only add the redraw hook and two getters', () => {
  assert.ok(!/isLiteHomeActive|liteHome/i.test(workshopViewSource.replace(/renderLiteWorkshop/g, '')), 'no lite branch in the old workshop view');
  assert.ok(!/isLiteHomeActive|liteHome/i.test(achievementsViewSource.replace(/renderLiteAchievements/g, '')), 'no lite branch in the old achievements view');
  assert.match(functionSource(workshopViewSource, 'renderWorkshopView'), /\{\s*drawWorkshopView\(\);\s*renderLiteWorkshop\?\.\(\);\s*\}$/, 'redrawn last, after every early return');
  assert.match(functionSource(achievementsViewSource, 'renderAchievementsView'), /\{\s*drawAchievementsView\(\);\s*renderLiteAchievements\?\.\(\);\s*\}$/);
  assertInOrder(functionSource(workshopViewSource, 'drawWorkshopView'), ['if (!state) return;', "if (workshopTab === 'craft') {", 'data-action="craft-item"', 'buildWorkshopGiftView({']);
  assertInOrder(functionSource(achievementsViewSource, 'drawAchievementsView'), ['if (!summary?.catalogLoaded) {', "if (achievementFilter === 'done') {", 'items.map(renderAchievementCard)']);
  const claim = functionSource(uiSource, 'handleAchievementClaim');
  assertInOrder(claim, ['if (!achId || claimBtn.disabled) return;', 'claimBtn.disabled = true;', 'await claimAchievementReward(achId);',
    "await onRefresh({ renderMode: ['achievements', 'tasks'] });", 'claimBtn.disabled = false;']);
  assert.match(uiSource, /if \(claimBtn\) await handleAchievementClaim\(claimBtn\);/, 'the old delegated click uses the same handler');
  assert.match(uiSource, /connectWorkshopView\(\{[^}]*\brenderLiteWorkshop\b[^}]*\}\);/);
  assert.match(uiSource, /connectAchievementsView\(\{[^}]*\brenderLiteAchievements\b[^}]*\}\);/);
  assert.match(uiSource, /connectLiteWorkshopView\(\{ state \}\);/);
  assert.match(uiSource, /connectLiteAchievementsView\(\{ claimAllButtonHtml, handleAchievementClaim, state \}\);/);
});

test('version and precache include the workshop and achievements views', () => {
  assert.equal(APP_VERSION, '3.26.1');
  assert.equal(CACHE_NAME, 'questnote-preview-cache-v3261-hardening');
  assert.ok(readRoot('service-worker.js').includes('V3.26.1'));
  for (const file of ['src/ui/liteWorkshopView.js', 'src/ui/liteAchievementsView.js']) {
    assert.ok(readRoot('service-worker.js').includes(`'${file}',`), `${file} in PRECACHE_URLS`);
    assert.ok(readRoot('src/uiSourceParts.js').includes(`'${file}',`), `${file} in uiSourceParts`);
  }
});

test('liteTargetSelectors: old selector and screen name to lite selectors, always ending at the lite container', () => {
  assert.deepEqual(liteTargetSelectors('#twilight-home', 'tasks'), ['#lite-home']);
  assert.deepEqual(liteTargetSelectors('[data-action="companion-pet"]', 'tasks'), ['#lite-home']);
  assert.deepEqual(liteTargetSelectors('#collection-filters', 'collection'), ['#lite-collection .lc-body']);
  assert.deepEqual(liteTargetSelectors('#expedition-areas', 'expedition'), ['#lite-expedition']);
  assert.deepEqual(liteTargetSelectors('[data-identity-action="invitation"]', 'gacha'), ['#lite-gacha']);
  assert.deepEqual(liteTargetSelectors('#workshop-content', 'workshop'), ['#lite-workshop'], 'the 材料 and 送禮 lessons frame the whole lite workshop');
  assert.deepEqual(liteTargetSelectors('[data-action="craft-item"][data-item-id="item_small_spirit_food"][data-qty="1"]', 'workshop'),
    ['#lite-workshop [data-lw-craft="item_small_spirit_food"]', '#lite-workshop'], 'a recipe lesson frames that recipe row first');
  assert.deepEqual(liteTargetSelectors('', 'achievements'), ['#lite-achievements']);
  assert.deepEqual(liteTargetSelectors(undefined, 'settings'), [], 'a screen without a lite page maps to nothing');
});

test('source guard: lessons only fall back to the lite page when it is on and the old target has no layout', () => {
  const controller = readRoot('src/onboardingController.js');
  const target = functionSource(controller, 'targetForStep');
  assertInOrder(target, ['plainTargetForStep()', 'getClientRects().length > 0', "dataset.liteHome !== 'on'", 'return found;', 'liteTargetSelectors(']);
  assert.ok(!/liteHomeView/.test(controller), 'no import of the lite home view (it imports this controller)');
  const plain = functionSource(controller, 'plainTargetForStep');
  assert.match(plain, /document\.querySelector\(lesson\.selector\)/, 'the old lookup is kept as it was');
});

test('source guard: the lite workshop and achievements pages remember the old value and restore it when switched off', () => {
  for (const [file, store, restore, force] of [
    ['src/ui/liteWorkshopView.js', 'origTab', 'restoreOldTab', 'renderLiteWorkshop'],
    ['src/ui/liteAchievementsView.js', 'origFilter', 'restoreOldFilter', 'renderLiteAchievements'],
  ]) {
    const source = readRoot(file);
    assert.match(functionSource(source, force), new RegExp(`${store} \\?\\?= get`), `${file} records the value before it moves it`);
    assertInOrder(functionSource(source, restore), [`${store} = null`, restore === 'restoreOldTab' ? 'handleWorkshopTabClick' : 'setAchievementFilter(']);
    assert.match(functionSource(source, 'bindModeWatch'), new RegExp(`!isLiteHomeActive\\(\\)\\) ${restore}\\(\\)`), `${file} restores from the mode watch`);
  }
});

// V3.26.1: found by review before the release. Each one lost input, a tap or the old page's state.
test('lite pages keep typed input, taps and the old page state (V3.26.1)', () => {
  const has = (file, name, text, why) => assert.ok(functionSource(readRoot(`src/ui/${file}.js`), name).includes(text), `${file} ${name}: ${why}`);
  has('liteHomeView', 'applyLiteHomeToDocument', 'if (liteUi.expandedId) void queueWrite(finishEditor);', 'an old draft cannot overwrite newer edits');
  has('liteHomeView', 'editorHtml', 'value="${escapeHtml(liteUi.draft.sub)}"', 'a redraw keeps the typed small step');
  has('liteHomeView', 'collapse', 'queueWrite(finishEditor)', 'closing goes through finishEditor');
  has('liteHomeView', 'finishEditor', '...(task.subtasks || []), { text }', 'closing saves a small step typed without Enter');
  has('liteHomeView', 'toggleTask', 'onAction: () => afterWrites(', '復原 waits for the running write');
  has('liteHomeView', 'toggleHabit', 'onAction: () => afterWrites(', '復原 waits for the running write');
  has('liteExpeditionView', 'claim', 'button.disabled = false;', 'a failed claim can be repeated');
  has('liteAchievementsView', 'claim', 'button.disabled = false;', 'a failed claim can be repeated');
  has('liteWorkshopView', 'craft', 'button.disabled = false;', 'a failed craft can be repeated');
  has('liteWorkshopView', 'onClick', 'origTab ??= getWorkshopTab()', 'the old tab is remembered before the first change');
  has('liteWorkshopView', 'renderLiteWorkshop', 'if (!on) { restoreOldTab(); return; }', 'a refused restore is tried again');
  has('liteAchievementsView', 'onClick', 'origFilter ??= getAchievementFilter()', 'the old filter is remembered before the first change');
});
