# 減法原型（subtraction concept）

QuestNote 的「少一點」介面原型，只拿來比較與討論，不會上線，也不是 App 的一部分。
首頁只留今天要做的事、一個加任務的輸入框和兩個分頁（今天、夥伴）；召喚、圖鑑、探險、工坊、成就、設定都收進「夥伴」。

## 它不會動到存檔

所有操作只存在頁面記憶體，重新整理就回到起點。不寫入 IndexedDB、不送網路請求、不出聲。
`?demo=1` 一律用 `demo-save.json` 的示範資料；不加的話，會唯讀地讀這台裝置的存檔（沒有就退回示範資料）。
「現在」那一側沿用 `../award-concept/current.html`，它擋掉所有會寫入的操作，所以比較頁整個都是唯讀。

## 怎麼開

在專案根目錄用 Node 24：

```powershell
node devtools/ui-polish-server.mjs 8936
```

- 原型：<http://127.0.0.1:8936/devtools/subtraction-concept/concept.html?demo=1>
- 比較頁（現在／減法版／並排，附點擊、字數、秒數計數，「重來」會一起歸零）：<http://127.0.0.1:8936/devtools/subtraction-concept/index.html>

伺服器不會自動補 `index.html`，要把檔名寫完整。用完請關掉。

## 重新拍畫面與量數字

```powershell
node devtools/subtraction-concept/capture.mjs [--only before|after] [--out <資料夾>]
```

用無頭 Edge（靜音）在隔離的測試來源上，先拍現在的 App（`before`），再拍原型（`after`），手機尺寸 390×844。
輸出在 `.dev-backups/evidence/<日期>/subtraction/`：`before/*.png`、`after/*.png` 與 `metrics.json`（各項數字與限制說明寫在每組的 `notes`）。

## 檔案

- `concept.html`、`concept.css`、`concept.js`：外殼、樣式、路由與「今天」畫面
- `screens.js`：夥伴與設定的各個畫面
- `quickAdd.js`：加任務輸入的解析（「明天…」）
- `demo-save.json`：示範資料，capture 也用它預填真的 App
- `index.html`、`study.js`、`study.css`：比較頁
- `capture.mjs`：截圖與數字
- 測試：`devtools/subtraction-concept.test.mjs`
