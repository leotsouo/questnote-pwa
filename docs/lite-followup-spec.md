# 減法版後續：教學指向、舊頁狀態、子頁外觀

接續 [lite-rest-spec.md](lite-rest-spec.md)。減法版只在 `isLiteHomeActive()` 為真時生效（`body[data-lite-home="on"]`），關掉後一切要跟原本一樣。沿用前幾輪的做法：純函式放 `src/liteHomeCore.js`，樣式一律寫在 `body[data-lite-home="on"]` 底下，畫面模組不 import `src/ui.js`，不改任何 service 的寫入邏輯與存檔格式。

## A. 修正（V3.25.0，`questnote-preview-cache-v3250-lite-lessons`）

### A1. 教學課程在減法版下框到看不見的元素

- 現況：`src/onboardingLessons.js` 每一課有 `selector`，`src/onboardingController.js` 的 `targetForStep()` 用它找要框的元素。減法版把舊畫面的內容用 CSS 藏起來（例：`#expedition-areas`、`#workshop-content`、`#collection-filters`、`#twilight-home`），框會落在沒有版面的元素上。
- 要改成：減法版開著、而且找到的元素沒有版面（`getClientRects().length === 0`）時，改框減法版裡對應的元素；沒有對應時框目前畫面的減法版容器（`#lite-home`、`#lite-partner`、`#lite-collection`、`#lite-gacha`、`#lite-expedition`、`#lite-workshop`、`#lite-achievements`，實際 id 以程式為準）。對應表做成 `src/liteHomeCore.js` 的純函式（輸入舊 selector 與畫面名稱，輸出減法版 selector 清單），由 `connect…()` 或直接 import core 使用；`onboardingController.js` 不 import `src/ui/` 的模組以外的新東西時照周圍寫法。
- 課程的 `target.tab: 'materials'`（工坊材料課）：減法版沒有材料分頁，這一課框整個減法版工坊清單即可，不要讓減法版與課程互相搶分頁造成來回重繪。
- 減法版關著時行為一個字都不變。引導式開場教學（`guided*`）會自動退出減法版，不在範圍。
- 完成的定義：減法版開著時，每一課（`onboardingLessons.js` 的全部課程）定位後，被框的元素都有版面且在目前畫面內。

### A2. 看過減法版工坊或成就後，關掉減法版，舊頁停在別的分頁或篩選

- 現況：`src/ui/liteWorkshopView.js` 會把舊分頁從「材料」推到「製作」；`src/ui/liteAchievementsView.js` 會重設舊篩選。關掉減法版後舊頁留在被改過的狀態。
- 要改成：減法版第一次改動舊分頁／篩選之前記下原值；減法版關掉時（既有的 `MutationObserver`，不論當下在哪個畫面）還原成記下的值並清掉記錄。用既有的處理函式或 setter 還原，不直接改別的模組的內部變數。
- 完成的定義：舊工坊停在「材料」→ 開減法版 → 進工坊、切到送禮 → 關減法版 → 舊工坊是「材料」。成就篩選同理（先選一個非預設篩選）。

## B. 子頁外觀（V3.26.0，`questnote-preview-cache-v3260-lite-subpages`）

只換外觀，不改結構、文字、流程，不加不減功能。新樣式檔 `src/lite-subpages.css`（要登記進 `index.html`、`service-worker.js` precache 與相關清單測試），全部選擇器以 `body[data-lite-home="on"]` 開頭。

範圍（減法版開著時能走到的每一個）：
1. 派遣視窗（`#expedition-dispatch-modal`）
2. 探險報告／領取結果畫面
3. 冒險手冊（`#view-handbook`）
4. 每週回顧（`#view-weekly-review`）
5. 信箱（從更多頁進去的畫面或視窗）
6. 使用教學（`#view-guide`）
7. 意見與問題回報（`#view-feedback`）
8. 分享（`#view-share`）
9. 習慣（`#view-habits`）與通用視窗（`#modal-overlay`、確認視窗）：若目前在減法版下仍是舊外觀，一併處理；已經是減法版外觀就不動。

外觀規則（「燈下的一頁」，顏色變數沿用 `src/lite-home.css` 已定義的，不新增色碼）：
- 沒有卡片外框、陰影、漸層；用字級、字重、留白與細分隔線分組。
- 強調色只給「現在可以按的主要動作」與「已啟用」的狀態；其餘按鈕是安靜的文字或細框。
- 裝飾用的 emoji 圖示隱藏；帶資訊的圖（寵物圖、地區插畫、道具圖）保留。
- 點擊目標 ≥ 44px；文字對比達 WCAG AA；深色與淺色都要對；320px 寬不橫向捲動。
- 尊重 `prefers-reduced-motion`；不出聲音。
- 表單欄位（回報）要看得出是欄位：細框或底線＋清楚的 focus 樣式。

完成的定義：上面每個畫面在減法版深色與淺色各一張截圖，看不到舊的卡片底色、外框、陰影；關掉減法版後各畫面與改動前逐像素相同的風險由「所有選擇器都有前綴」的原始碼測試把關。

## 驗證

- 單檔：`node --test --test-concurrency=1 devtools/lite-home.test.mjs`；`npm run lint`。
- 瀏覽器：`npm run verify:browser -- --only lite-home`（隔離測試資料，截圖到既有 evidence 目錄）。
- 完整 `npm run check` 由指揮者在推送時跑。

## 不在這一輪

子頁的結構簡化、瀏覽器返回鍵、iPhone 真機、正式版上線。

## 驗收結論（2026-11-30）

- 使用者在結論頁十項都選「可以」：派遣視窗、探險報告、信箱、確認視窗（危險動作用粗框粗字、不用紅色）、冒險手冊、每週回顧、使用教學、回報、分享、習慣。
- 驗收時的數字：`npm run check` 628 項測試通過；減法版瀏覽器測試通過（含 4 課共 15 步的教學定位）；預覽站 3.26.0（3071baf）889 個檔案讀回相符。
- 沒驗到：其他畫面的回歸瀏覽器測試、完整 `verify:browser`、iPhone 真機。
- 留到之後：寵物詳情、覺醒讀本、賭場、每日祝福、習慣表單等其他視窗在減法版下仍是舊外觀；正在送禮的瞬間關掉減法版，舊工坊分頁可能不會還原。
