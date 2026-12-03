# 減法版第四步：召喚（V3.21.0）

接續 [lite-home-spec.md](lite-home-spec.md)、[lite-partner-spec.md](lite-partner-spec.md)、[lite-collection-spec.md](lite-collection-spec.md)。硬規則全部沿用：只在預覽站、同一個開關（`isLiteHomeActive()`）、不動存檔、CSS 全部收在 `body[data-lite-home="on"]` 底下、未啟用時畫面與行為和現在完全一樣。

## 使用者的決定（2026-11-28）

1. **演出全部沿用**：只簡化「按下召喚之前」的那一頁。卡池登場動畫、抽卡揭示、結果畫面、覺醒相關演出都是原本的；抽卡、扣星塵、保底、收藏的邏輯完全不碰。
2. **十連**：主按鈕下方一個次要按鈕。
3. **保底一行常駐**，機率表、夥伴一覽、覺醒說明收進一行「機率與詳情」。
4. **換卡池**：卡池名稱可點，點開是文字清單。

## 畫面（減法版啟用時的 `#view-gacha`）

由上到下：

- 「‹ 夥伴」返回（`aria-label="返回夥伴"`）。
- 標題「召喚」。下面一行是**目前卡池名稱**；有兩個以上可用卡池時，這行是按鈕「星旅之原 · 換卡池」（`aria-expanded`），點了在下方展開文字清單：每列卡池名稱，右邊一個詞（既有資料有期限或「持續開放」之類的標示就用，沒有就留空），目前的那個有「✓ 目前」。選一個就收起並切換。切換必須走既有的切換路徑（等同使用者改了既有的 `#gacha-pool-select`，由 `handleGachaPoolSelectChange` 處理），所以第一次看某卡池的登場動畫照常播放。
- **主角圖**：目前卡池的主角（既有卡池舞台用的那一位與那張圖）。一張大圖（寬度不超過 260px 的方圖，圓角，無卡片框），下面名字與一句話（既有的卡池標語或主角稱號）。標準卡池既有的 UR 預覽若對未獲得的角色用剪影，這裡也照樣用剪影並且不顯示名字；不洩漏既有設計沒洩漏的資訊。沒有主角資料時只顯示卡池名稱，不可壞。
- **主按鈕**（全頁唯一的強調色按鈕）：「召喚一次 · 100 星塵」（實際價格）。星塵不夠時按鈕變成不可按，文字改成「還差 N 星塵」。
- **次要按鈕**（安靜的文字按鈕，沒有底色）：「召喚十次 · 1000 星塵」；不夠時不可按，文字「十次還差 N 星塵」。
- 一行小字「現有 1,020 星塵」。
- **保底一行**小字：「再 N 次必得 SSR · 再 M 次必得 UR」，數字由既有保底資料算（上限減目前次數）。該卡池沒有某種保底就省略那一段。
- 一列「機率與詳情」（`aria-expanded`）：展開後在下方顯示既有的機率表、卡池詳情（夥伴一覽）、覺醒面板與覺醒說明（該卡池有的才出現）。這些沿用既有 DOM 與既有渲染，不重寫；只確認在減法版深、淺背景上讀得清楚，必要時調容器底色與文字色。未解鎖的覺醒擴充夥伴在「機率與詳情」裡不顯示名字與圖（只留標題、進度條、進度數字），解鎖後照常顯示。
- 兩個按鈕按下去呼叫既有的 `handlePull`／`handleTenPull`（經注入）。抽卡進行中的鎖定、可否按下的判斷以既有邏輯為準：我們的按鈕狀態要和既有的 `#btn-pull`／`#btn-pull-ten` 一致（既有的 `updateGachaAffordability` 更新後同步），不可出現「既有按鈕鎖著但我們的可以按」。連點不可造成兩次抽卡。
- 抽完回到這一頁時，星塵、保底、按鈕狀態都要是新的。
- 減法版下不顯示：第一次來的小提醒卡、「探索世界」那一排卡池圖與星塵膠囊、卡池舞台的大場景與裝飾、兩條保底進度條、召喚頁裡的每日祝福入口。它們的 DOM 與邏輯不刪。

外觀沿用「燈下的一頁」的 `--lh-*` 變數，整個 view 的背景與文字都換成減法版配色。點擊目標至少 44px。

## 做法

- 和圖鑑同一個模式：`#view-gacha` 裡加靜態容器 `#lite-gacha`（預設 `hidden`），減法版啟用時 CSS 隱藏 view 內其他既有子元素（展開中的「機率與詳情」所需的既有元素除外），只顯示它。
- **先確認既有召喚頁的實際渲染路徑**：圖鑑那一輪發現，有夥伴時實際顯示的是主題層另建的畫面，並把原本的子元素設成 hidden、提早 return。召喚頁（截圖上的「探索世界」畫面）很可能也是這種情況。減法版啟用時要確保我們的容器畫得出來、既有的機率／詳情／覺醒元素有內容可展開，而且既有的狀態更新（`updateGachaAffordability`、待播的覺醒與晨醒花庭演出、`maybePlayPoolDebut`）照常運作。未啟用時完全走原路。
- 新模組 `src/ui/liteGachaView.js`：`connectLiteGachaView`、`renderLiteGacha`、模式翻轉偵測。不 import `ui.js`；需要的東西由 connect 注入。`renderGachaView()` 與 `updateGachaAffordability()` 之後要重畫我們的部分（注入而非互相 import）。
- **模式翻轉**（開關、易讀模式、引導教學開始或結束）且停在召喚頁時要自動重畫，兩個方向都要正常；比照 `liteCollectionView.js` 的監看 `body[data-lite-home]` 的做法。翻轉時把展開狀態歸零。
- 展開狀態只放模組記憶體。重畫時保留鍵盤焦點（比照 `data-lc-focus` 的做法）。
- 純函式放 `src/liteHomeCore.js`：保底一行文字、兩個按鈕的文字與可否按下、卡池清單列。
- 樣式加在 `src/lite-home.css`。
- 夥伴頁「召喚」那一列的狀態詞、教學用的 `openTeachingTarget({ view: 'gacha', … })`、既有的 `testSummonReveal` 等開發入口不可壞。
- 升版 V3.21.0：`src/version.js`（`APP_VERSION`、`CACHE_NAME`，命名比照 `questnote-preview-cache-v3200-lite-collection`）、`service-worker.js`（檔頭、`CACHE_NAME`、precache 加新檔）、`src/uiSourceParts.js`、`docs/feature-map.md`。

不准碰：`gachaService` 等任何 service 的抽卡、錢包、保底、收藏寫入邏輯；`handlePull`／`handleTenPull`／演出與結果畫面的既有行為；存檔格式；`data/`、`content/`、`assets/`、`backend/`、`scripts/`、`.githooks/`、lint 設定、`devtools/subtraction-concept/`。

## 驗證

- `npm run lint`、`npm test` 通過。
- 單元測試（加在 `devtools/lite-home.test.mjs`）：保底一行（兩種都有、只有一種、都沒有、已達上限）、按鈕文字與可否按下（夠、不夠、剛好）、卡池清單；原始碼層：新 CSS 都在 `body[data-lite-home="on"]` 底下、新模組不 import `ui.js`、新模組沒有 import 任何抽卡或錢包的寫入函式（抽卡只經注入的 `handlePull`／`handleTenPull`）。
- 瀏覽器測試（加在 `devtools/lite-home-browser-test.mjs`，截圖到該工具既有的 evidence 目錄；只用隔離的測試資料）：
  1. 夥伴頁 → 召喚：看到主角圖、主按鈕、十連、星塵、保底一行；舊的卡池圖列、進度條、提醒卡不可見（`summon-dark.png`、`summon-light.png`、`summon-320.png`），沒有橫向捲動。
  2. 星塵足夠時按主按鈕：走完既有演出與結果畫面（測試裡照既有召喚瀏覽器測試的方式略過或等待演出），關掉結果後星塵減少一次的價格、保底一行的數字減 1、收藏多一筆紀錄。
  3. 連點主按鈕兩下只抽一次。
  4. 星塵不夠時：主按鈕不可按且文字是「還差 N 星塵」（`summon-short.png`）。
  5. 換卡池：點卡池名稱展開清單，選另一個，卡池名稱與主角圖、價格跟著換（`summon-pools.png`）。
  6. 「機率與詳情」展開後看得到既有的機率表，文字對比足夠（`summon-details.png`）；收合後不可見。
  7. 停在召喚頁時切換開關，兩個方向畫面都正確。
  8. 關掉開關後召喚頁恢復原本的樣子。
  9. console 沒有錯誤。
- 既有的減法版步驟維持通過；另跑 `verify:browser -- --only gacha` 與 `-- --only summon`（既有召喚相關測試，名稱以實際檔名為準）確認沒被影響。

## 不在這一輪

結果畫面與演出的外觀；探險、工坊、成就、設定與更多頁。
