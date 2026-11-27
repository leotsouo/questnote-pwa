# 減法首頁（lite home）規格

2026-11-28。把 `devtools/subtraction-concept/` 已核可的雛型中「首頁、新增、完成／刪除」三件事搬進真 App，並把畫面從雛型升級成完整設計。其他畫面（召喚、圖鑑、探險、更多、設定的其餘部分）不動。

## 使用者已決定

1. 用開關切換，**只在預覽站與原始碼環境出現**；正式版與 iOS 看不到、也無法啟用。舊首頁完整保留。
2. 減法首頁用**自己的一套新外觀**，不跟三個主題的配色走。
3. 首頁頂端留一條**約 120px 的夥伴場景**。
4. 版面與操作照雛型（已逐項核可）：一張平面清單、底部常駐一行新增、一條狀態列加「復原」、點列就地展開編輯、不跳確認框。

## 不可違反

- **不改存檔格式**。開關存在 `localStorage`（key `questnote-lite-home`），不進 IndexedDB、不進備份。寫法比照 `src/ui/weeklyReviewView.js:20-28`（`try/catch`）。
- **不建立第二套任務邏輯**。所有寫入都走既有 service；完成任務的連帶效果要和 `src/ui.js:741-816` 完全一致（見「行為」）。
- 不動 `src/devService.js`、`showRewardToast` 在易讀模式提早 return 的寫法、`src/version.js` 與 `service-worker.js` 裡被 regex 釘住的形狀（`PRECACHE_URLS` 內不可出現巢狀 `];`）。
- `#lite-home` 內**不使用 `data-action`**（`#view-tasks` 的 delegate 會誤觸既有 handler），一律用 `data-lh`。唯一例外是刻意沿用既有行為的入口：夥伴條的 `data-action="companion-view-detail"`、沒有夥伴時的 `data-action="empty-go-collection"`。
- 不加外部字體或任何外部連線；不出聲音。
- 易讀模式優先：易讀模式開著時一律顯示原本的易讀首頁。

## 啟用條件

`isLiteHomeActive()` = 可用（`RELEASE_PROFILE?.profile` 不是 `'production'` 也不是 `'ios'`）且開關為開 且 不是易讀模式 且 引導教學沒有在進行（`isGuidedOnboardingActive()`）。

啟用時 `document.body.dataset.liteHome = 'on'`；否則移除該屬性。CSS 只靠這個屬性切換：

- `body:not([data-lite-home="on"]) #lite-home { display: none !important; }`
- `body[data-lite-home="on"] #view-tasks > :not(#lite-home) { display: none !important; }`

`#lite-home` 是 `index.html` 裡 `#view-tasks` 的**靜態第一個子節點**（帶 `hidden`，啟用時由程式拿掉），這樣易讀模式 controller 的首頁順序快照與 `senior-mode-browser-test.mjs` 的順序比對才會一致。

## 檔案

| 檔案 | 內容 |
|---|---|
| `src/liteHome.js`（新） | 開關與啟用判斷：`LITE_HOME_KEY`、`isLiteHomeAvailable(profile)`、`readLiteHomeFlag()`、`writeLiteHomeFlag(on)`。import 時不碰 DOM。 |
| `src/liteHomeCore.js`（新） | 純函式、無 DOM：`parseQuickAdd(text, today)`、`buildLiteTodayList({ tasks, habits, today })`、`splitContent(content)`／`joinContent(title, note)`、`completionStatusText(result)`、`habitStatusText(result)`。 |
| `src/ui/liteHomeView.js`（新） | `connectLiteHomeView(deps)`、`applyLiteHomeToDocument()`、`isLiteHomeActive()`、`renderLiteHome()`、`liteStatus(text, options)`、`liteNotify(message, type, duration)`、事件處理。不 import `ui.js`。 |
| `src/lite-home.css`（新） | 全部規則限定在 `body[data-lite-home="on"] #lite-home` 之下（加上兩條切換規則與設定頁開關的少量樣式）；class 一律 `lh-` 開頭。在 `index.html` 連結於 `seniorMode.css` 之前。 |
| `index.html` | `#lite-home` 區塊；設定頁在 `.settings-reading-mode` 之後加 `#lite-home-setting` 卡片（`.settings-toggle` 樣式，`#lite-home-toggle`）。 |
| `src/ui.js` | `connectViewModules` 加 `connectLiteHomeView`；`renderAll` 與 `initUI` 呼叫 `applyLiteHomeToDocument()`；`showToast` 在首頁且減法首頁啟用時改送 `liteNotify`。 |
| `src/ui/taskListView.js` | `renderTasksView` 結尾、`syncSeniorPresentation()` 之前呼叫 `renderLiteHome()`。 |
| `src/ui/settingsView.js` | `renderSettingsView`：不可用時 `remove()` 該卡片（比照 `#dev-tools-section`，不只靠 CSS）；易讀模式開著時停用並顯示「易讀模式開啟時使用原本的首頁」。 |
| 登記 | `src/uiSourceParts.js`、`service-worker.js` 的 `PRECACHE_URLS`（三個新 js 與一個 css）、`docs/feature-map.md` 新增一列。 |
| 升版 | `APP_VERSION` `3.18.0`；兩處 `CACHE_NAME` `questnote-preview-cache-v3180-lite-home`；`service-worker.js` 檔頭註解；`BUILD_TIME`。 |
| 測試 | `devtools/lite-home.test.mjs`（node）、`devtools/lite-home-browser-test.mjs`（瀏覽器）。 |

## 清單內容

與原本「今日」分頁同一批資料，讓兩個首頁切換時不會多一件少一件：

- 待辦：`getTodayViewSections(tasks, today)` 的 `overdue`、`plannedIncomplete`、`dueToday`，加上原本行內的「今天開始」（`startDate === today && plannedDate !== today && dueDate !== today`、未完成）。順序：逾期 → 今日計畫 → 今天到期 → 今天開始；同一件只出現一次。
- 今日習慣：`getTodayDailyHabits(habits, today)`，未完成的接在任務後面。
- 已完成：`plannedCompletedToday` + `completedToday` + 今天已完成的習慣，收在最後一行「已完成 N」的 `<details>` 裡。

每列只有：完成圓圈、標題、最多一個小標記（`逾期`／`習慣`／有設定時間時顯示 `HH:MM`）。不顯示優先度、分類、獎勵數字、子任務進度條。

## 行為

**新增**（底部常駐輸入「加一件事…」）
- Enter 或「加入」：`createTask({ content, planToday: date === today, plannedDate: date })` → `onRefresh()` → `handleAchievementCheckAfterAction()` → `recordOnboardingEvent('task-created', { taskId })`。焦點留在輸入框。
- 開始打字才出現「明天／選日期」。開頭是「明天」「今天」（後面可接空白或逗號）時自動排日期並去掉前綴。
- 狀態列：今天「加進今天了」；別天「排到明天了」／「排到 12月3日了」。動作「復原」＝`deleteTask(id)`（剛建立、沒領過獎勵，安全）；若前綴被拆掉，復原後把原文放回輸入框。
- 中文輸入法選字時的 Enter 不送出（`event.isComposing || event.keyCode === 229`）。
- 輸入框右側一顆麥克風按鈕，呼叫既有的 `openQuickVoice`。

**完成任務**（點圓圈）— 依序、與 `ui.js:741-816` 相同：
`toggleTaskComplete(id)` → 非教學任務 `trackQuest('complete_task')` → `onRefresh()` → 狀態列 → `reactTwilightCompanion` 的對應（改成夥伴條自己的反應）→ `reward.bond.leveledUp` 時 `showBondLevelUpToast` → 有 `reward.bond` 時 `notifyBondUnlocks` → `handleAchievementCheckAfterAction()` → `justCompleted` 時 `recordOnboardingEvent('task-completed', { taskId })`。
- 狀態列文字來自真實回傳值，例：「完成了。+20 星塵、+1 能量」；沒有獎勵時只說「完成了。」。相遇碎片照原本算法一併顯示。
- 「復原」＝再呼叫一次 `toggleTaskComplete(id)`。文字固定為「已改回未完成，領到的星塵會留著。」（真實規則：獎勵不收回、也不會重複發）。
- 教學任務與魔王最終任務完成後不提供「復原」（service 本來就不允許）。
- 羈絆升級與解鎖的提示維持既有樣式（少見、屬於慶祝），不併入狀態列。

**完成習慣**：沿用 `handleHabitCompletion` 的全部連帶效果（`trackQuest('complete_habit')`、`onRefresh`、`notifyBondUnlocks`、成就檢查）。做法是把 `taskListView.js` 的 `handleHabitCompletion` 抽出可傳入通知函式的版本共用，不複製一份。狀態列文字用真實結果（`stardustGiven`、`stardustCapped` 等），「復原」＝`uncompleteHabitToday`，文字「已取消今天的完成，領到的獎勵會留著。」

**刪除**（展開編輯區裡的「刪除」）
- 不跳確認框。先取 `state.tasks` 裡該筆的完整快照 → `deleteTask(id)` → `onRefresh()` → 狀態列「刪掉了「標題」」＋「復原」。
- 復原用 `importTasks([snapshot])`（保留 id、時間、`rewardClaimed`、子任務）。**不可用 `createTask` 還原**（會變成新任務、可重複領獎）。
- 魔王最終任務（`isDemonFinalTask`）不顯示刪除。

**就地編輯**（點標題展開，同時只展開一列）
- 欄位：名稱（單行）、什麼時候（今天／明天／選日期）、備註（多行）、小步驟（勾選、新增、移除）。
- 名稱與備註以 `joinContent` 合成 `content`（任務沒有獨立的備註欄，備註就是 `content` 第二行起）。
- 收起或失焦時才寫入：`updateTask(id, { content })`；改日期時 `updateTask(id, { isPlannedToday: date === today, plannedDate: date })` 兩個欄位一起傳；小步驟用 `toggleSubtaskComplete` 或 `updateTask(id, { subtasks })`。
- 名稱清空時還原成原本的名稱。改到別天後收起，狀態列「排到明天了」＋「復原」（還原成原本的日期）。
- 一個文字連結「更多設定」開既有的 `openTaskForm`（重要程度、分類、時間、起訖日）。
- 習慣列不展開。

**狀態列**
- 主狀態列一條、`role="status"`，位置在底部輸入框上方；上方另有一條較淡的第二行 `#lite-status-extra`（也是 `role="status"`，沒有內容時不佔位置）。有動作的訊息留 5 秒，沒有動作的 2.5 秒，錯誤訊息至少 6 秒並用錯誤樣式。
- 減法首頁自己的操作（新增、完成、刪除、改日期、復原）用 `liteStatus`：較新的操作取代較舊的訊息與它的「復原」。
- 減法首頁啟用且目前在首頁時，`showToast(message, type, duration)` 改送 `liteNotify`（`type` 與 `duration` 照傳）。主狀態列正有「復原」時，不動它，訊息改顯示在第二行；第二行同時只顯示一則，最多再排 2 則（超過時捨棄最舊的一則排隊訊息），每則照自己的時間輪替。沒有「復原」時，訊息直接顯示在主狀態列。若轉送的訊息還在主狀態列時來了一個自己的操作訊息，轉送的訊息移到第二行，不會消失。其他畫面與 modal 開啟時維持原本的 toast。
- 有「復原」時，主狀態列文字結尾帶一段只給螢幕閱讀器的「（可復原）」（`.lh-sr`）。
- 只在有事要處理時多出一行可點的提示，目前只有一種：信箱有未讀或可領取時「信箱有 N 封新信」，點了開信箱（原本的信箱按鈕在被隱藏的頁首裡）。沒有就不顯示。

**夥伴條**（頂端約 120px）
- 左側文字：日期（大字）、夥伴名字、一句話（`state.companionLine`）。右側或滿版背景是夥伴的 stage 圖。底部一條細線表示今天完成的比例，旁邊小字「3 / 7」。
- 點夥伴開既有的夥伴詳情（`data-action="companion-view-detail"`）。沒有夥伴時顯示「還沒有同行的夥伴」與前往圖鑑的連結。
- 完成一件事時：夥伴圖輕微反應約 0.7 秒，一句話換成 `companion.dialogues.praise[0]`（有的話）。

## 視覺方向（升級重點）

主題是「燈下的一頁」：深色時像夜裡一盞燈照著的桌面，淺色時像暖色的紙。全頁只有一個強調色（燈火的琥珀色），只代表「現在可以動手／已啟用」。

- 明暗跟著 App 目前的主題走，避免和底部導覽打架：`default`（星夜遠行）用深色版，`sweet`、`twilight` 用淺色版。配色本身是減法首頁自己的，不取主題 token。
- 沒有卡片、外框、陰影。分組只靠字級、字重、留白與極細的分隔線。唯一的漸層是夥伴圖底部融入背景的遮罩。
- 字體用系統字（含「Microsoft JhengHei」「PingFang TC」）。日期用大字、數字等寬。字級階層清楚：日期 > 任務標題 > 標記與說明。
- 完成的手感：圓圈以強調色填滿並畫出勾、標題劃線、列在約 0.45 秒後收進「已完成」、`navigator.vibrate?.(20)`。減少動態時全部瞬間完成。
- 觸控目標 ≥ 44px；文字對比達 WCAG AA；可點的東西看得出可點；焦點框清楚。
- 底部輸入列固定在底部導覽上方（`bottom: calc(var(--nav-height) + var(--safe-bottom))`），清單底部要留等高的空間。
- 空狀態：「今天還沒有要做的事」；全部完成：「今天的事都做完了」。不用催促、羞辱、稀缺語氣。

## 驗證

- `devtools/lite-home.test.mjs`：啟用判斷對 `'production'`、`'ios'`、`'preview'`、`undefined` 四種情況；解析器；清單組成與順序；`splitContent`／`joinContent` 來回；原始碼守門（`liteHomeView.js` 不 import `ui.js`、`#lite-home` 相關程式不用 `createTask` 做刪除復原、除兩個例外沒有 `data-action`、沒有寫入 IndexedDB 的開關）。
- `devtools/lite-home-browser-test.mjs`（比照 `today-habits-browser-test.mjs`）：開啟開關 → 新增 → 完成（錢包增加）→ 復原（未完成、錢包不變）→ 再完成（錢包不再增加）→ 刪除 → 復原（id 相同）→ 完成習慣；易讀模式開啟時顯示原本首頁；390 寬無橫向溢出；console 無錯誤。
- 既有測試照跑：`npm run check`；`npm run verify:browser -- --only` 跑 `lite-home`、`senior-mode`、`today-habits`、`layout-tour`、`notification-stack`。
- 手機尺寸實際走一遍，截圖放 `.dev-backups/evidence/`。

## 已知限制

- 舊版首次教學（`src/onboardingController.js`，指向 `#btn-add-task` 與 `.task-card [data-action="toggle"]`）沒有對外的「是否進行中」判斷，所以不列入啟用條件；它進行中且減法首頁開著時，提示可能指向被隱藏的舊首頁元素。新版引導教學（`isGuidedOnboardingActive()`）已列入，並在 `questnote:guided-state-change` 時重新套用。

## 不在這次範圍

夥伴頁與兩個入口的導覽、召喚／圖鑑／探險／設定的簡化、正式版上線、iOS、真機驗證。
