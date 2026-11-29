# 減法版第五步：探險、更多與設定、工坊與成就（V3.22.0–V3.24.0）

接續 [lite-home-spec.md](lite-home-spec.md)、[lite-partner-spec.md](lite-partner-spec.md)、[lite-collection-spec.md](lite-collection-spec.md)、[lite-summon-spec.md](lite-summon-spec.md)。硬規則全部沿用：只在預覽站、同一個開關（`isLiteHomeActive()`）、不動存檔、CSS 全部收在 `body[data-lite-home="on"]` 底下、未啟用時畫面與行為和現在完全一樣、易讀模式與引導教學優先。

## 使用者的決定（2026-11-30）

1. **探險**：地區清單＋一鍵派遣。頂端一行能量與進行中的隊伍（回來了就顯示「領取」）；下面是地區文字清單（小縮圖＋名稱＋時間），點了開既有派遣視窗。營地、探索、旅程紀錄收進最下面一列「更多探險」。
2. **更多頁**：純文字分兩組。拿掉 emoji、說明小字、紅點；「日常」（習慣、每日祝福、信箱、每週回顧、星辰賭場）與「其他」（冒險手冊、設定、使用教學、意見與問題回報、分享 QuestNote）。成就、工坊已在夥伴頁，減法版下從更多頁隱藏。
3. **設定**：常用四項在第一層（字體大小、每日任務與習慣提醒、備份與恢復、首頁樣式），其餘（易讀模式、美術風格、意見回報、資料統計、版本資訊、危險操作、開發測試用）收進一列「進階」，點開才展開。
4. **工坊與成就**：改成單純清單。工坊：可以做的配方排前面，每列「名稱 · 材料夠不夠 · 製作」；送禮維持既有分頁。成就：可以領的排最前並有「領取」，其餘一行一個帶進度；篩選收成一個切換。

## 共同做法（三個部分都一樣）

- 比照圖鑑與召喚：各 view 內加靜態容器（預設 `hidden`），減法版啟用時 CSS 隱藏 view 內其他既有子元素，只顯示容器；要展開的既有區塊（「更多探險」「進階」）就地顯示既有 DOM，不搬、不重寫。
- **先確認既有畫面的實際渲染路徑**（前幾輪發現有主題層另建的 encounter／identity 畫面會把原本子元素設 hidden 並提早 return）。減法版啟用時確保我們的容器畫得出來、既有的狀態更新與計時器照常。
- 每個新模組：`connect…()` 注入、不 import `ui.js`、展開狀態只放模組記憶體、模式翻轉（監看 `body[data-lite-home]`）且停在該頁時自動重畫並把展開狀態歸零、重畫保留鍵盤焦點（比照 `data-lc-focus`）、一個常駐 `aria-live` 區。純函式放 `src/liteHomeCore.js`，樣式放 `src/lite-home.css`。
- 頂端一律「‹ 夥伴」返回（更多頁已經有；設定頁的返回在減法版下回更多頁，比照現在）。點擊目標至少 44px，深淺兩版，沒有卡片陰影，強調色只給「現在可以動手」的動作。
- 所有領取、派遣、製作、送禮、設定變更都呼叫既有處理函式（經注入或觸發既有元素），不複製邏輯、不改任何 service 的寫入。按鈕可否按下以既有判斷為準，連點不可重複執行。
- 減法版下不顯示各頁的「第一次來這裡 · 小提醒」卡與頁首副標；DOM 與邏輯不刪。
- 不洩漏既有設計沒洩漏的資訊（未解鎖地區、隱藏成就照既有方式呈現）。

## A. 探險（V3.22.0）

`#view-expedition` 內加 `#lite-expedition`，新模組 `src/ui/liteExpeditionView.js`。

- 頂端一行：「冒險能量 21」；有進行中的隊伍時再一行「〈地區〉· 還要 12 分鐘」（沿用既有計時器更新，不另開計時器也可以，但不能停掉既有的）；隊伍回來時這行變成「〈地區〉回來了 · 領取」，「領取」是強調色，呼叫既有的領取／閱讀報告流程。
- 地區清單：每列小縮圖（既有地區插畫，約 56px 方圖、圓角、lazy）、名稱、一行小字「3 分鐘 · 能量 1」，右邊狀態詞（既有判斷：可派遣／探險中／未解鎖的既有呈現）。整列是按鈕，點了開既有的 `openExpeditionDispatchModal(areaId)`。不能派遣時照既有規則（例如已有隊伍在外）停用並說明原因。
- 最下面一列「更多探險」（`aria-expanded`）：展開顯示既有的 `#expedition-camp`、`#exploration-panel`、`#expedition-archive`，在減法版底色上讀得清楚。
- 夥伴頁「探險」那一列與「探險隊回來了」狀態列照常。
- 實作時確認（V3.22.0）：`renderExpeditionView()` 沒有 encounter／identity 提早 return 的路徑，各區塊每次都會重畫；減法版只在它結尾與既有倒數計時器每秒的 tick 裡呼叫 `renderLiteExpedition?.()`，計時器本身不變。

## B. 更多頁與設定（V3.23.0）

不需要新容器時可以只用 CSS ＋ `index.html` 加標記；需要重排就加 `src/ui/liteMoreView.js`。

- 更多頁：兩組標題「日常」「其他」，每列只有文字與右側 ›，列高 ≥ 48px；emoji、說明小字、`more-*-badge` 紅點在減法版下隱藏。成就、工坊兩列在減法版下隱藏（未啟用時照舊）。「每日祝福」列沿用夥伴輪改過的行為（進「每日」畫面）。
- 設定頁：第一層依序是首頁樣式、字體大小、每日任務與習慣提醒、備份與恢復，各區拿掉卡片外框；其後一列「進階」（`aria-expanded`），展開後依原本順序顯示其他各區（易讀模式、美術風格、意見回報、資料統計、版本資訊、危險操作、開發測試用——開發測試用本來在什麼條件出現就照舊）。危險操作的確認流程不變。
- 打開易讀模式的那一刻減法版本來就會失效，畫面回原樣，這是預期行為。

## C. 工坊與成就（V3.24.0）

新模組 `src/ui/liteWorkshopView.js`、`src/ui/liteAchievementsView.js`（或合成一個，以好維護為準）。

- 工坊：上方兩個文字分頁「製作」「送禮」（沿用既有分頁狀態）。製作分頁：配方一行一個，可以做的排前面，每列「名稱」＋小字「材料：月光露 2/3 · 星砂 5/5」（數字用既有資料），右邊「製作」按鈕（強調色，只有材料夠才可按），按下呼叫既有製作處理。送禮分頁直接顯示既有送禮 UI，只換配色與拿掉卡片。
- 成就：一行切換「全部 / 可領取 / 已完成」對應既有篩選（既有篩選值以實際程式為準）。清單：可領取的排最前，右邊「領取」（強調色）呼叫既有領取；其餘一行一個「名稱」＋小字進度「3 / 10」或「已完成」。稱號管理入口保留為最下面一列安靜文字。
- 從夥伴頁進來的返回回夥伴頁（夥伴輪已做的行為維持）。

## 升版與登記

每個部分一個 commit、一個版本：A = V3.22.0（`questnote-preview-cache-v3220-lite-expedition`）、B = V3.23.0（`…-v3230-lite-more`）、C = V3.24.0（`…-v3240-lite-workshop`）。`src/version.js`、`service-worker.js`（檔頭、`CACHE_NAME`、precache 加新檔）、`src/uiSourceParts.js`、`docs/feature-map.md`。

不准碰：任何 service 的寫入邏輯、存檔格式、`data/`、`content/`、`assets/`、`backend/`、`scripts/`、`.githooks/`、lint 設定、`devtools/subtraction-concept/`、`data/global-mailbox.json`。

## 驗證（每個部分）

- `npm run lint`、`npm test` 通過。
- 單元測試（`devtools/lite-home.test.mjs`）：新純函式（排序、狀態詞、進度文字、可否按下）；原始碼層：新 CSS 都在 `body[data-lite-home="on"]` 底下、新模組不 import `ui.js`、不 import 任何 service 的寫入函式。
- 瀏覽器測試（`devtools/lite-home-browser-test.mjs`，截圖到既有 evidence 目錄，只用隔離測試資料）：
  - A：`expedition-dark/light/320.png`；點地區開出既有派遣視窗並實際派遣一次、能量減少、頂端出現進行中那一行；把時間推到回來後「領取」可按、領取後獎勵入帳；展開「更多探險」看得到營地（`expedition-more.png`）。
  - B：`more-lite-groups.png`、`settings-dark/light.png`、`settings-advanced.png`；更多頁沒有 emoji 與紅點、成就工坊列不可見；設定第一層四區可見、進階收合時其他區不可見；在第一層改字體大小確實生效；展開進階後切易讀模式，畫面回原樣。
  - C：`workshop-dark/light.png`、`achievements-dark/light.png`；材料夠時製作一次、材料數字減少；有可領成就時領取一次、獎勵入帳、該列離開可領區。
  - 每個部分：停在該頁時切換開關兩個方向都正確；關掉開關後恢復原樣；沒有橫向捲動；console 沒有錯誤。
- 另跑相關既有瀏覽器測試（`--only expedition`、`--only workshop`、`--only achievement`、`--only settings`、`--only senior`，名稱以實際檔名為準）確認沒被影響。

## 不在這一輪

派遣視窗、探險報告、製作與送禮結果畫面、成就詳情的外觀；冒險手冊、每週回顧、信箱、教學、回報、分享各子頁本身的外觀；瀏覽器返回鍵；正式版上線。
