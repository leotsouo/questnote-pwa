# 信任待辦

排序：這類錯多常發生 × 漏掉的代價 ÷ 成本。2026-11-21 第一輪做完原第 1–8 項（第 8 項部分）。

## 等使用者決定（不是 agent 能自己定的）

- **暮光主題頂部 safe-area 是米色不是夜色。** `twilight-safe-area-browser-test` 因此失敗，`npm run verify:browser` 目前 23/24。`index.html` 用 `black-translucent`（白色狀態列文字）。要恢復深色填色，或確認刻意拿掉並改寫測試；對比只能真機確認。
- **V3.17.2 刪掉的兩段未使用程式可能是沒做完的功能：** 遭遇演出中途切換「減少動態」直接跳到結果（`finishPresentation`，舊原型 `devtools/companion-app-identity.js` 有接）；冒險手冊顯示「下一里程碑 %」（`nextMilestonePercent` 已算出但沒顯示）。
- **已覺醒的夥伴在圖鑑格子仍顯示初遇圖**（V3.5.20 起），是否刻意。

## 1. 健康檢查剩下的沉默區塊
- 固定字元視窗已在 2026-12-03 清完。剩下：V2.5.0、V2.6.0、V2.6.1、V2.7.0 四個 CSS 區塊標記找不到（標題可能是亂碼），所以它們後面的淺底白字檢查沒有執行；「任務完成 fallback toast 可能已變更」也還在報，未查。
- **完成：** 四個區塊改用 `cssBlockStart`，啟用後報出的真問題另外修。

## 2. 瀏覽器驗證穩定到可以當關卡
- **哪類錯：** 不穩定的測試讓人學會忽略紅燈。已見三次偶發：`senior-mode`（機器忙時選單被重繪關掉，已修）、`daily-encounter`（等 service worker 逾時一次）、`layout-tour`（mailbox 點擊逾時一次，原因未明）。
- **哪一層：** 第 3 層。
- **完成：** `npm run verify:browser` 連續 5 次結果相同；之後才考慮放進 CI（ubuntu runner 有 Edge）或 pre-push。

## 3. 溢出巡覽剩下的盲點
- 2026-12-03 已加易讀模式一格、左緣、元件內部橫向捲動。剩下：易讀模式只有 default 主題／320px／特大字；純文字溢出只報整頁捲動，不報元素名。

## 4. 沒有瀏覽器測試的畫面
- 功能地圖標「未確認」：寵物詳情、看原圖、更多頁、分享頁。溢出巡覽已走過版面，但沒有行為測試。

## 之後

5. **`innerHTML` 一律經過跳脫：** 2026-12-03 盤點 `src/` 約 144 處（裝飾場景檔只看 grep 那一行），沒找到未跳脫的使用者輸入；數字與 enum 欄位靠 `src/backupSchema.js` 擋。剩下：加一條 lint 或測試，禁止單引號屬性內插（`escapeHtml` 不跳脫 `'`）。
6. **型別檢查核心邏輯**：`// @ts-check` + JSDoc 先上 service 層（存檔、抽卡交易、羈絆）。成本高。
7. **`ios/` Swift**：SwiftLint 與 Widget 測試跑在 `ios.yml`。
8. **`data/global-mailbox.json` 手改防護**：CI 檢查該檔變更只來自巡查。
11. **拆 `src/healthCheckService.js`（約 4,000 行）**：只有在它造成實際錯誤時才做。
