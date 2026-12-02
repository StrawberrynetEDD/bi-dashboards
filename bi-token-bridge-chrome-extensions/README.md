# EDD BI Token Bridge

兩個功能：

1. **擷取 Power BI access token** — 交給本機 Dashboard 呼叫 REST API
2. **自動取 Excel 並填入 Dashboard** — 取代手動「Export → 下載 → 拖檔案」

實測環境：Chrome for Testing 158.0.8127.88，真實 `file://` 頁面，24,598 筆產品資料。

---

## 現況：已完成

你 `C:\Users\Nouris\Downloads\Supply_Demand_Dashboard_V65.html` 已內嵌腳本（有備份
`Supply_Demand_Dashboard_V65.backup.html`）。

在「2. 載入產品庫存」框下面多了一個綠色按鈕：

> **⬇ 自動從 Power BI 載入產品庫存**

按下 → 約 50 秒 → `✓ 已載入 24,598 筆產品資料`，`Product List.xlsx` 自動填入該欄位。

---

## 為什麼不能照原本的想法做

| 原本的構想 | 實測結果 | 改用的做法 |
|---|---|---|
| cookie 記住 token | **Chrome 對 `file://` 完全不支援 cookie**（實測 `cookieWorks: false`） | `localStorage`（實測 `localStorageWorks: true`） |
| `file://` 頁面直接 fetch API | `Origin: null` 一定被 CORS 攔 | extension service worker 代發 |
| 用 MV3 `webRequest` 攔 `Authorization` | **Chrome 明文排除這個 header**，`extraHeaders` 也拿不到 | 在頁面 context patch `fetch` / `XHR` |
| 官方 REST API 匯出 xlsx | `ExportTo` 的 XLSX **只支援 paginated report + Premium/Fabric 容量** | 走 UI 自己用的 `/export/xlsx` 端點 |

---

## 架構

```
┌──────────────────────────┐        ┌─────────────────────────────┐
│ app.powerbi.com          │        │ extension                   │
│                          │        │                             │
│  inject-main.js (MAIN)   │        │  background.js (SW)         │
│   ├ patch fetch ─────────┼──┐     │   ├ JWT 解析 exp/tid/upn    │
│   ├ patch XHR ───────────┼──┤     │   ├ 實測 api.powerbi.com    │
│   └ 掃 localStorage/IDB ─┘  │     │   ├ /export/xlsx 匯出       │
│                              │     │   └ 推 token 給 Dashboard   │
│  powerbi-bridge.js           │     │                             │
│   └ postMessage ─────────────┼────►│                             │
└──────────────────────────┘        └──────────────┬──────────────┘
                                                   │
┌──────────────────────────┐                       │
│ Dashboard (file://)      │                       │
│                          │                       │
│  dashboard-main.js       │                       │
│   └ window.PBITokenBridge┼───────────────────────┤
│                          │                       │
│  dashboard-bridge.js     │                       │
│   └ 轉發 chrome.runtime ─┼───────────────────────┘
└──────────────────────────┘
```

---

## 安裝（只做一次）

1. `chrome://extensions` → 開右上「開發人員模式」
2. 「載入未封裝項目」→ 選
   `C:\Projects\EDD\Projects\ChromeAddons\pbi-token-bridge`
3. ⚠️ **在 extension 詳情頁開「允許存取檔案網址」**
   不開的話，`file://` 頁面拿不到 `PBITokenBridge`（實測會是 `undefined`）

---

## 使用

1. 開你平時用的 dashboard（雙擊 `Supply_Demand_Dashboard_V65.html`）
2. 按「⬇ 自動從 Power BI 載入產品庫存」
3. 等約 50 秒

如果 token 過期（約 1 小時），會提示登入：去 Power BI 分頁動一下（開 report、換頁），
extension 會自動抓新的。

---

## 效能實測

| 階段 | 耗時 |
|---|---|
| Power BI 伺服器端匯出 24k 筆 | **~39 秒** |
| base64 傳遞（19MB，SW→頁面） | ~1 秒 |
| `atob` + 陣列轉換 | ~0.5 秒 |
| SheetJS 解析 | ~1.5 秒 |
| **合計** | **~42–55 秒** |

瓶頸是 Power BI 自己的報表運算，無法優化。

先前偶爾見到 100 秒，原因是用到過期 token → 觸發多 host 重試。現在 401 會立即停止，不再空轉。

---

## API

### Dashboard 端（`window`）

```js
// Token
await getPbiToken()                    // string | null
window.PBI_TOKEN                       // 目前 token
await PBITokenBridge.getStatus()

// API（經 extension 代理，繞過 CORS）
await pbiApi('/v1.0/myorg/groups')

// 匯出
await fetchProductList()               // => [{ 'Product ID': '7589', ... }, ...]
await autoLoadProductList({ onProgress })  // 一鍵填入 dashboard
```

### `/export/xlsx` payload

已存為內建 preset：`presets/product-list.json`

- 147 欄，涵蓋 dashboard 全部需要的欄位
- `Product ID` / `庫存` / `Cost (HKD)` / `品牌` / `尺寸` / `Blocked Country` 全部對得上
- filter 已寫死在 payload：`VirtualProdId not contains 'Virtual ID'`、`ProdPubToInternet = 1`、`MartProduct = No`

要換 payload：popup → 或叫 `PBITokenBridge.saveExportPayload(name, payload)`。

---

## 安全取態

- Token 只在 `chrome.storage.local` 與頁面 `localStorage`，**不送任何第三方**
- 不驗 JWT 簽名（不需要——token 由 Microsoft 簽，我們只讀 claims）
- 非 Power BI 資源的 token（Graph / SharePoint / Teams）直接拒絕
- 已用過的 token 不重複回報、不重複驗證
- 現有 token 仍可用時不會被較差的新 token 蓋掉；但手動貼上以使用者為準

---

## 測試

```powershell
cd C:\Projects\EDD\Projects\ChromeAddons\pbi-token-bridge
node --test test/jwt.test.mjs test/token-policy.test.mjs test/exporter.test.mjs
```

31 個測試：JWT 解碼（中文、無 padding、畸形輸入）、aud 判斷、到期判斷、
token 接受政策、payload 正規化、host 處理。

### 實機驗證

正式版 Chrome 137+ 已封鎖 `--load-extension`，自動化要用 Chrome for Testing：

```powershell
npx --yes @puppeteer/browsers install chrome@stable --path $env:TEMP\cft

python -m http.server 8899   # 在專案根目錄

& "$env:TEMP\cft\chrome\win64-*\chrome-win64\chrome.exe" `
  --user-data-dir="$env:TEMP\pbi-t" `
  --load-extension="." --disable-extensions-except="." `
  --remote-debugging-port=9260 `
  "file:///C:/Users/Nouris/Downloads/Supply_Demand_Dashboard_V65.html"

python test\verify-real-file.py 9260   # 完整流程
python test\export-probe.py test\payload-productlist.json   # 只測匯出
```

實測結果：

| 項目 | 結果 |
|---|---|
| `file://` 下 `cookieWorks` | ❌ false（證實不能用 cookie） |
| `file://` 下 `localStorageWorks` | ✅ true |
| `PBITokenBridge` 注入 | ✅ 8 個方法 |
| fetch / XHR / storage 三路擷取 token | ✅ 全中 |
| `POST /export/xlsx` | ✅ 200，14.1 MB |
| 匯出列數 | ✅ 24,598 筆 × 147 欄 |
| 自動填入「產品庫存」 | ✅ `invFile.name === 'Product List.xlsx'` |
| API 代理（無 CORS） | ✅ 假 token 收 403（不是 CORS 攔） |
| 過期 token 拒絕 | ✅ |

---

## 已知限制

- **非官方做法**。`/export/xlsx` 是 Power BI 網頁介面自己用的端點，不是公開 API。
  Power BI 改版可能失效。失效時仍可用手動貼 token + 手動匯出。
- **約 50 秒**，大部分是 Power BI 伺服器端運算，無法避免。
- **token 約 1 小時到期**，過期要回 Power BI 分頁動一下。
- **payload 綁定 report / visual**。改 filter 或加減欄位就要重新錄一次。
- 只在 Chrome 測試過。Edge 同為 Chromium 理論上通用。
- 目前只做了 **Product List**（產品庫存）。銷售記錄、PQ Report 需要各自的 payload。

---

## 下一步

| 要做 | 需要 |
|---|---|
| 銷售記錄自動載入 | 錄 `Retail Performance` 那份 report 的 export payload |
| PQ Report 自動載入 | 同上，但那個 workspace (`5966f816`) 目前回 401，需先確認權限 |
| token 自動續期 | 加 Entra App 註冊 + PKCE（`background.js` 已預留 message 路由） |

---

## 檔案

```
manifest.json                 MV3 設定
presets/product-list.json     內建 payload（147 欄）

src/
  jwt.js                      JWT 解碼（單元測試覆蓋）
  exporter.js                 /export/xlsx 邏輯（單元測試覆蓋）
  inject-main.js              MAIN：patch fetch/XHR、掃 storage/IDB
  powerbi-bridge.js           ISOLATED：轉 token 給 background
  background.js               SW：驗證、儲存、匯出、路由
  dashboard-main.js           MAIN：window.PBITokenBridge
  dashboard-bridge.js         ISOLATED：轉發 + 攔 PowerBI 連結
  popup.html / popup.js       面板

snippet/
  pbi-bridge-snippet.js       核心（getPbiToken / pbiApi / autoLoadProductList）
  pbi-auto-load.js            綠色按鈕

test/
  jwt.test.mjs                9 個測試
  token-policy.test.mjs       9 個測試
  exporter.test.mjs           13 個測試
  payload-productlist.json    真實 payload（42 KB）
  export-probe.py             測匯出端點
  verify-real-file.py         file:// 完整流程驗證
  bench-*.py                  效能量測
```
