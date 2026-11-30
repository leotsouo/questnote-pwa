/**
 * QuestNote Service Worker — V3.26.0
 * 快取 App Shell 與靜態資源，支援離線使用
 * data/global-mailbox.json 使用動態 Network First，不進 App Shell precache
 * 作者本機工具（mailbox publisher／pet series builder／summon preview）原始碼不得加入 App Shell precache
 * 寵物圖片不得加入 App Shell precache
 */

const CACHE_NAME = 'questnote-preview-cache-v3260-lite-subpages';
const PET_IMAGE_CACHE = 'questnote-preview-pet-images-v235';
const MAILBOX_RUNTIME_CACHE = 'questnote-preview-mailbox-runtime-v1';
const MAILBOX_FETCH_TIMEOUT_MS = 7000;

self.addEventListener('push', (event) => {
  event.waitUntil((async () => {
    let data = {};
    try { data = event.data?.json() || {}; } catch { /* Always show a visible fallback. */ }
    const expired = typeof data.expiresAt === 'number' && data.expiresAt < Date.now();
    await self.registration.showNotification(expired ? 'QuestNote' : String(data.title || 'QuestNote 今日計畫').slice(0, 100), {
      body: expired ? '開啟 QuestNote 查看最新計畫。' : String(data.body || '點開查看今日任務與習慣。').slice(0, 700),
      icon: new URL('assets/brand/questnote-icon-192.png', self.registration.scope).href,
      badge: new URL('assets/brand/questnote-icon-192.png', self.registration.scope).href,
      tag: String(data.tag || 'questnote-daily').slice(0, 100),
      data: { type: 'questnote-open-today' },
    });
  })());
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: false });
    const client = windows.find((c) => c.url.startsWith(self.registration.scope));
    if (client) { await client.focus(); client.postMessage({ type: 'questnote-open-today' }); return; }
    const url = new URL('index.html', self.registration.scope);
    url.searchParams.set('reminder', 'today');
    await self.clients.openWindow(url.href);
  })());
});
// Filled by the release assembler. Source checkouts are not release artifacts.
const BUILD_PROFILE = null;
const PRECACHE_HASHES = null;

/** 需要預快取的資源（相對於 SW 所在目錄） */
const PRECACHE_URLS = [
  'src/auroraFairyScene.js',
  'src/aurora-fairy-feast.css',
  'src/dailyRaceScene.js',
  'src/dailyRaceCore.js',
  'src/dailyRaceController.js',
  'src/daily-race.css',
  'src/dailyRaceService.js',
  'src/weekly-review.css',
  'src/quick-voice.css',
  'src/lite-home.css',
  'src/lite-subpages.css',
  'src/seniorMode.css',
  'src/seniorModeController.js',
  'index.html',
  'manifest.webmanifest',
  'src/styles/01-foundation.css',
  'src/styles/02-core-views.css',
  'src/styles/03-tasks-habits-workshop.css',
  'src/styles/04-toasts-forms-themes.css',
  'src/styles/05-daily-blessing-wheel.css',
  'src/styles/06-rates-summon-reveal.css',
  'src/styles/07-quests.css',
  'src/styles/08-bond.css',
  'src/styles/09-exploration-expedition.css',
  'src/styles/10-typography-collection.css',
  'src/styles/11-mailbox-handbook.css',
  'src/styles/12-themed-pools.css',
  'src/styles/13-feedback-workshop-camp.css',
  'src/styleParts.js',
  'src/uiSourceParts.js',
  'src/ui/dailyWheelView.js',
  'src/ui/handbookView.js',
  'src/ui/mailboxView.js',
  'src/ui/achievementsView.js',
  'src/ui/settingsView.js',
  'src/ui/expeditionView.js',
  'src/ui/habitsView.js',
  'src/ui/workshopView.js',
  'src/ui/collectionView.js',
  'src/ui/gachaView.js',
  'src/ui/dailyBlessingView.js',
  'src/ui/companionView.js',
  'src/ui/taskFormView.js',
  'src/ui/taskListView.js',
  'src/ui/modalHost.js',
  'src/ui/weeklyReviewView.js',
  'src/ui/quickVoiceView.js',
  'src/ui/liteCollectionView.js',
  'src/ui/liteExpeditionView.js',
  'src/ui/liteGachaView.js',
  'src/ui/liteHomeView.js',
  'src/ui/liteMoreView.js',
  'src/ui/liteWorkshopView.js',
  'src/ui/liteAchievementsView.js',
  'src/ui/litePartnerView.js',
  'src/liteHome.js',
  'src/liteHomeCore.js',
  'src/ui-polish.css',
  'src/rewardClaimService.js',
  'src/summon-polish.css',
  'src/honeylight-sugar.css',
  'src/swordwild-shanhe.css',
  'src/encounter-ceremony.css',
  'src/encounter-view.css',
  'src/encounter-invitation.css',
  'src/invitationPresentation.js',
  'src/encounterEconomyCore.js',
  'src/encounterEconomyService.js',
  'src/encounterView.js',
  'src/poolDirectory.js',
  'src/poolRecommendation.js',
  'src/dailyEncounterCore.js',
  'src/poolAwakeningPreview.js',
  'src/encounterViewModel.js',
  'src/encounterCeremony.js',
  'src/encounterScenery.js',
  'src/lionheart.css',
  'src/chaos-demon-court.css',
  'src/pet-awakening.css',
  'src/petAwakeningCore.js',
  'src/demonFinalTaskCore.js',
  'src/petAwakeningProfiles.js',
  'src/petAwakeningCatalog.js',
  'src/petAwakeningService.js',
  'src/petAwakeningView.js',
  'src/petAwakeningController.js',
  'src/petAwakeningScene.js',
  'data/pet-awakening.json',
  'src/themeTokens.css',
  'src/theme-system.css',
  'src/theme-refinements.css',
  'src/questIcons.js',
  'src/iconPresentation.js',
  'assets/scenes/night-graywolf.webp',
  'assets/scenes/garden-graywolf.webp',
  'assets/scenes/twilight-graywolf.webp',
  'assets/brand/questnote-icon-32.png',
  'assets/brand/questnote-icon-180.png',
  'assets/brand/questnote-icon-192.png',
  'assets/brand/questnote-icon-512.png',
  'assets/brand/questnote-icon-maskable-512.png',
  'src/reminder-settings.css',
  'src/font-size-settings.css',
  'src/twilightPresentation.js',
  'src/themeRegistry.js',
  'src/dialogFocus.js',
  'src/filterGestureController.js',
  'src/localArtPreview.js',
  'src/app.js',
  'src/bootstrap.js',
  'src/bootstrapRecovery.js',
  'src/updateProtocol.js',
  'src/updateActivity.js',
  'src/errorLog.js',
  'src/updateController.js',
  'src/releaseCatalog.js',
  'src/releaseProfile.js',
  'src/poolContentContract.js',
  'src/db.js',
  'src/onboardingService.js',
  'src/onboardingController.js',
  'src/onboardingLessons.js',
  'src/guidedOnboardingCore.js',
  'src/guidedEducation.js',
  'src/guidedPageTour.js',
  'src/guidedOnboardingService.js',
  'src/guidedOnboardingController.js',
  'src/guided-onboarding.css',
  'src/taskService.js',
  'src/taskWizard.js',
  'src/taskVoiceInput.js',
  'src/quickVoice.js',
  'src/reminderRules.js',
  'src/reminderService.js',
  'src/reminderController.js',
  'src/taskMigration.js',
  'src/taskFilterService.js',
  'src/taskStatsService.js',
  'src/categoryService.js',
  'src/rewardService.js',
  'src/gachaService.js',
  'src/gachaTransactionCore.js',
  'src/poolUnlockCore.js',
  'src/petPoolFilter.js',
  'src/summonRevealService.js',
  'src/summonTiming.js',
  'src/poolPresentation.js',
  'src/poolDebutService.js',
  'src/poolUnlockService.js',
  'src/poolAwakeningController.js',
  'src/themedSummonController.js',
  'src/glacierArrivalScene.js',
  'src/honeylightSugarScene.js',
  'src/swordwildShanheScene.js',
  'src/lionheartScene.js',
  'src/chaosDemonCourtScene.js',
  'src/collectionService.js',
  'src/bondJourneyCore.js',
  'src/bondJourneyService.js',
  'src/bondStoryCatalog.js',
  'src/bondJourneyView.js',
  'src/bondJourneyController.js',
  'src/bond-journey.css',
  'data/bond-stories.json',
  'src/collectionMilestoneService.js',
  'src/backupService.js',
  'src/companionService.js',
  'src/companionDialogueService.js',
  'src/expeditionStatusService.js',
  'src/preferencesService.js',
  'src/achievementService.js',
  'src/habitService.js',
  'src/weeklyReviewService.js',
  'src/todayHabitsView.js',
  'src/loreService.js',
  'src/devService.js',
  'src/expeditionService.js',
  'src/expeditionGameplay.js',
  'src/campService.js',
  'src/explorationService.js',
  'src/workshopService.js',
  'src/workshopGiftView.js',
  'src/ui.js',
  'src/standardUrCarousel.js',
  'src/shareService.js',
  'src/feedbackService.js',
  'src/feedbackConfig.js',
  'src/feedbackController.js',
  'src/version.js',
  'src/uiHelpers.js',
  'src/healthCheckService.js',
  'src/dailyCheckInService.js',
  'src/questService.js',
  'src/adventureHandbookService.js',
  'src/mailboxService.js',
  'src/mailboxSchema.js',
  'src/petDataSchema.js',
  'src/backupSchema.js',
  'src/imagePreloadService.js',
  'src/appBadge.js',
  'src/nativeBridge.js',
  'src/widgetSnapshot.js',
  'src/webToAppMigration.js',
  'src/ui/webMigrationView.js',
  'src/deferredRenderGate.js',
  'src/perfDiagnostics.js',
  'data/dailyWheelRewards.json',
  'data/pets.json',
  'data/pools.json',
  'data/pets-lore.json',
  'data/pet-series.json',
  'data/expeditions.json',
  'data/achievements.json',
  'data/titles.json',
  'data/categories.json',
  'data/materials.json',
  'data/craftables.json',
  'data/gift-affinities.json',
  'assets/brand/questnote-icon-192.png',
  'assets/icons/icon-512.png',
  'assets/expeditions/aurora_feast_garden.webp',
  'assets/expeditions/lionheart_city.webp',
  'assets/expeditions/mist_forest.webp',
  'assets/expeditions/lava_rift.webp',
  'assets/expeditions/machine_ruins.webp',
  'assets/expeditions/astral_rift.webp',
  'assets/expeditions/polar_shore.webp',
  'assets/expeditions/harvest_fields.webp',
  'assets/expeditions/cloudrest_trail.webp',
  'assets/expeditions/darkcrown_border.webp',
];

function resolveUrl(path) {
  return new URL(path, self.location.href).href;
}

function isGlobalMailboxRequest(url) {
  const expected = new URL(resolveUrl('data/global-mailbox.json'));
  return url.origin === expected.origin && url.pathname === expected.pathname;
}

function getMailboxCacheRequest() {
  return new Request(resolveUrl('data/global-mailbox.json'));
}

/** 快取比對（忽略 URL query，避免 ?v= 導致離線載入失敗） */
async function matchCached(request, cacheName = CACHE_NAME) {
  const cache = await caches.open(cacheName);
  const direct = await cache.match(request);
  if (direct) return direct;

  const url = new URL(request.url);
  if (!url.search) return null;

  const requests = await cache.keys();
  for (const req of requests) {
    const stored = new URL(req.url);
    if (stored.origin === url.origin && stored.pathname === url.pathname) {
      return cache.match(req);
    }
  }
  return null;
}

function isMutableAppAsset(pathname) {
  return /\.(js|css|json)$/i.test(pathname)
    || pathname.endsWith('/manifest.webmanifest');
}

function isPetImagePath(pathname) {
  return pathname.includes('/assets/pets/');
}

function isImageAsset(pathname) {
  return /\.(png|jpg|jpeg|gif|webp|svg|ico)$/i.test(pathname)
    || pathname.includes('/assets/');
}

async function fetchWithTimeout(request, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(request, { signal: controller.signal, cache: 'no-store' });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 全域信箱 JSON：Network First + timeout + runtime cache fallback
 * 寫入時使用固定 URL key，避免 ?t= 造成無限 cache key
 */
async function networkFirstMailbox(request) {
  const cache = await caches.open(MAILBOX_RUNTIME_CACHE);
  const cacheKey = getMailboxCacheRequest();

  try {
    const response = await fetchWithTimeout(request, MAILBOX_FETCH_TIMEOUT_MS);
    if (response.ok) {
      await cache.put(cacheKey, response.clone());
      return response;
    }
    throw new Error(`Mailbox HTTP ${response.status}`);
  } catch {
    const cached = await cache.match(cacheKey)
      || await matchCached(request, MAILBOX_RUNTIME_CACHE)
      || await cache.match(request);
    if (cached) return cached;
    return new Response(JSON.stringify({
      schemaVersion: 1,
      generatedAt: null,
      messages: [],
    }), {
      status: 503,
      statusText: 'Mailbox Offline',
      headers: { 'Content-Type': 'application/json' },
    });
  }
}

/** 有網路時優先取新版，離線時 fallback 快取 */
async function networkFirstWithCache(request) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(request, response.clone());
      return response;
    }
    throw new Error(`HTTP ${response.status}`);
  } catch {
    const cached = await matchCached(request, CACHE_NAME);
    if (cached) return cached;
    if (request.destination === 'document') {
      const page = await matchCached(new Request(resolveUrl('index.html')));
      if (page) return page;
    }
    return new Response('', { status: 503, statusText: 'Offline' });
  }
}

/** 寵物圖片：runtime cache-first，離線仍可顯示曾看過的圖 */
async function cachePetImage(request) {
  const cache = await caches.open(PET_IMAGE_CACHE);
  const cached = await matchCached(request, PET_IMAGE_CACHE);
  if (cached) return cached;

  try {
    const response = await fetch(request);
    if (response.ok) {
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    const fallback = await cache.match(request);
    if (fallback) return fallback;
    return new Response('', { status: 503, statusText: 'Offline' });
  }
}

/** 其他圖片：快取優先，離線仍可顯示 */
async function cacheFirst(request) {
  const cached = await matchCached(request, CACHE_NAME);
  if (cached) return cached;

  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(CACHE_NAME);
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    return new Response('', { status: 503, statusText: 'Offline' });
  }
}

async function verifiedPrecacheResponse(path) {
  const request = new Request(resolveUrl(path));
  const cached = await matchCached(request);
  if (cached) return cached;
  // Older workers on a sibling scope and browser eviction can remove our cache.
  // Recover only bytes belonging to this exact release; never trust the live URL alone.
  const expected = PRECACHE_HASHES?.[path];
  if (BUILD_PROFILE && /^[a-f0-9]{64}$/.test(expected || '')) {
    try {
      const response = await fetch(request, { cache: 'no-store' });
      if (!response.ok) throw new Error('Required asset unavailable');
      const digest = await crypto.subtle.digest('SHA-256', await response.clone().arrayBuffer());
      const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
      if (hash !== expected) throw new Error('Required asset belongs to another release');
      const cache = await caches.open(CACHE_NAME);
      await cache.put(request, response.clone());
      return response;
    } catch { /* Keep missing, offline or mixed-generation responses out of the cache. */ }
  }
  return new Response('Verified application cache unavailable. Reconnect, close all QuestNote windows, and reopen.', { status: 503 });
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      if (BUILD_PROFILE && new URL('./', self.location.href).pathname !== BUILD_PROFILE.scopePath) {
        throw new Error('Release scope mismatch');
      }
      // Do not touch the cache until every required file has been fetched and verified.
      const entries = await Promise.all(PRECACHE_URLS.map(async (path) => {
        const url = resolveUrl(path);
        const response = await fetch(url, { cache: 'reload' });
        if (!response.ok) throw new Error(`Required asset unavailable: ${path} (${response.status})`);
        // Drain each body immediately: no-store responses can otherwise occupy all
        // HTTP connections while Promise.all waits for the remaining response headers.
        const body = await response.arrayBuffer();
        if (PRECACHE_HASHES) {
          const digest = await crypto.subtle.digest('SHA-256', body);
          const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
          if (hash !== PRECACHE_HASHES[path]) throw new Error(`Required asset mismatch: ${path}`);
        }
        return [url, new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers })];
      }));
      const cache = await caches.open(CACHE_NAME);
      await Promise.all(entries.map(([url, response]) => cache.put(url, response)));
      // Natural activation waits until the previous worker has no clients.
    })()
  );
});

// Legacy SKIP_WAITING stays ignored. Only a deliberate, single-window update
// can activate a fully installed generation; other windows keep their edits.
self.addEventListener('message', (event) => {
  if (!['QUESTNOTE_UPDATE_INFO', 'QUESTNOTE_APPLY_UPDATE'].includes(event.data?.type)) return;
  event.waitUntil((async () => {
    const reply = (data) => event.ports?.[0]?.postMessage(data);
    const scope = self.registration.scope;
    if (!event.source?.id || !event.source.url?.startsWith(scope) || !BUILD_PROFILE) {
      reply({ status: 'unavailable' }); return;
    }
    if (event.data.type === 'QUESTNOTE_UPDATE_INFO') {
      reply({ artifactId: BUILD_PROFILE.artifactId, scopePath: BUILD_PROFILE.scopePath }); return;
    }
    if (event.data.artifactId !== BUILD_PROFILE.artifactId
      || !self.registration.waiting || self.registration.waiting.scriptURL !== self.location.href) {
      reply({ status: 'unavailable' }); return;
    }
    // Eviction may happen after install. Do not switch to an incomplete shell.
    const cache = await caches.open(CACHE_NAME);
    const complete = await Promise.all(PRECACHE_URLS.map(async (path) => {
      const response = await cache.match(resolveUrl(path));
      if (!response?.ok) return false;
      if (!PRECACHE_HASHES) return true;
      const digest = await crypto.subtle.digest('SHA-256', await response.arrayBuffer());
      const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
      return hash === PRECACHE_HASHES[path];
    }));
    if (complete.some((ok) => !ok)) { reply({ status: 'unavailable' }); return; }
    // includeUncontrolled is needed because a waiting worker has no clients yet.
    const windows = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true }))
      .filter((client) => client.url.startsWith(scope));
    if (windows.length !== 1 || windows[0].id !== event.source.id) {
      reply({ status: 'other-clients' }); return;
    }
    reply({ status: 'accepted' });
    await self.skipWaiting();
  })().catch(() => event.ports?.[0]?.postMessage({ status: 'unavailable' })));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => (
            key.startsWith(BUILD_PROFILE?.cacheNamespace || 'questnote-preview-')
            && key !== CACHE_NAME
            && key !== PET_IMAGE_CACHE
            && key !== MAILBOX_RUNTIME_CACHE
          ))
          .map((key) => caches.delete(key))
      );
      // Do not claim already-open uncontrolled pages in the middle of an operation.
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  const base = new URL('./', self.location.href);
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return;
  const relativePath = url.pathname.slice(base.pathname.length);
  if (/^(devtools|scripts|content|reports|docs)\//.test(relativePath)) return;
  // The worker script is never precached; the App health check reads it from the network,
  // as the browser's own update check does.
  if (relativePath === 'service-worker.js') return;

  if (isGlobalMailboxRequest(url)) {
    event.respondWith(networkFirstMailbox(request));
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(verifiedPrecacheResponse('index.html'));
    return;
  }

  if (PRECACHE_URLS.includes(relativePath)) {
    // A verified application generation is immutable; online requests must not mix releases.
    event.respondWith(verifiedPrecacheResponse(relativePath));
    return;
  }

  if (BUILD_PROFILE && isMutableAppAsset(url.pathname)) {
    event.respondWith(Promise.resolve(new Response('Asset is outside this release', { status: 503 })));
    return;
  }

  if (isPetImagePath(url.pathname)) {
    event.respondWith(cachePetImage(request));
    return;
  }

  if (isImageAsset(url.pathname)) {
    event.respondWith(cacheFirst(request));
    return;
  }

  event.respondWith(networkFirstWithCache(request));
});
