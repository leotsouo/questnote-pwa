/**
 * Subtraction concept: a standalone prototype of QuestNote stripped to essentials.
 * Every change lives in page memory only. Local saves are read through ../award-concept/snapshot.js
 * (read-only); this file never opens or writes a database.
 */
import { parseQuickAdd, localDate, addDays } from './quickAdd.js';

/* ---------- Registry ---------- */

const screens = new Map();

/** route: hash path without '#/', e.g. 'today', 'companion/summon'. screen: { render(root, model, api) } */
export function registerScreen(route, screen) {
  screens.set(route, screen);
}

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
}

const REDUCED_MOTION = matchMedia('(prefers-reduced-motion: reduce)');
const UNDO_MS = 5000;
const REWARD = { task: 12, habit: 6 };
const WEEKDAYS = '日一二三四五六';

const screenEl = document.getElementById('screen');
const dockSlot = document.getElementById('dock-slot');
const statusText = document.getElementById('status-text');
const statusAction = document.getElementById('status-action');

let model = null;
let pets = [];
let loadState = 'loading';
let currentRoute = null;
let statusTimer = 0;

export const api = {
  get model() { return model; },
  get pets() { return pets; },
  dock: dockSlot,
  status,
  navigate,
  vibrate: (ms) => navigator.vibrate?.(ms),
  rerender: () => render(),
};

/* ---------- Status line ---------- */

function clearStatus() {
  clearTimeout(statusTimer);
  if (document.activeElement === statusAction) screenEl.focus({ preventScroll: true });
  statusText.textContent = '';
  statusAction.hidden = true;
  statusAction.onclick = null;
}

/** One quiet line replaces all toasts. ms <= 0 keeps the text until the next status. */
function status(text, { actionLabel, onAction, ms = UNDO_MS } = {}) {
  clearStatus();
  statusText.textContent = text;
  if (actionLabel) {
    statusAction.textContent = actionLabel;
    statusAction.hidden = false;
    statusAction.onclick = () => { clearStatus(); onAction?.(); };
  }
  if (ms > 0) statusTimer = setTimeout(clearStatus, ms);
}

/* ---------- Routing ---------- */

function routeFromHash() {
  return location.hash.replace(/^#\/?/, '') || 'today';
}

function navigate(route) {
  location.hash = `#/${String(route).replace(/^#?\/?/, '')}`;
}

function onRoute() {
  let route = routeFromHash();
  if (!screens.has(route)) {
    route = 'today';
    history.replaceState(null, '', '#/today');
  }
  const changed = currentRoute !== null && currentRoute !== route;
  currentRoute = route;
  if (changed) for (const id of [...todayUi.settling.keys()]) clearSettle(id);
  dockSlot.replaceChildren();
  document.querySelectorAll('[data-nav]').forEach((link) => {
    const active = route === link.dataset.nav || route.startsWith(`${link.dataset.nav}/`);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  screenEl.scrollTop = 0;
  render();
  if (changed) screenEl.focus({ preventScroll: true });
}

function render() {
  const hadFocus = screenEl.contains(document.activeElement);
  paint();
  // A rebuild drops the focused element; keep keyboard and screen-reader users on the page, not on <body>.
  if (hadFocus && !screenEl.contains(document.activeElement)) screenEl.focus({ preventScroll: true });
}

function paint() {
  screenEl.onclick = screenEl.oninput = screenEl.onchange = screenEl.onkeydown = null;
  if (loadState === 'loading') {
    screenEl.innerHTML = `<div class="skeleton" aria-busy="true" aria-label="載入中">${'<div class="skeleton-row"><i class="skeleton-dot"></i><i class="skeleton-bar"></i></div>'.repeat(3)}</div>`;
    return;
  }
  if (loadState === 'error') {
    screenEl.innerHTML = '<div class="error"><p class="error-text">讀不到資料。可能是檔案沒載入，或網路斷了。</p><button type="button" class="button" data-retry>再試一次</button></div>';
    screenEl.onclick = (event) => { if (event.target.closest('[data-retry]')) load(); };
    return;
  }
  screens.get(currentRoute).render(screenEl, model, api);
}

/* ---------- Data ---------- */

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} ${response.status}`);
  return response.json();
}

function companionFrom(petId, nickname) {
  const pet = pets.find((entry) => entry.id === petId);
  return { id: petId || null, name: nickname || pet?.name || '夥伴', image: pet?.src || '' };
}

function fromDemo(save) {
  const now = new Date();
  const today = localDate(now);
  const dates = { overdue: localDate(addDays(now, -2)), today, tomorrow: localDate(addDays(now, 1)) };
  return {
    tasks: save.tasks.map((task, index) => ({
      id: `t${index}`, title: task.content, note: task.note || '', date: dates[task.when] || today,
      done: !!task.done, doneDate: task.done ? today : null,
      subtasks: (task.subtasks || []).map((text) => ({ text, done: false })),
    })),
    habits: save.habits.map((habit, index) => ({ id: `h${index}`, title: habit.name, done: !!habit.doneToday })),
    companion: companionFrom(save.companion),
    collection: [...save.collection],
    wallet: { stardust: save.wallet.stardust ?? 0, adventureEnergy: save.wallet.adventureEnergy ?? 0 },
  };
}

function dateOf(iso) {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : localDate(date);
}

/** Maps readLocalSave() ({ tasks, meta, collection } raw stores) to the internal model. */
function fromLocal(save) {
  const lines = (task) => String(task.content || '').split('\n');
  const entries = save.collection || [];
  const companion = entries.find((entry) => entry.isCompanion);
  const wallet = (save.meta || []).find((entry) => entry.key === 'wallet') || {};
  return {
    tasks: (save.tasks || []).map((task, index) => ({
      id: `t${index}`,
      title: task.title || lines(task)[0] || '（沒有名稱）',
      note: task.note || lines(task).slice(1).join('\n').trim(),
      date: task.plannedDate || task.dueDate || null,
      done: !!task.completed,
      doneDate: task.completed ? dateOf(task.completedAt || task.updatedAt) : null,
      subtasks: (task.subtasks || []).map((sub) => ({ text: sub.text || '', done: !!sub.completed })),
    })),
    // shortcut: readLocalSave() does not read the habits store, so local mode has no habits; extend snapshot.js if needed.
    habits: [],
    companion: companionFrom(companion?.petId, companion?.nickname),
    collection: entries.map((entry) => entry.petId),
    wallet: { stardust: wallet.stardust ?? 0, adventureEnergy: wallet.adventureEnergy ?? 0 },
  };
}

async function load() {
  loadState = 'loading';
  render();
  try {
    const catalog = await fetchJson('../../data/pets.json').catch(() => ({ pets: [] }));
    pets = (catalog.pets || []).map((pet) => ({ ...pet, src: `../../${pet.imageVariants?.card || pet.image}` }));
    let note = '';
    let save = null;
    if (new URLSearchParams(location.search).get('demo') !== '1') {
      try {
        const { readLocalSave } = await import('../award-concept/snapshot.js');
        save = await readLocalSave();
      } catch {
        note = '讀不到這台裝置的存檔，先用示範資料。';
      }
      if (save && (save.tasks?.length || save.collection?.length)) {
        model = fromLocal(save);
      } else {
        note ||= '這台裝置還沒有存檔，先用示範資料。';
      }
    }
    document.body.dataset.source = note || !save ? 'demo' : 'local';
    if (document.body.dataset.source === 'demo') model = fromDemo(await fetchJson('./demo-save.json'));
    loadState = 'ready';
    render();
    if (note) status(note, { ms: 0 });
  } catch {
    loadState = 'error';
    render();
  }
}

/* ---------- Today ---------- */

const REMARKS = ['慢慢來，一件一件就好。', '我在旁邊，陪你把今天過完。', '先挑最小的那件開始吧。', '做不完也沒關係，明天還在。'];
const todayUi = { expandedId: null, originalTitle: '', originalDate: null, doneOpen: false, settling: new Map(), pick: null, nextId: 1 };

function monthDay(dateString) {
  const [, month, day] = dateString.split('-').map(Number);
  return `${month}月${day}日`;
}

function findItem(id) {
  return model.tasks.find((task) => task.id === id) || model.habits.find((habit) => habit.id === id);
}

function todayLists(today) {
  const shown = (task) => task.date && (task.done ? task.doneDate === today : task.date <= today || task.id === todayUi.expandedId);
  const tasks = model.tasks.filter(shown).map((item) => ({ item, kind: 'task' }));
  const habits = model.habits.map((item) => ({ item, kind: 'habit' }));
  const all = [...tasks, ...habits];
  const overdue = ({ item, kind }) => kind === 'task' && item.date < today;
  const pending = all.filter(({ item }) => !item.done);
  return {
    pending: [...pending.filter(overdue), ...pending.filter((entry) => !overdue(entry))],
    done: all.filter(({ item }) => item.done),
  };
}

function metaWord({ item, kind }, today) {
  if (kind === 'habit') return '<span class="meta">習慣</span>';
  if (item.done || item.date === today) return '';
  if (item.date < today) return '<span class="meta is-overdue"><i class="mark" aria-hidden="true"></i>逾期</span>';
  const tomorrow = localDate(addDays(new Date(), 1));
  return `<span class="meta">${item.date === tomorrow ? '明天' : escapeHtml(monthDay(item.date))}</span>`;
}

const CHECK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 12.5 4 4 8-9"/></svg>';

function editorHtml(task, today) {
  const tomorrow = localDate(addDays(new Date(), 1));
  const custom = task.date !== today && task.date !== tomorrow;
  const pressed = (on) => `aria-pressed="${on}"`;
  const subtasks = task.subtasks.map((sub, index) => `<li><label class="sub"><input type="checkbox" data-sub="${index}"${sub.done ? ' checked' : ''}><span>${escapeHtml(sub.text)}</span></label></li>`).join('');
  return `<div class="editor" id="edit-${task.id}">
    <label class="field"><span class="label">名稱</span><input class="input" data-field="title" value="${escapeHtml(task.title)}" maxlength="200" autocomplete="off"></label>
    <div class="field" role="group" aria-labelledby="when-${task.id}"><span class="label" id="when-${task.id}">什麼時候</span>
      <div class="choices">
        <button type="button" class="chip" data-when="today" ${pressed(task.date === today)}>今天</button>
        <button type="button" class="chip" data-when="tomorrow" ${pressed(task.date === tomorrow)}>明天</button>
        <label class="chip chip-date${custom ? ' is-on' : ''}"><span>選日期</span><input type="date" data-field="date" value="${custom ? escapeHtml(task.date) : ''}" aria-label="選日期"></label>
      </div>
    </div>
    <label class="field"><span class="label">備註</span><textarea class="input" data-field="note" rows="3">${escapeHtml(task.note)}</textarea></label>
    <div class="field"><span class="label" id="subs-${task.id}">小步驟</span>
      ${subtasks ? `<ul class="subs" aria-labelledby="subs-${task.id}">${subtasks}</ul>` : ''}
      <input class="input" data-field="add-sub" placeholder="加一個小步驟" enterkeyhint="done" autocomplete="off" aria-label="加一個小步驟">
    </div>
    <div class="editor-actions"><button type="button" class="text-button" data-act="delete">刪除</button><button type="button" class="button" data-act="collapse">收起</button></div>
  </div>`;
}

function rowHtml(entry, today) {
  const { item, kind } = entry;
  const expanded = todayUi.expandedId === item.id;
  const name = escapeHtml(item.title);
  const title = kind === 'task' && !item.done
    ? `<button type="button" class="title" data-act="expand" aria-expanded="${expanded}" aria-controls="edit-${item.id}">${name}</button>`
    : `<span class="title">${name}</span>`;
  return `<li class="row${item.done ? ' is-done' : ''}${expanded ? ' is-open' : ''}" data-id="${item.id}">
    <button type="button" class="check" data-act="toggle" aria-pressed="${item.done}" aria-label="${item.done ? '改回未完成' : '完成'}：${name}"><span class="dot">${CHECK_SVG}</span></button>
    ${title}${metaWord(entry, today)}${expanded ? editorHtml(item, today) : ''}
  </li>`;
}

function headerHtml(now) {
  const { companion } = model;
  const dayIndex = Math.floor((now - new Date(now.getFullYear(), 0, 0)) / 86400000);
  const face = companion.image
    ? `<img src="${escapeHtml(companion.image)}" alt="" width="40" height="40">`
    : `<span class="avatar-letter" aria-hidden="true">${escapeHtml(companion.name.slice(0, 1))}</span>`;
  return `<header class="today-head">
    <div><h1 class="date">${now.getMonth() + 1}月${now.getDate()}日 週${WEEKDAYS[now.getDay()]}</h1><p class="remark">${REMARKS[dayIndex % REMARKS.length]}</p></div>
    <a class="avatar" href="#/companion" aria-label="去找${escapeHtml(companion.name)}">${face}</a>
  </header>`;
}

function focusLater(selector) {
  const target = screenEl.querySelector(selector) || dockSlot.querySelector(selector);
  target?.focus();
  return !!target;
}

function focusPendingAt(index) {
  const checks = screenEl.querySelectorAll('.list-pending .check');
  // Falls back to the page, not the input, so a phone keyboard does not pop up uninvited.
  (checks[Math.min(index, checks.length - 1)] || screenEl).focus({ preventScroll: !checks.length });
}

/** One status line whose action puts the task back to prev.date (and prev.title when given). */
function undoNote(text, task, today, prev, label) {
  status(text, {
    actionLabel: label || (prev.date === today ? '改回今天' : '復原'),
    onAction: () => {
      task.date = prev.date;
      if (prev.title !== undefined) task.title = prev.title;
      render();
    },
  });
}

function scheduleNote(task, today, prev) {
  if (task.done || !task.date || task.date <= today || prev.date === task.date) return;
  const tomorrow = localDate(addDays(new Date(), 1));
  undoNote(task.date === tomorrow ? '排到明天了' : `排到${monthDay(task.date)}了`, task, today, prev);
}

function collapse({ focus = true } = {}) {
  const task = model.tasks.find((entry) => entry.id === todayUi.expandedId);
  todayUi.expandedId = null;
  if (!task) return;
  if (!task.title.trim()) task.title = todayUi.originalTitle;
  render();
  if (focus && !focusLater(`[data-id="${task.id}"] .title`)) screenEl.focus({ preventScroll: true });
  scheduleNote(task, localDate(new Date()), { date: todayUi.originalDate });
}

function clearSettle(id) {
  clearTimeout(todayUi.settling.get(id));
  todayUi.settling.delete(id);
}

function toggle(id) {
  if (todayUi.settling.has(id)) return;
  const item = findItem(id);
  const reward = model.habits.includes(item) ? REWARD.habit : REWARD.task;
  const today = localDate(new Date());
  if (item.done) {
    clearSettle(id);
    item.done = false;
    item.doneDate = null;
    model.wallet.stardust = Math.max(0, model.wallet.stardust - reward);
    render();
    focusLater(`[data-id="${id}"] .check`);
    status('改回未完成了');
    return;
  }
  const checks = [...screenEl.querySelectorAll('.list-pending .check')];
  const index = checks.findIndex((check) => check.closest('[data-id]').dataset.id === id);
  if (todayUi.expandedId === id) {
    if (!item.title.trim()) item.title = todayUi.originalTitle;
    todayUi.expandedId = null;
  }
  item.done = true;
  item.doneDate = today;
  model.wallet.stardust += reward;
  api.vibrate(20);
  const row = screenEl.querySelector(`[data-id="${id}"]`);
  row.classList.add('is-done');
  row.querySelector('.check').setAttribute('aria-pressed', 'true');
  todayUi.settling.set(id, setTimeout(() => {
    todayUi.settling.delete(id);
    if (!item.done || currentRoute !== 'today') return;
    const active = document.activeElement;
    const refocus = !active || active === document.body || row.contains(active);
    render();
    if (refocus) focusPendingAt(Math.max(index, 0));
  }, REDUCED_MOTION.matches ? 0 : 450));
  status(`完成了。+${reward} 星塵`, {
    actionLabel: '復原',
    onAction: () => {
      if (!item.done) return;
      clearSettle(id);
      item.done = false;
      item.doneDate = null;
      model.wallet.stardust = Math.max(0, model.wallet.stardust - reward);
      render();
      focusLater(`[data-id="${id}"] .check`);
    },
  });
}

function removeTask(id) {
  const rows = [...screenEl.querySelectorAll('.list-pending > [data-id]')];
  const rowIndex = rows.findIndex((row) => row.dataset.id === id);
  const index = model.tasks.findIndex((task) => task.id === id);
  const [task] = model.tasks.splice(index, 1);
  todayUi.expandedId = null;
  render();
  focusPendingAt(Math.max(rowIndex, 0));
  status(`刪掉了「${task.title}」`, {
    actionLabel: '復原',
    onAction: () => { model.tasks.splice(index, 0, task); render(); focusLater(`[data-id="${id}"] .title`); },
  });
}

function onTodayClick(event) {
  const control = event.target.closest('[data-act], [data-when]');
  const row = event.target.closest('[data-id]');
  if (!control || !row) return;
  const { id } = row.dataset;
  const act = control.dataset.act;
  if (act === 'toggle') toggle(id);
  else if (act === 'expand') {
    if (todayUi.expandedId === id) return collapse();
    if (todayUi.expandedId) collapse({ focus: false });
    todayUi.expandedId = id;
    todayUi.originalTitle = findItem(id).title;
    todayUi.originalDate = findItem(id).date;
    render();
    focusLater(`[data-id="${id}"] .title`);
  } else if (act === 'collapse') collapse();
  else if (act === 'delete') removeTask(id);
  else if (control.dataset.when) {
    const now = new Date();
    findItem(id).date = localDate(addDays(now, control.dataset.when === 'tomorrow' ? 1 : 0));
    render();
    focusLater(`[data-id="${id}"] [data-when="${control.dataset.when}"]`);
  }
}

function onTodayInput(event) {
  const row = event.target.closest('[data-id]');
  const field = event.target.dataset.field;
  if (!row || !field) return;
  const task = findItem(row.dataset.id);
  if (field === 'title') {
    task.title = event.target.value;
    row.querySelector('.title').textContent = task.title.trim() || todayUi.originalTitle;
  } else if (field === 'note') task.note = event.target.value;
}

function onTodayChange(event) {
  const row = event.target.closest('[data-id]');
  if (!row) return;
  const task = findItem(row.dataset.id);
  if (event.target.dataset.field === 'date' && event.target.value) {
    task.date = event.target.value;
    render();
    focusLater(`[data-id="${task.id}"] [data-field="date"]`);
  } else if (event.target.dataset.sub !== undefined) {
    task.subtasks[Number(event.target.dataset.sub)].done = event.target.checked;
  }
}

function onTodayKeydown(event) {
  if (event.key === 'Escape' && !event.isComposing && todayUi.expandedId && event.target.closest('.is-open')) {
    event.preventDefault();
    collapse();
    return;
  }
  if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
  if (event.target.dataset.field !== 'add-sub') return;
  event.preventDefault();
  const text = event.target.value.trim();
  if (!text) return;
  const task = findItem(event.target.closest('[data-id]').dataset.id);
  task.subtasks.push({ text, done: false });
  render();
  focusLater(`[data-id="${task.id}"] [data-field="add-sub"]`);
}

function quickAddHtml() {
  return `<div class="add">
    <div class="add-when" id="quick-add-when" role="group" aria-label="排到哪天" hidden>
      <button type="button" class="chip" data-pick="tomorrow" aria-pressed="false">明天</button>
      <label class="chip chip-date"><span>選日期</span><input type="date" id="quick-add-date" aria-label="選日期"></label>
    </div>
    <div class="add-row">
      <input class="add-input" id="quick-add" placeholder="加一件事…" aria-label="加一件事" autocomplete="off" enterkeyhint="done" maxlength="200">
      <button type="button" class="button button-accent" id="quick-add-go" hidden>加入</button>
    </div>
  </div>`;
}

function mountQuickAdd() {
  dockSlot.innerHTML = quickAddHtml();
  todayUi.pick = null;
  const input = document.getElementById('quick-add');
  const go = document.getElementById('quick-add-go');
  const when = document.getElementById('quick-add-when');
  const tomorrowChip = when.querySelector('[data-pick]');
  const dateInput = document.getElementById('quick-add-date');
  const sync = () => {
    const typing = !!input.value.trim();
    go.hidden = !typing;
    when.hidden = !typing;
    if (!typing) todayUi.pick = null;
    tomorrowChip.setAttribute('aria-pressed', String(todayUi.pick === 'tomorrow'));
    const custom = !!todayUi.pick && todayUi.pick !== 'tomorrow';
    dateInput.closest('.chip').classList.toggle('is-on', custom);
    if (!custom) dateInput.value = '';
  };
  const add = () => {
    const now = new Date();
    const raw = input.value.trim();
    const parsed = parseQuickAdd(raw, now);
    if (!parsed) return;
    const today = localDate(now);
    const date = todayUi.pick === 'tomorrow' ? localDate(addDays(now, 1)) : todayUi.pick || parsed.date;
    const task = { id: `n${todayUi.nextId++}`, title: parsed.content, note: '', date, done: false, doneDate: null, subtasks: [] };
    model.tasks.push(task);
    input.value = '';
    sync();
    render();
    input.focus();
    // Undo goes back to today with the text exactly as typed (a prefix like 「今天」 may have been stripped).
    const typed = { date: today, title: raw };
    if (date > today) scheduleNote(task, today, typed);
    else if (date < today) undoNote('加進清單了，日期已經過了', task, today, typed);
    else {
      screenEl.querySelector(`[data-id="${task.id}"]`)?.scrollIntoView({ block: 'nearest' });
      if (parsed.content === raw) status('加進今天了', { ms: 2500 });
      else undoNote('加進今天了', task, today, typed, '復原');
    }
  };
  input.addEventListener('input', sync);
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    add();
  });
  go.addEventListener('click', () => { add(); });
  tomorrowChip.addEventListener('click', () => {
    todayUi.pick = todayUi.pick === 'tomorrow' ? null : 'tomorrow';
    sync();
  });
  dateInput.addEventListener('change', () => {
    todayUi.pick = dateInput.value || null;
    sync();
  });
}

registerScreen('today', {
  render(root, data) {
    const now = new Date();
    const today = localDate(now);
    const { pending, done } = todayLists(today);
    let body;
    if (pending.length) body = `<ul class="list list-pending" aria-label="今天要做的事">${pending.map((entry) => rowHtml(entry, today)).join('')}</ul>`;
    else body = `<p class="empty">${done.length ? '今天的事都做完了' : '今天還沒有要做的事'}</p>`;
    if (done.length) {
      body += `<details class="done"${todayUi.doneOpen ? ' open' : ''}><summary>已完成 ${done.length}</summary><ul class="list">${done.map((entry) => rowHtml(entry, today)).join('')}</ul></details>`;
    }
    root.innerHTML = `${headerHtml(now)}${body}`;
    root.querySelector('details')?.addEventListener('toggle', (event) => { todayUi.doneOpen = event.target.open; });
    root.onclick = onTodayClick;
    root.oninput = onTodayInput;
    root.onchange = onTodayChange;
    root.onkeydown = onTodayKeydown;
    if (!dockSlot.firstChild && data) mountQuickAdd();
  },
});

/* ---------- Start ---------- */

addEventListener('hashchange', onRoute);
document.addEventListener('click', (event) => {
  if (!event.target.matches?.('input[type="date"]')) return;
  try { event.target.showPicker?.(); } catch { /* Some browsers refuse; the native field still works. */ }
});
// screens.js imports this file, so it loads after this module finishes; start routing once its screens are registered.
import('./screens.js').catch(() => {}).finally(() => {
  onRoute();
  load();
});
