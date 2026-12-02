# bi-dashboards

Strawberrynet EDD 本機 HTML 儀表板與 **EDD BI Token Bridge** Chrome 擴充功能，用於從 Power BI 自動匯出 Excel 並在本機瀏覽器解析（資料不離機）。

## 專案結構

| 路徑 | 說明 |
|------|------|
| [`sales_performance_dashboard.html`](sales_performance_dashboard.html) | **各平台業績儀表板**：匯入 Retail / EDD 銷售明細，依 BU、平台 Group、年度月份分析 YoY、目標達成、電郵草稿等 |
| [`supply_demand_dashboard.html`](supply_demand_dashboard.html) | **產品供需分析儀表板**：銷售 + 產品庫存 + PQ 在途，運算滯銷、缺口、熱銷 TOP 等 |
| [`bi-token-bridge-chrome-extensions/`](bi-token-bridge-chrome-extensions/) | Chrome MV3 擴充：**EDD BI Token Bridge**（擷取 token、代理 `/export/xlsx`、內建 export preset） |

## 使用方式

### 1. 安裝擴充功能

1. 開啟 `chrome://extensions` → 開發人員模式
2. 「載入未封裝項目」→ 選 `bi-token-bridge-chrome-extensions`
3. 詳情頁開啟 **允許存取檔案網址**
4. 曾在 `app.powerbi.com` 登入過（extension 會在背景捕捉 access token）

### 2. 開啟儀表板

用 Chrome 直接開啟本機 HTML（`file://`）即可。

### 供應需求儀表板 (`supply_demand_dashboard.html`)

- 標題下方 **⚡ 一鍵從 Power BI 載入三表並分析**（銷售 / 產品庫存 / PQ，PQ 無權限時自動略過）
- 仍支援手動拖曳 Excel 上傳

### 業績儀表板 (`sales_performance_dashboard.html`)

- 空白頁的 **自動載入（Power BI）** 區塊：
  - 選 **資料起日**、**資料迄日時間**
  - 按 **⚡ 從 Power BI 載入銷售資料**
- 會依日期調整 preset 內 **Year** 篩選，並在匯入前再按年月過濾列
- 預設：去年 1/1 ～ 昨日 23:59

## Power BI 匯出說明（技術）

官方 REST `ExportTo` 不支援一般報表的 xlsx；本專案使用 Power BI 網頁 UI 的內部端點：

`POST https://wabi-east-asia-a-primary-redirect.analysis.windows.net/export/xlsx`

查詢 body 為內建 preset（見 `bi-token-bridge-chrome-extensions/presets/`）：

| Preset | 用途 |
|--------|------|
| `sales-records` | EDD / Cosmetify 銷售明細（業績板、供需板銷售欄） |
| `product-list` | 產品庫存（供需板） |
| `pq-report` | 採購在途 PQ（供需板） |

更新篩選條件時，可在 Power BI 對應視覺「Export data → Excel」於 DevTools 複製 request payload，覆寫對應 JSON。

## 開發與測試

```bash
cd bi-token-bridge-chrome-extensions
npm test
```

部分 Python 腳本在 `bi-token-bridge-chrome-extensions/test/` 供端對端探測（需本機 Chrome token）。

## 分支

- 預設開發分支：`dev`
- 遠端：`https://github.com/StrawberrynetEDD/bi-dashboards.git`

## 安全與隱私

- 儀表板為純前端；Excel 僅在瀏覽器記憶體與 `localStorage` 處理
- Token 存於 extension `chrome.storage` 與儀表板 `localStorage`，請勿在未授權環境分享已匯入資料的「匯出分享網頁」