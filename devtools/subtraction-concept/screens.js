/**
 * Subtraction concept: the companion area and settings screens.
 * Everything is demo data held in the page's memory; nothing is saved and nothing is drawn for real.
 */
import { registerScreen, escapeHtml as esc, api as shell } from './concept.js';

const RARITIES = ['UR', 'SSR', 'SR', 'R', 'N'];
const SUMMON_POOL = 'eternal_slumber_bloom';
const DEMO_UNLOCKED = ['mist_forest', 'cloudrest_trail', 'lionheart_city', 'darkcrown_border', 'lava_rift'];
const DEMO_READY = ['ach_first_task', 'ach_first_gacha'];
const DEMO_DONE = ['ach_first_pet', 'ach_first_expedition'];
const CRAFT_IDS = ['item_small_spirit_food', 'item_warm_snack', 'item_leaf_dumpling'];
const MATERIAL_NAMES_FALLBACK = '材料';
const REVIEW_NOTE = '原型示範，不會動到你的存檔';
const RETURN_REWARD = { stardust: 30, materialId: 'forest_leaf', materialCount: 2 };

/* ---------- Data ---------- */

let data = null;
let dataState = 'idle';

async function fetchJson(name) {
  const response = await fetch(`../../data/${name}.json`);
  if (!response.ok) throw new Error(name);
  return response.json();
}

function loadData() {
  if (dataState !== 'idle') return;
  dataState = 'loading';
  Promise.all(['pools', 'pets-lore', 'expeditions', 'achievements', 'materials', 'craftables'].map(fetchJson))
    .then(([pools, lore, expeditions, achievements, materials, craftables]) => {
      data = {
        pools: pools.pools,
        lore: new Map(lore.lore.map((entry) => [entry.id, entry])),
        areas: expeditions.areas,
        achievements,
        materials,
        craftables,
      };
      dataState = 'ready';
    })
    .catch(() => { dataState = 'error'; })
    .finally(() => shell.rerender());
}

function ensure(model) {
  model.expedition ??= { returned: true, active: null };
  model.materials ??= { forest_leaf: 12, lava_core: 3, machine_part: 4, star_shard: 1, aurora_ice: 2, harvest_charm: 2, aurora_flower_dew: 0 };
  model.crafted ??= {};
  model.claimed ??= [];
}

/** Wraps a screen: back link + title always show, the body waits for the catalog files. */
function defineScreen(route, { title, parent, parentLabel, build }) {
  registerScreen(route, {
    render(root, model, api) {
      ensure(model);
      const head = `<a class="back-link" href="#/${parent}">‹ ${parentLabel}</a>`;
      if (dataState === 'error') {
        root.innerHTML = `${head}<div class="error"><p class="error-text">讀不到資料。可能是檔案沒載入，或網路斷了。</p></div>`;
        return;
      }
      if (dataState !== 'ready') {
        root.innerHTML = `${head}<h1 class="page-title">${title}</h1><div class="skeleton sub-skeleton" aria-busy="true" aria-label="載入中">${'<div class="skeleton-row"><i class="skeleton-dot"></i><i class="skeleton-bar"></i></div>'.repeat(3)}</div>`;
        return;
      }
      root.innerHTML = `${head}<h1 class="page-title">${title}</h1>`;
      build(root, model, api);
    },
  });
}

/* ---------- Small helpers ---------- */

const petById = (api, id) => api.pets.find((pet) => pet.id === id);
const bigImage = (pet) => `../../${pet.imageVariants?.stage || pet.imageVariants?.card || pet.image}`;
const firstSentence = (text) => {
  const sentence = String(text || '').split('。')[0];
  return sentence ? `${sentence}。` : '';
};
const loreOf = (pet) => firstSentence(data.lore.get(pet.id)?.lore) || pet.description || '';
const rarityRank = (pet) => RARITIES.indexOf(pet.rarity);
const materialName = (id) => data.materials.find((entry) => entry.id === id)?.name || MATERIAL_NAMES_FALLBACK;
const ownedPets = (model, api) => [...new Set(model.collection)]
  .map((id) => petById(api, id)).filter(Boolean).sort((a, b) => rarityRank(a) - rarityRank(b));

function minutesText(minutes) {
  if (minutes < 60) return `${minutes} 分`;
  return minutes % 60 ? `${Math.floor(minutes / 60)} 小時 ${minutes % 60} 分` : `${minutes / 60} 小時`;
}

function rewardText(reward) {
  const parts = [];
  if (reward.stardust) parts.push(`${reward.stardust} 星塵`);
  if (reward.adventureEnergy) parts.push(`${reward.adventureEnergy} 行動力`);
  for (const [id, count] of Object.entries(reward.materials || {})) parts.push(`${materialName(id)} ×${count}`);
  return parts.join('、') || '稱號';
}

function grant(model, reward, sign) {
  model.wallet.stardust = Math.max(0, model.wallet.stardust + sign * (reward.stardust || 0));
  model.wallet.adventureEnergy = Math.max(0, model.wallet.adventureEnergy + sign * (reward.adventureEnergy || 0));
  for (const [id, count] of Object.entries(reward.materials || {})) {
    model.materials[id] = Math.max(0, (model.materials[id] || 0) + sign * count);
  }
}

const chevron = '<span class="chevron" aria-hidden="true">›</span>';

/* ---------- Companion ---------- */

registerScreen('companion', {
  render(root, model, api) {
    ensure(model);
    const { companion, expedition } = model;
    const pet = petById(api, companion.id);
    const art = pet ? bigImage(pet) : companion.image;
    const picture = art ? `<img class="hero-art" src="${esc(art)}" alt="">` : `<div class="hero-art hero-letter" aria-hidden="true">${esc(companion.name.slice(0, 1))}</div>`;
    const ready = dataState === 'ready';
    const cost = data?.pools.find((entry) => entry.id === SUMMON_POOL)?.cost ?? 100;
    const crafts = ready ? data.craftables.filter((item) => CRAFT_IDS.includes(item.id)) : [];
    const canCraft = crafts.some((item) => Object.entries(item.recipe).every(([id, count]) => (model.materials[id] || 0) >= count));
    const readyAchievements = ready ? data.achievements.filter((entry) => DEMO_READY.includes(entry.id) && !model.claimed.includes(entry.id)).length : 0;
    const met = new Set(model.collection).size;
    const rows = [
      ['companion/summon', '召喚', model.wallet.stardust >= cost ? '可以召喚' : '星塵還不夠'],
      ['companion/collection', '圖鑑', ready || api.pets.length ? `${met} / ${api.pets.length}` : ''],
      ['companion/expedition', '探險', expedition.active ? '探險中' : expedition.returned ? '有人回來了' : '隊伍待命'],
      ['companion/workshop', '工坊', canCraft ? '可以製作' : '材料還不夠'],
      ['companion/achievements', '成就', readyAchievements ? '有可以領取的' : '慢慢來'],
    ];
    const returned = expedition.returned
      ? `<div class="notice"><span>探險隊回來了</span><button type="button" class="button button-accent" data-act="claim-return">領取</button></div>`
      : '';
    root.innerHTML = `<div class="hero">
      <a class="back-over" href="#/today">‹ 今天</a>
      ${picture}
    </div>
    <h1 class="hero-name">${esc(companion.name)}</h1>
    <p class="hero-bond">一起走了 12 天</p>
    ${returned}
    <nav class="link-list" aria-label="夥伴">${rows.map(([route, label, word]) => `<a class="link-row" href="#/${route}"><span class="link-name">${label}</span><span class="link-meta">${esc(word)}</span>${chevron}</a>`).join('')}</nav>
    <a class="quiet-link" href="#/settings">設定</a>`;
    root.onclick = (event) => {
      if (!event.target.closest('[data-act="claim-return"]')) return;
      const gift = { stardust: RETURN_REWARD.stardust, materials: { [RETURN_REWARD.materialId]: RETURN_REWARD.materialCount } };
      grant(model, gift, 1);
      expedition.returned = false;
      api.vibrate(20);
      api.rerender();
      api.status(`領取了 ${rewardText(gift)}`, {
        actionLabel: '復原',
        onAction: () => { grant(model, gift, -1); expedition.returned = true; api.rerender(); },
      });
    };
  },
});

/* ---------- Summon ---------- */

const summonUi = { last: null, rules: false, moreOpen: false, animate: false };

defineScreen('companion/summon', {
  title: '召喚',
  parent: 'companion',
  parentLabel: '夥伴',
  build(root, model, api) {
    const pool = data.pools.find((entry) => entry.id === SUMMON_POOL) || data.pools.find((entry) => entry.active);
    const tag = pool.petFilter.poolTags[0];
    const poolPets = api.pets.filter((pet) => pet.poolTags?.includes(tag));
    const owned = new Set(model.collection);
    const fresh = poolPets.filter((pet) => !owned.has(pet.id));
    const featured = petById(api, pool.presentation?.heroPetId) || poolPets[0];
    const cost = pool.cost;
    const short = cost - model.wallet.stardust;
    const animate = summonUi.animate;
    summonUi.animate = false;

    const petBlock = (pet, label) => `<figure class="feature${animate && label ? ' reveal' : ''}">
      <img class="feature-art" src="${esc(bigImage(pet))}" alt="" width="260" height="260">
      <figcaption><span class="feature-name">${esc(pet.name)}</span><span class="muted">${label ? esc(label) : esc(loreOf(pet))}</span></figcaption>
    </figure>`;
    let stage;
    if (summonUi.last?.length === 1) stage = petBlock(summonUi.last[0], `${summonUi.last[0].rarity} · 加入圖鑑了`);
    else if (summonUi.last) {
      stage = `<ul class="list ten${animate ? ' reveal' : ''}" aria-label="十次的結果">${summonUi.last.map((pet) => `<li class="ten-row"><img src="${esc(pet.src)}" alt="" width="44" height="44" loading="lazy"><span class="ten-name">${esc(pet.name)}</span><span class="meta">${esc(pet.rarity)}</span></li>`).join('')}</ul>`;
    } else stage = featured ? petBlock(featured, '') : '';

    const rates = Object.entries(pool.rates || {}).map(([rarity, rate]) => `${rarity} ${Math.round(rate * 1000) / 10}%`).join('、');
    const rules = summonUi.rules
      ? `<p class="note">${esc(pool.name)}的公開機率：${esc(rates)}。這個原型只是示範流程，每次會依序給你還沒遇見的夥伴，不會真的抽。</p>`
      : '';
    root.insertAdjacentHTML('beforeend', `<p class="muted">${esc(pool.name)}</p>
      ${stage}
      <div class="action">
        <button type="button" class="button button-accent button-wide" data-act="pull" data-count="1"${short > 0 ? ' aria-disabled="true"' : ''}>召喚一次 · ${cost} 星塵</button>
        <p class="muted" id="summon-balance">${short > 0 ? `星塵不夠，還差 ${short}。` : ''}現有 ${model.wallet.stardust} 星塵</p>
      </div>
      <details class="more"${summonUi.moreOpen ? ' open' : ''}><summary>更多</summary>
        <button type="button" class="text-button" data-act="pull" data-count="10">召喚十次（${cost * 10} 星塵）</button>
        <button type="button" class="text-button" data-act="rules" aria-expanded="${summonUi.rules}">機率與規則</button>
        ${rules}
      </details>
      <p class="note">${REVIEW_NOTE}</p>`);
    root.querySelector('details').addEventListener('toggle', (event) => { summonUi.moreOpen = event.target.open; });

    root.onclick = (event) => {
      const control = event.target.closest('[data-act]');
      if (!control) return;
      if (control.dataset.act === 'rules') {
        summonUi.rules = !summonUi.rules;
        api.rerender();
        return;
      }
      const count = Number(control.dataset.count);
      const total = cost * count;
      if (model.wallet.stardust < total) {
        api.status(`星塵不夠，還差 ${total - model.wallet.stardust}`);
        return;
      }
      const got = fresh.slice(0, count);
      if (got.length < count) {
        api.status(count === 1 ? '這個池子的夥伴都已經遇見了' : '這個池子剩下的夥伴不到十位，先召喚一次吧');
        return;
      }
      model.wallet.stardust -= total;
      model.collection.push(...got.map((pet) => pet.id));
      summonUi.last = got;
      summonUi.animate = true;
      api.vibrate(15);
      api.rerender();
      api.status(count === 1 ? `遇見了${got[0].name}` : `遇見了 ${count} 位夥伴`, {
        actionLabel: '復原',
        onAction: () => {
          model.wallet.stardust += total;
          const ids = new Set(got.map((pet) => pet.id));
          model.collection = model.collection.filter((id) => !ids.has(id));
          summonUi.last = null;
          api.rerender();
        },
      });
    };
  },
});

/* ---------- Collection ---------- */

const collectionUi = { query: '', openId: null };

defineScreen('companion/collection', {
  title: '圖鑑',
  parent: 'companion',
  parentLabel: '夥伴',
  build(root, model, api) {
    const met = () => new Set(model.collection);
    root.insertAdjacentHTML('beforeend', `<p class="muted" id="collection-count"></p>
      <input class="input search" type="search" id="collection-search" placeholder="輸入名字，或 N / R / SR / SSR / UR" aria-label="搜尋圖鑑" autocomplete="off" value="${esc(collectionUi.query)}">
      <div id="collection-grid"></div>`);
    const grid = root.querySelector('#collection-grid');

    const paint = () => {
      const have = met();
      root.querySelector('#collection-count').textContent = `已遇見 ${have.size} / ${api.pets.length}`;
      const query = collectionUi.query.trim().toUpperCase();
      const shown = api.pets.filter((pet) => have.has(pet.id) && (!query || pet.rarity === query || pet.name.toUpperCase().includes(query)));
      const unmet = api.pets.filter((pet) => !have.has(pet.id)).length;
      let html = shown.length ? '<ul class="grid">' : `<p class="empty-line">${query ? '找不到符合的夥伴' : '還沒有遇見的夥伴'}</p>`;
      shown.forEach((pet, index) => {
        const open = collectionUi.openId === pet.id;
        html += `<li class="cell"><button type="button" class="cell-button" data-id="${esc(pet.id)}" aria-expanded="${open}" aria-label="${esc(pet.name)}"><img src="${esc(pet.src)}" alt="" width="110" height="110" loading="lazy"></button></li>`;
        const rowEnd = index % 3 === 2 || index === shown.length - 1;
        const openPet = rowEnd && shown.slice(index - (index % 3), index + 1).find((entry) => entry.id === collectionUi.openId);
        if (openPet) html += detailHtml(openPet);
      });
      grid.innerHTML = `${html}${shown.length ? '</ul>' : ''}${unmet ? `<p class="muted rest">還有 ${unmet} 位沒遇見</p>` : ''}`;
    };

    const detailHtml = (pet) => {
      const title = data.lore.get(pet.id)?.title;
      const isCompanion = model.companion.id === pet.id;
      return `<li class="detail"><p class="detail-name">${esc(pet.name)}<span class="meta">${esc(pet.rarity)}</span></p>
        ${title ? `<p class="muted">${esc(title)}</p>` : ''}
        <p class="detail-lore">${esc(loreOf(pet))}</p>
        ${isCompanion ? '<p class="muted">✓ 現在的夥伴</p>' : `<button type="button" class="button button-accent" data-act="companion" data-id="${esc(pet.id)}">設為夥伴</button>`}</li>`;
    };

    paint();
    root.oninput = (event) => {
      if (event.target.id !== 'collection-search') return;
      collectionUi.query = event.target.value;
      paint();
    };
    root.onclick = (event) => {
      const button = event.target.closest('button[data-id]');
      if (!button) return;
      const pet = petById(api, button.dataset.id);
      if (button.dataset.act === 'companion') {
        const before = model.companion;
        model.companion = { id: pet.id, name: pet.name, image: pet.src };
        paint();
        api.status(`${pet.name}成為夥伴了`, { actionLabel: '復原', onAction: () => { model.companion = before; paint(); } });
        return;
      }
      if (!pet || !met().has(pet.id)) return;
      collectionUi.openId = collectionUi.openId === pet.id ? null : pet.id;
      paint();
      root.querySelector(`.cell-button[data-id="${pet.id}"]`)?.focus({ preventScroll: true });
    };
  },
});

/* ---------- Expedition ---------- */

const expeditionUi = { openId: null, teams: {}, closedOpen: false };

defineScreen('companion/expedition', {
  title: '探險',
  parent: 'companion',
  parentLabel: '夥伴',
  build(root, model, api) {
    const { expedition } = model;
    const owned = ownedPets(model, api);
    const teamOf = (areaId) => {
      const valid = (expeditionUi.teams[areaId] || []).filter((id) => owned.some((pet) => pet.id === id));
      return valid.length ? valid : owned.slice(0, 3).map((pet) => pet.id);
    };
    const stateWord = (area) => {
      if (expedition.active?.areaId === area.id) return `探險中 · 剩 ${expedition.active.minutes} 分`;
      return DEMO_UNLOCKED.includes(area.id) ? '可出發' : '尚未開放';
    };
    const panel = (area) => {
      const locked = !DEMO_UNLOCKED.includes(area.id);
      const intro = `<p class="muted">${esc(area.description)}</p>`;
      if (locked) return `<div class="panel">${intro}<p class="note">${esc(area.unlock.hint || '還沒開放，之後會告訴你怎麼解開。')}</p></div>`;
      if (expedition.active?.areaId === area.id) return `<div class="panel">${intro}<p class="note">隊伍正在路上，回來之後會在夥伴頁等你領取。</p></div>`;
      let block;
      if (expedition.active) block = '<p class="note">同一時間只能有一支探險隊，等這一支回來再出發。</p>';
      else if (expedition.returned) block = '<p class="note">上一支探險隊還沒領取，先到夥伴頁領取再出發。</p>';
      else if (!owned.length) block = '<p class="note">還沒有夥伴可以派出，先去召喚一位吧。</p>';
      else if (model.wallet.adventureEnergy < area.energyCost) block = `<p class="note">行動力不夠，還差 ${area.energyCost - model.wallet.adventureEnergy}。</p>`;
      else block = `<button type="button" class="button button-accent button-wide" data-act="go" data-id="${esc(area.id)}">出發</button>`;
      const team = teamOf(area.id).map((id) => petById(api, id)).filter(Boolean);
      const avatars = team.map((pet, index) => `<button type="button" class="member" data-act="swap" data-id="${esc(area.id)}" data-slot="${index}" aria-label="換掉${esc(pet.name)}"><img src="${esc(pet.src)}" alt="" width="52" height="52"><span class="member-name">${esc(pet.name)}</span></button>`).join('');
      return `<div class="panel">${intro}
        ${team.length ? `<div class="team">${avatars}</div><p class="muted">已替你選好隊伍，可以改</p>` : ''}
        <p class="muted">消耗 ${area.energyCost} 行動力 · 現有 ${model.wallet.adventureEnergy}</p>${block}</div>`;
    };

    const areaRow = (area) => {
      const open = expeditionUi.openId === area.id;
      return `<li class="block"><button type="button" class="link-row" data-act="open" data-id="${esc(area.id)}" aria-expanded="${open}"><span class="link-name">${esc(area.name)}</span><span class="link-meta">${minutesText(area.durationMinutes)} · ${esc(stateWord(area))}</span><span class="chevron${open ? ' is-open' : ''}" aria-hidden="true">›</span></button>${open ? panel(area) : ''}</li>`;
    };
    const isOpen = (area) => DEMO_UNLOCKED.includes(area.id);
    const closed = data.areas.filter((area) => !isOpen(area));
    root.insertAdjacentHTML('beforeend', `<ul class="list areas">${data.areas.filter(isOpen).map(areaRow).join('')}</ul>
      ${closed.length ? `<details class="more"${expeditionUi.closedOpen ? ' open' : ''}><summary>還沒開放的地區（${closed.length}）</summary><ul class="list">${closed.map(areaRow).join('')}</ul></details>` : ''}`);
    root.querySelector('details')?.addEventListener('toggle', (event) => { expeditionUi.closedOpen = event.target.open; });

    root.onclick = (event) => {
      const control = event.target.closest('[data-act]');
      if (!control) return;
      const { act, id } = control.dataset;
      const keepFocus = () => root.querySelector(`[data-act="${act}"][data-id="${id}"]${control.dataset.slot ? `[data-slot="${control.dataset.slot}"]` : ''}`)?.focus({ preventScroll: true });
      if (act === 'open') {
        expeditionUi.openId = expeditionUi.openId === id ? null : id;
        api.rerender();
        keepFocus();
      } else if (act === 'swap') {
        const team = teamOf(id);
        const slot = Number(control.dataset.slot);
        const others = owned.filter((pet) => !team.includes(pet.id) || pet.id === team[slot]);
        const next = others[(others.findIndex((pet) => pet.id === team[slot]) + 1) % others.length];
        if (!next || next.id === team[slot]) {
          api.status('沒有其他夥伴可以換了', { ms: 3000 });
          return;
        }
        team[slot] = next.id;
        expeditionUi.teams[id] = team;
        api.rerender();
        keepFocus();
      } else if (act === 'go') {
        const area = data.areas.find((entry) => entry.id === id);
        expedition.active = { areaId: id, minutes: area.durationMinutes };
        model.wallet.adventureEnergy -= area.energyCost;
        api.vibrate(20);
        api.rerender();
        api.status(`${area.name}出發了`, {
          actionLabel: '復原',
          onAction: () => { expedition.active = null; model.wallet.adventureEnergy += area.energyCost; api.rerender(); },
        });
      }
    };
  },
});

/* ---------- Workshop ---------- */

defineScreen('companion/workshop', {
  title: '工坊',
  parent: 'companion',
  parentLabel: '夥伴',
  build(root, model, api) {
    const crafts = data.craftables.filter((item) => CRAFT_IDS.includes(item.id));
    const have = data.materials.filter((entry) => (model.materials[entry.id] || 0) > 0);
    const affordable = (item) => Object.entries(item.recipe).every(([id, count]) => (model.materials[id] || 0) >= count);
    const missing = (item) => Object.entries(item.recipe).filter(([id, count]) => (model.materials[id] || 0) < count).map(([id]) => materialName(id)).join('、');
    root.insertAdjacentHTML('beforeend', `<h2 class="group-title">材料</h2>
      ${have.length ? `<ul class="list">${have.map((entry) => `<li class="plain-row"><span>${esc(entry.name)}</span><span class="muted">${model.materials[entry.id]}</span></li>`).join('')}</ul>` : '<p class="empty-line">還沒有材料。去探險會帶回來。</p>'}
      <h2 class="group-title">可以做的</h2>
      <ul class="list">${crafts.map((item) => {
        const owned = model.crafted[item.id] || 0;
        const recipe = Object.entries(item.recipe).map(([id, count]) => `${materialName(id)} ×${count}`).join('、');
        const ok = affordable(item);
        return `<li class="craft"><div><p class="craft-name">${esc(item.name)}</p><p class="muted">${esc(recipe)}${owned ? ` · 已有 ${owned}` : ''}</p>${ok ? '' : `<p class="muted">還缺${esc(missing(item))}</p>`}</div>
          <button type="button" class="button${ok ? ' button-accent' : ''}" data-id="${esc(item.id)}"${ok ? '' : ' aria-disabled="true"'}>製作</button></li>`;
      }).join('')}</ul>`);
    root.onclick = (event) => {
      const button = event.target.closest('button[data-id]');
      if (!button) return;
      const item = crafts.find((entry) => entry.id === button.dataset.id);
      if (!affordable(item)) {
        api.status(`材料還不夠，還缺${missing(item)}`, { ms: 3000 });
        return;
      }
      const cost = { materials: item.recipe };
      grant(model, cost, -1);
      model.crafted[item.id] = (model.crafted[item.id] || 0) + 1;
      api.vibrate(15);
      api.rerender();
      api.status(`做好了${item.name}`, {
        actionLabel: '復原',
        onAction: () => { grant(model, cost, 1); model.crafted[item.id] -= 1; api.rerender(); },
      });
    };
  },
});

/* ---------- Achievements ---------- */

const achievementUi = { doneOpen: false, todoOpen: false };

defineScreen('companion/achievements', {
  title: '成就',
  parent: 'companion',
  parentLabel: '夥伴',
  build(root, model, api) {
    const claimed = (entry) => model.claimed.includes(entry.id);
    const ready = data.achievements.filter((entry) => DEMO_READY.includes(entry.id) && !claimed(entry));
    const done = data.achievements.filter((entry) => DEMO_DONE.includes(entry.id) || claimed(entry));
    const todo = data.achievements.filter((entry) => !DEMO_READY.includes(entry.id) && !DEMO_DONE.includes(entry.id)).slice(0, 12);
    const plain = (entry) => `<li class="plain-row"><div><p class="craft-name">${esc(entry.name)}</p><p class="muted">${esc(entry.description)}</p></div></li>`;
    root.insertAdjacentHTML('beforeend', `<h2 class="group-title">可以領取</h2>
      ${ready.length ? `<ul class="list">${ready.map((entry) => `<li class="craft"><div><p class="craft-name">${esc(entry.name)}</p><p class="muted">${esc(entry.description)} · ${esc(rewardText(entry.reward))}</p></div><button type="button" class="button button-accent" data-id="${esc(entry.id)}">領取</button></li>`).join('')}</ul>` : '<p class="empty-line">現在沒有要領的。做著做著就會有。</p>'}
      <details class="more" data-key="doneOpen"${achievementUi.doneOpen ? ' open' : ''}><summary>已完成 ${done.length}</summary><ul class="list">${done.map(plain).join('')}</ul></details>
      <details class="more" data-key="todoOpen"${achievementUi.todoOpen ? ' open' : ''}><summary>進行中</summary><ul class="list">${todo.map(plain).join('')}</ul></details>`);
    root.querySelectorAll('details').forEach((details) => details.addEventListener('toggle', () => { achievementUi[details.dataset.key] = details.open; }));
    root.onclick = (event) => {
      const button = event.target.closest('button[data-id]');
      if (!button) return;
      const entry = data.achievements.find((item) => item.id === button.dataset.id);
      model.claimed.push(entry.id);
      grant(model, entry.reward, 1);
      api.vibrate(20);
      api.rerender();
      api.status(`領取了${entry.name}：${rewardText(entry.reward)}`, {
        actionLabel: '復原',
        onAction: () => { model.claimed = model.claimed.filter((id) => id !== entry.id); grant(model, entry.reward, -1); api.rerender(); },
      });
    };
  },
});

/* ---------- Settings ---------- */

const FONT_SIZES = [['標準', 1], ['大', 1.15], ['特大', 1.3]];
const ADVANCED = [
  ['主題', '原型固定跟著手機的深色或淺色，不另外選。'],
  ['易讀模式', '原型的字級已經在上面可以調，不用另外的模式。'],
  ['意見回報', '原型不會送出任何回報。'],
  ['版本', '這是減法原型，沒有版本號，也不會更新。'],
];
const settingsUi = { size: 0, reminder: true, time: '20:00', advancedOpen: false };

function applySize() {
  // shortcut: zoom on the screen stands in for a root font size because the stylesheet uses px; the real app should use rem.
  document.getElementById('screen').style.zoom = String(FONT_SIZES[settingsUi.size][1]);
}

registerScreen('settings', {
  render(root, model, api) {
    root.innerHTML = `<a class="back-link" href="#/today">‹ 今天</a>
      <h1 class="page-title">設定</h1>
      <section class="group" aria-labelledby="g-size"><h2 class="group-title" id="g-size">字級</h2>
        <div role="group" aria-labelledby="g-size">${FONT_SIZES.map(([label], index) => `<button type="button" class="option" aria-pressed="${settingsUi.size === index}" data-size="${index}"><span>${label}</span><span class="tick" aria-hidden="true">${settingsUi.size === index ? '✓' : ''}</span></button>`).join('')}</div>
      </section>
      <section class="group" aria-labelledby="g-remind"><h2 class="group-title" id="g-remind">提醒</h2>
        <div class="option"><span id="remind-label">每天提醒我</span>
          <button type="button" class="switch" role="switch" aria-checked="${settingsUi.reminder}" aria-labelledby="remind-label" data-act="remind"><span>${settingsUi.reminder ? '已開啟' : '已關閉'}</span></button></div>
        <label class="option"><span>時間</span><input class="input time" type="time" id="remind-time" value="${esc(settingsUi.time)}"${settingsUi.reminder ? '' : ' disabled'}></label>
      </section>
      <section class="group" aria-labelledby="g-backup"><h2 class="group-title" id="g-backup">備份</h2>
        <button type="button" class="button" data-act="backup">備份我的資料</button>
      </section>
      <details class="more"${settingsUi.advancedOpen ? ' open' : ''}><summary>進階</summary>
        ${ADVANCED.map(([label, sentence], index) => `<button type="button" class="link-row" data-advanced="${index}"><span class="link-name">${label}</span>${chevron}</button>`).join('')}
      </details>
      <p class="note">${REVIEW_NOTE}</p>`;
    root.querySelector('details').addEventListener('toggle', (event) => { settingsUi.advancedOpen = event.target.open; });
    root.onclick = (event) => {
      const size = event.target.closest('[data-size]');
      const act = event.target.closest('[data-act]')?.dataset.act;
      const advanced = event.target.closest('[data-advanced]');
      if (size) {
        settingsUi.size = Number(size.dataset.size);
        applySize();
        api.rerender();
        root.querySelector(`[data-size="${settingsUi.size}"]`)?.focus({ preventScroll: true });
      } else if (act === 'remind') {
        settingsUi.reminder = !settingsUi.reminder;
        api.rerender();
        root.querySelector('[data-act="remind"]')?.focus({ preventScroll: true });
      } else if (act === 'backup') api.status('原型不會匯出真的備份', { ms: 4000 });
      else if (advanced) api.status(ADVANCED[Number(advanced.dataset.advanced)][1], { ms: 5000 });
    };
    root.onchange = (event) => { if (event.target.id === 'remind-time' && event.target.value) settingsUi.time = event.target.value; };
  },
});

loadData();
