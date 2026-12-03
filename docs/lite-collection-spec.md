# 減法版第三步：圖鑑（V3.20.0）

接續 [lite-home-spec.md](lite-home-spec.md) 與 [lite-partner-spec.md](lite-partner-spec.md)。硬規則全部沿用：只在預覽站、同一個開關（`isLiteHomeActive()`）、不動存檔、CSS 全部收在 `body[data-lite-home="on"]` 底下、未啟用時畫面與行為和現在完全一樣。

## 使用者的決定（2026-11-28）

1. **里程碑**：進度下方一行，點開才展開。平常只有一行「里程碑 1 / 18」；有可領取時這行用強調色寫「有可以領取的」。展開的是原本的里程碑面板，領取功能不變。
2. **詳情**：沿用現在的詳情視窗（`openPetDetailModal`），這一輪不改它。
3. **沒遇見的**：預設只顯示遇見的；最後一行「還有 N 位沒遇見」可以點，點了才列出剩下的。

## 畫面（減法版啟用時的 `#view-collection`）

由上到下：

- 「‹ 夥伴」返回（`aria-label="返回夥伴"`，回夥伴頁）。
- 標題「圖鑑」大字，下面一行「已遇見 2 / 172」。不顯示收集率百分比、不顯示進度卡。
- **里程碑一行**：一個可展開的列（`button`，`aria-expanded`）。文字規則如上。展開時在它下方顯示既有的 `#collection-milestones-panel`（不搬 DOM、不重寫，沿用既有渲染與領取處理）；收合時隱藏。沒有里程碑資料時整行不顯示。
- **一個搜尋框**：placeholder「找名字，或打 N / R / SR / SSR / UR」。比對規則（不分大小寫）：整串等於某個稀有度 → 篩該稀有度；否則名字或系列名稱包含這串字。取代原本的系列下拉與稀有度按鈕列。
- **格子**：只列遇見的，手機三欄（320 寬也是三欄，寬螢幕可到四、五欄）。每格是一張圖加下面一行小字名字，整格是一個按鈕，點了開既有的詳情視窗。目前的陪伴夥伴在名字旁有一個小標記（形狀或文字，不只靠顏色）。圖片用既有的卡圖來源與 lazy loading 做法。排序沿用既有圖鑑的順序。
- 搜尋沒有結果：「找不到符合的夥伴」。一位都還沒遇見：「還沒有遇見的夥伴，去召喚看看」加一個到召喚頁的動作。
- **最後一行**「還有 N 位沒遇見」：可點的列（`aria-expanded`）。展開後在下方用同樣的格子列出沒遇見的，樣子沿用既有圖鑑對未獲得寵物的呈現方式（既有怎麼遮就怎麼遮，不洩漏既有設計沒洩漏的資訊），點了的行為也和既有一致。搜尋字串同樣套用在這一區。N 為 0 時這行不顯示。
- 減法版下不顯示：第一次來的小提醒卡、標語區、進度摘要卡、圖鑑裡的陪伴卡、系列篩選、稀有度篩選、「點圖片看原圖…」提示。它們的 DOM 與邏輯都不刪，只用 CSS 隱藏。

外觀沿用「燈下的一頁」的 `--lh-*` 變數，整個 view 的背景與文字都換成減法版配色（和底部導覽一致），沒有卡片與陰影，點擊目標至少 44px。展開的里程碑面板內部維持既有樣式即可，但要確認在減法版的深、淺背景上文字都讀得清楚，必要時只調它的容器底色。

## 做法

- 和減法首頁同一個模式：`index.html` 的 `#view-collection` 裡加一個靜態容器 `#lite-collection`（預設 `hidden`），減法版啟用時 CSS 隱藏 view 內其他既有子元素（展開中的里程碑面板除外），只顯示它。
- 新模組 `src/ui/liteCollectionView.js`：`connectLiteCollectionView`、`renderLiteCollection`。不 import `ui.js`；需要的 state、`openPetDetailModal`、導覽函式由 connect 注入。`renderCollectionView()` 結尾呼叫 `renderLiteCollection()`（比照 `taskListView.js` 呼叫 `renderLiteHome()` 的方式，注入而非互相 import，避免循環）。
- 搜尋字串、兩個展開狀態只放在模組記憶體，不寫入任何儲存。輸入搜尋時只重畫格子，輸入框不能失焦。
- 純函式放 `src/liteHomeCore.js`：搜尋比對與分組（遇見／沒遇見）、里程碑一行的文字。
- 樣式加在 `src/lite-home.css`。
- 夥伴頁「圖鑑」那一列、以及既有導覽到圖鑑的所有路徑照常運作；教學用的 `openTeachingTarget({ view: 'collection', … })` 不可壞（引導教學進行中本來就是未啟用狀態）。
- 升版 V3.20.0：`src/version.js`（`APP_VERSION`、`CACHE_NAME`，命名比照 `questnote-preview-cache-v3190-lite-partner`）、`service-worker.js`（檔頭、`CACHE_NAME`、precache 加新檔）、`src/uiSourceParts.js`、`docs/feature-map.md`。

不准碰：存檔格式與任何 service 的寫入邏輯、既有里程碑領取與詳情視窗的邏輯、`data/`、`content/`、`assets/`、`backend/`、`scripts/`、`.githooks/`、lint 設定、`devtools/subtraction-concept/`。

## 驗證

- `npm run lint`、`npm test` 通過。
- 單元測試（加在 `devtools/lite-home.test.mjs`）：搜尋比對（名字、系列、稀有度、大小寫、空字串）、遇見／沒遇見分組、里程碑一行文字（無資料、無可領、有可領）；原始碼層：新 CSS 都在 `body[data-lite-home="on"]` 底下、新模組不 import `ui.js` 也沒有寫入。
- 瀏覽器測試（加在 `devtools/lite-home-browser-test.mjs`，截圖到該工具既有的 evidence 目錄）：
  1. 夥伴頁 → 圖鑑：只看到遇見的格子，數量等於已遇見數；舊的篩選列與卡片不可見（`collection-dark.png`、`collection-light.png`、`collection-320.png`），沒有橫向捲動。
  2. 打字搜尋：格子變少、輸入框仍有焦點；打一個不存在的名字顯示空狀態。
  3. 點一格開出既有詳情視窗，關掉後回到圖鑑。
  4. 展開「還有 N 位沒遇見」：多出 N 格（`collection-unmet.png`）；再點收合。
  5. 展開里程碑：既有面板可見、文字對比足夠（`collection-milestones.png`）；收合後不可見。
  6. 返回回到夥伴頁。
  7. 關掉開關後圖鑑恢復原本的樣子（篩選列可見、`#lite-collection` 不可見）。
  8. console 沒有錯誤。
- 既有的減法版步驟維持通過；另跑 `verify:browser -- --only collection`（既有圖鑑相關測試）確認沒被影響。

## 不在這一輪

詳情視窗的外觀、餵食、覺醒；召喚、探險、工坊、成就、設定與更多頁。
