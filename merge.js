const fs = require('fs');
const path = require('path');
const dir = __dirname;

const sales = fs.readFileSync(path.join(dir, 'sales_performance_dashboard.html'), 'utf8');
const supply = fs.readFileSync(path.join(dir, 'supply_demand_dashboard.html'), 'utf8');

function assert(cond, msg) { if (!cond) { console.error('ABORT: ' + msg); process.exit(1); } }

/* ============ 1. Build merged <head> ============ */
const mergedHead = `<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>EDD 商業智能儀表板</title>
  <!-- Tailwind CSS -->
  <script src="https://cdn.tailwindcss.com"></script>
  <!-- Google Fonts: Inter & Noto Sans TC -->
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Noto+Sans+TC:wght@400;500;700&display=swap" rel="stylesheet">
  <!-- SheetJS (XLSX) 用於本地解析 Excel 檔案 -->
  <script src="https://cdn.sheetjs.com/xlsx-0.20.2/package/dist/xlsx.full.min.js"></script>
  <!-- Chart.js 用於互動式趨勢圖表 -->
  <script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.3/dist/chart.umd.min.js"></script>
  <!-- Vue 3 -->
  <script src="https://unpkg.com/vue@3/dist/vue.global.js"></script>

  <script>
    tailwind.config = {
      theme: {
        extend: {
          fontFamily: {
            sans: ['Inter', 'Noto Sans TC', 'Microsoft JhengHei', 'sans-serif'],
          },
          colors: {
            brand: {
              50: '#eff6ff',
              100: '#dbeafe',
              500: '#3b82f6',
              600: '#2563eb',
              700: '#1d4ed8',
              900: '#1e3a8a',
            }
          }
        }
      }
    };
  </script>

  <style>
    body {
      background-color: #f8fafc;
      color: #0f172a;
      font-feature-settings: "tnum" on, "lnum" on;
    }
    ::-webkit-scrollbar {
      width: 6px;
      height: 6px;
    }
    ::-webkit-scrollbar-track {
      background: #f1f5f9;
    }
    ::-webkit-scrollbar-thumb {
      background: #cbd5e1;
      border-radius: 9999px;
    }
    ::-webkit-scrollbar-thumb:hover {
      background: #94a3b8;
    }
    .drop-active {
      border-color: #2563eb !important;
      background-color: #eff6ff !important;
    }

    /* ===== 供需分析儀表板專用樣式（作用域限定於 #view-supply） ===== */
    #view-supply { background: #f3f4f6; }
    #view-supply .drop-zone { border: 2px dashed #9ca3af; transition: all 0.3s; cursor: pointer; }
    #view-supply .drop-zone:hover, #view-supply .drop-zone.dragover { border-color: #3b82f6; background-color: #eff6ff; }
    #view-supply .wrap-text { white-space: normal; word-break: break-word; }
    #view-supply .col-id { width: 100px; min-width: 80px; }
    #view-supply .col-brand { width: 150px; min-width: 120px; }
    #view-supply .col-name { min-width: 200px; max-width: 300px; }
    #view-supply .col-platform { width: 180px; min-width: 150px; }
    #view-supply .col-num { width: 90px; min-width: 80px; }
    #view-supply .col-cost { width: 110px; min-width: 90px; }
    #view-supply .compact-th { padding: 0.5rem 0.5rem; font-size: 0.75rem; cursor: pointer; user-select: none; position: relative;}
    #view-supply .compact-td { padding: 0.5rem 0.5rem; }
    #view-supply th.sortable:hover { background-color: #f3f4f6; }
    #view-supply .sort-icon { display: inline-block; width: 0; height: 0; border-left: 4px solid transparent; border-right: 4px solid transparent; margin-left: 4px; vertical-align: middle;}
    #view-supply .sort-asc { border-bottom: 4px solid #4b5563; border-top: none; }
    #view-supply .sort-desc { border-top: 4px solid #4b5563; border-bottom: none; }
    #view-supply .sort-none { border-top: 4px solid #d1d5db; border-bottom: none; }
    #view-supply .filter-dropdown { position: absolute; top: 100%; left: 0; background: white; border: 1px solid #e5e7eb; border-radius: 0.375rem; box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.1); padding: 0.5rem; z-index: 50; min-width: 180px; cursor: auto; user-select: auto;}
    #view-supply .filter-input { user-select: auto !important; cursor: text !important; }

    /* ===== 全域篩選列（兩頁共用嘅銷售資料範圍：Affiliate + 日期） ===== */
    #global-filter-bar {
      background: linear-gradient(180deg, rgba(255,255,255,.94) 0%, rgba(248,250,252,.94) 100%);
      backdrop-filter: blur(10px);
      -webkit-backdrop-filter: blur(10px);
      border-bottom: 1px solid #e2e8f0;
      box-shadow: 0 4px 12px -2px rgba(15,23,42,.06);
    }
    #global-filter-bar .gf-label {
      font-size: 10px; font-weight: 800; letter-spacing: .06em; text-transform: uppercase;
      color: #94a3b8; margin-bottom: 3px;
    }
    #global-filter-bar .gf-input {
      height: 36px; border-radius: 10px; border: 1px solid #cbd5e1; background: #fff;
      padding: 0 11px; font-size: 12.5px; color: #0f172a; outline: none;
      transition: border-color .15s ease, box-shadow .15s ease;
    }
    #global-filter-bar .gf-input:hover { border-color: #94a3b8; }
    #global-filter-bar .gf-input:focus { border-color: #2563eb; box-shadow: 0 0 0 3px rgba(37,99,235,.14); }
    #pbi-affiliate-panel label:hover { background: #f1f5f9; }

    /* 篩選列係 fixed（top-16 ≈ 64px，列本身約 75px 高 → bottom ≈ 139px），
       所以兩頁內容都要額外向下推避開佢 */
    #view-sales > main { padding-top: 9.5rem !important; } /* 152px：header 64 + 篩選列 75 + 緩衝 */

    /* ===== 供頁全視窗布局 =====
       供頁係一個 h-screen overflow-hidden 嘅 app（sidebar 撐滿 + 主區內部捲動）。
       要啱啱好填滿 header + 篩選列以下嘅空間，高度鏈先唔會斷。 */
    #view-supply {
      margin-top: 8.75rem;                 /* 避開 header 64px + 篩選列 75px ≈ 139px */
      height: calc(100vh - 8.75rem);       /* 填滿淨低嘅視窗高度 */
      overflow: hidden;                    /* 捲動交俾供頁主區內部處理 */
      flex: none;                          /* 唔好俾 body 嘅 flex layout 改變佢高度 */
    }
    /* 供頁係全視窗 app：版本頁腳喺業績頁（長捲動頁）先顯示，供頁收埋，免得頁面多一截 */
    #view-supply:not(.hidden) ~ #bi-version-footer { display: none; }
  </style>
</head>`;

/* ============ 2. Extract sales body pieces ============ */
// header (whole <header>..</header>)
let m = sales.match(/<header[\s\S]*?<\/header>/);
assert(m, 'sales header not found');
const salesHeader = m[0];

// from <main to just before <script id="embedded-dashboard-data"
const mainStart = sales.indexOf('<main');
assert(mainStart >= 0, 'sales <main> not found');
const embedTag = '<script id="embedded-dashboard-data" type="application/json">null</script>';
const embedIdx = sales.indexOf(embedTag);
assert(embedIdx > mainStart, 'sales embedded tag not found');
let salesBody = sales.substring(mainStart, embedIdx);

// sales app JS: from first <script> after embedded tag to just before PBI_TOKEN_BRIDGE_START
const bridgeStartIdx = sales.indexOf('<!-- PBI_TOKEN_BRIDGE_START -->');
assert(bridgeStartIdx > embedIdx, 'bridge start not found');
let salesAppJs = sales.substring(embedIdx + embedTag.length, bridgeStartIdx);
// strip the wrapping <script> ... </script>
m = salesAppJs.match(/<script>([\s\S]*?)<\/script>\s*$/);
assert(m, 'sales app JS not found');
salesAppJs = m[1];

/* ============ 3. Extract supply pieces ============ */
// app markup: from <div id="app" to just before the __ORIGINAL_TEMPLATE__ script
const appIdx = supply.indexOf('<div id="app"');
assert(appIdx >= 0, 'supply #app not found');
const origTplIdx = supply.indexOf('window.__ORIGINAL_TEMPLATE__');
assert(origTplIdx > appIdx, '__ORIGINAL_TEMPLATE__ not found');
// find the <script> that contains it (go back to the <script> before origTplIdx)
let tplScriptOpen = supply.lastIndexOf('<script>', origTplIdx);
assert(tplScriptOpen > appIdx, 'template script open not found');
let appMarkup = supply.substring(appIdx, tplScriptOpen);

// supply JS: from the createApp script to just before PBI_TOKEN_BRIDGE_START
const sBridgeStart = supply.indexOf('<!-- PBI_TOKEN_BRIDGE_START -->');
assert(sBridgeStart > origTplIdx, 'supply bridge start not found');
// find the createApp <script>
const createAppIdx = supply.indexOf('const { createApp');
assert(createAppIdx > origTplIdx, 'createApp not found');
let createAppOpen = supply.lastIndexOf('<script>', createAppIdx);
assert(createAppOpen > tplScriptOpen, 'createApp script open not found');
let supplyAppJs = supply.substring(createAppOpen, sBridgeStart);
m = supplyAppJs.match(/<script>([\s\S]*?)<\/script>\s*$/);
assert(m, 'supply app JS not found');
supplyAppJs = m[1];

/* ============ 4. Read the 4 snippet files ============ */
const snip = (name) => fs.readFileSync(path.join(dir, 'bi-token-bridge-chrome-extensions', 'snippet', name), 'utf8');
const snipBridge = snip('pbi-bridge-snippet.js');
const snipLoading = snip('pbi-loading.js');
const snipAutoLoad = snip('pbi-auto-load.js');
const snipSalesAuto = snip('pbi-sales-performance-autoload.js');

/* ============ 5. Patch sales JS & HTML ============ */
// 5a. rename embedded-dashboard-data -> embedded-dashboard-data-sale (HTML tag + 2 JS refs)
assert(salesBody.includes('embedded-dashboard-data') === false, 'salesBody unexpectedly contains embedded tag'); // it's after embedIdx
salesAppJs = salesAppJs.split("getElementById('embedded-dashboard-data')").join("getElementById('embedded-dashboard-data-sale')");
salesAppJs = salesAppJs.split("querySelector('#embedded-dashboard-data')").join("querySelector('#embedded-dashboard-data-sale')");
// note: the literal tag id in embedTag we handle at assembly

// 5b. scope tab switching to sales view
salesAppJs = salesAppJs.replace(/document\.querySelectorAll\('\.tab-btn'\)/g, "document.querySelectorAll('#view-sales .tab-btn')");
salesAppJs = salesAppJs.replace(/document\.querySelectorAll\('\.tab-panel'\)/g, "document.querySelectorAll('#view-sales .tab-panel')");

// 5c. export share -> build sale-only document
const oldExportRegex = /function exportStandaloneShareHTML\(\) \{[\s\S]*?\n    \}/;
const oldExport = salesAppJs.match(oldExportRegex);
assert(oldExport, 'exportStandaloneShareHTML not found');
const newExport = `function exportStandaloneShareHTML() {
      if (!state.rawRows || state.rawRows.length === 0) {
        showToast('目前尚無資料可匯出，請先匯入 Excel / CSV 檔案。', 'error');
        return;
      }

      const now = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      const exportTimestamp = \`\${now.getFullYear()}-\${pad(now.getMonth() + 1)}-\${pad(now.getDate())} \${pad(now.getHours())}:\${pad(now.getMinutes())}\`;
      const fileDateSuffix = \`\${now.getFullYear()}\${pad(now.getMonth() + 1)}\${pad(now.getDate())}\`;

      const payload = {
        fileName: state.fileName || '已分享業績資料',
        savedAt: state.savedAt || exportTimestamp,
        platformCatalog: state.platformCatalog,
        targets: state.targets,
        platformTargets: state.platformTargets,
        selectedBU: state.selectedBU,
        selectedGroup: state.selectedGroup,
        selectedYear: state.selectedYear,
        selectedMonth: state.selectedMonth,
        compactData: packRowsToCompact(state.rawRows)
      };

      const closingTagRegex = new RegExp('</' + 'script>', 'gi');
      const safeJsonStr = JSON.stringify(payload).replace(closingTagRegex, '<\\/' + 'script>');

      // 建立一個只含業績儀表板嘅獨立 HTML（唔包括供需分析）
      const docClone = document.documentElement.cloneNode(true);
      const cloneSale = docClone.querySelector('#view-sales');
      if (!cloneSale) { showToast('匯出失敗：找不到業績儀表板內容。', 'error'); return; }

      // 清走 supply view、版本頁腳、toast
      ['#view-supply', '#bi-version-footer'].forEach(sel => {
        const n = docClone.querySelector(sel);
        if (n) n.remove();
      });
      const toastClone = docClone.querySelector('#toast-container');
      if (toastClone) toastClone.innerHTML = '';

      // 還原 share 用嘅 id（獨立檔案入面 loadEmbeddedDataIfPresent 會搵呢個 id）
      const embedNode = docClone.querySelector('#embedded-dashboard-data-sale');
      if (embedNode) {
        embedNode.setAttribute('id', 'embedded-dashboard-data');
        embedNode.textContent = safeJsonStr;
      }

      // 移除供合併頁用嘅全域篩選 JS（獨立檔案唔需要）
      const mergedJs = docClone.querySelector('#merged-controller-script');
      if (mergedJs) mergedJs.remove();

      const finalHtml = '<!DOCTYPE html>\\n' + docClone.outerHTML;
      const blob = new Blob([finalHtml], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);

      const a = document.createElement('a');
      a.href = url;
      a.download = \`EDD_Dashboard_Share_\${fileDateSuffix}.html\`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      showToast(\`已成功匯出分享網頁「EDD_Dashboard_Share_\${fileDateSuffix}.html」！\`, 'success');
    }`;
salesAppJs = salesAppJs.replace(oldExportRegex, newExport);

// 5d. saveStateToLocalStorage: persist affiliate selection
const oldSave = /function saveStateToLocalStorage\(\) \{[\s\S]*?\n    \}/;
assert(oldSave.test(salesAppJs), 'saveStateToLocalStorage not found');
salesAppJs = salesAppJs.replace(oldSave, `function saveStateToLocalStorage() {
      try {
        const now = new Date();
        const pad = (n) => String(n).padStart(2, '0');
        if (state.rawRows && state.rawRows.length > 0) {
          state.savedAt = \`\${now.getFullYear()}-\${pad(now.getMonth() + 1)}-\${pad(now.getDate())} \${pad(now.getHours())}:\${pad(now.getMinutes())}:\${pad(now.getSeconds())}\`;
        }

        const payload = {
          rawRows: state.rawRows,
          platformCatalog: state.platformCatalog,
          fileName: state.fileName,
          savedAt: state.savedAt,
          targets: state.targets,
          platformTargets: state.platformTargets,
          affiliateSelection: (window.PbiAffiliateGetSelected ? window.PbiAffiliateGetSelected() : [])
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
        updateHeaderStatusText();
      } catch (err) {
        console.warn('儲存失敗：', err);
      }
    }`);

// 5e. loadStateFromLocalStorage: restore affiliate selection + notify
const oldLoad = /function loadStateFromLocalStorage\(\) \{[\s\S]*?\n    \}/;
assert(oldLoad.test(salesAppJs), 'loadStateFromLocalStorage not found');
salesAppJs = salesAppJs.replace(oldLoad, `function loadStateFromLocalStorage() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return false;
        const parsed = JSON.parse(raw);
        if (!parsed) return false;

        if (Array.isArray(parsed.platformCatalog) && parsed.platformCatalog.length > 0) {
          state.platformCatalog = parsed.platformCatalog;
        }

        if (!Array.isArray(parsed.rawRows) || parsed.rawRows.length === 0) return false;

        state.rawRows = parsed.rawRows;
        state.fileName = parsed.fileName || '已儲存資料';
        state.savedAt = parsed.savedAt || '';
        state.targets = parsed.targets || {};
        state.platformTargets = parsed.platformTargets || {};

        if (Array.isArray(parsed.affiliateSelection) && window.PbiAffiliateSetSelected) {
          window.PbiAffiliateSetSelected(parsed.affiliateSelection);
        }

        applyCatalogToRows(state.rawRows);
        initializeFiltersAndTargets();
        switchViewToDashboard();
        renderAll();
        if (window.PbiAffiliateNotify) window.PbiAffiliateNotify();
        return true;
      } catch (err) {
        console.warn('讀取失敗：', err);
        return false;
      }
    }`);

// 5f. updateHeaderStatusText -> prefix 業績
const oldHdr = /function updateHeaderStatusText\(\) \{[\s\S]*?\n    \}/;
assert(oldHdr.test(salesAppJs), 'updateHeaderStatusText not found');
salesAppJs = salesAppJs.replace(oldHdr, `function updateHeaderStatusText() {
      const statusEl = document.getElementById('header-file-status');
      const savedTimeEl = document.getElementById('header-saved-time');
      if (!state.fileName) {
        statusEl.textContent = '業績：尚未匯入資料（本地端運算，資料不離機）';
        statusEl.title = '業績：尚未匯入資料';
        if (savedTimeEl) { savedTimeEl.textContent = ''; savedTimeEl.classList.add('hidden'); }
      } else {
        statusEl.textContent = \`業績：\${state.fileName}\`;
        statusEl.title = state.savedAt ? \`業績資料來源：\${state.fileName} ｜ 最近儲存：\${state.savedAt}\` : \`業績資料來源：\${state.fileName}\`;
        if (savedTimeEl) {
          if (state.savedAt) {
            savedTimeEl.textContent = \`業績儲存：\${state.savedAt}\`;
            savedTimeEl.classList.remove('hidden');
          } else { savedTimeEl.textContent = ''; savedTimeEl.classList.add('hidden'); }
        }
      }
    }`);

// 5g. switchViewToDashboard / resetToEmptyState: notify merged controller
salesAppJs = salesAppJs.replace(
  /function switchViewToDashboard\(\) \{/,
  `function switchViewToDashboard() {
      if (window.updateSalesPill) window.updateSalesPill(true);`
);
salesAppJs = salesAppJs.replace(
  /function resetToEmptyState\(\) \{/,
  `function resetToEmptyState() {
      if (window.updateSalesPill) window.updateSalesPill(false);`
);

/* ============ 6. Patch sales HTML (header + body) ============ */
// header: title
assert(salesHeader.includes('EDD 各平台業績儀表板'), 'sales header title not found');
let patchedHeader = salesHeader.replace('EDD 各平台業績儀表板', 'EDD 商業智能儀表板');
// status default text
patchedHeader = patchedHeader.replace('尚未匯入資料（本地端運算，資料不離機）', '業績：尚未匯入資料（本地端運算，資料不離機）');

// insert view nav before file-input
const fileInputTag = '<input type="file" id="file-input" accept=".xlsx,.xls,.csv" class="hidden" />';
assert(patchedHeader.includes(fileInputTag), 'file-input tag not found in header');
const viewNav = `<!-- 目錄：切換業績 / 供需分析（資料唔會清除） -->
        <div class="inline-flex items-center rounded-xl border border-slate-200 bg-slate-100/80 p-1 text-[13px] font-bold shadow-inner" role="tablist" aria-label="儀表板目錄">
          <button type="button" id="nav-view-sales" class="nav-view-btn px-4 py-1.5 rounded-[9px] transition-all duration-200 cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5">📈 業績</button>
          <button type="button" id="nav-view-supply" class="nav-view-btn px-4 py-1.5 rounded-[9px] transition-all duration-200 cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5">📦 供需分析</button>
        </div>
        `;
patchedHeader = patchedHeader.replace(fileInputTag, viewNav + fileInputTag);

// sales body: 剝走空狀態卡入面嗰套日期 + Affiliate 控制（佢哋同上方面全域篩選列用同一批 ID，
// 唔剝會 duplicate ID）。剝走之後 snippet 會自動接管全域篩選列嘅 UI，卡上只留載入掣。
const salesFilterGridRegex = /<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">[\s\S]*?(?=\s*<button type="button" id="btn-pbi-load-sales")/;
assert(salesFilterGridRegex.test(salesBody), 'sales empty-state filter grid not found');
salesBody = salesBody.replace(salesFilterGridRegex, '');

// 卡上嘅說明文字：指去上方全域篩選列
assert(salesBody.includes('揀好 <strong>Affiliate（可多選）</strong>同日期範圍後按下按鈕，即會從 Power BI 匯出。'), 'sales intro text not found');
salesBody = salesBody.replace(
  '揀好 <strong>Affiliate（可多選）</strong>同日期範圍後按下按鈕，即會從 Power BI 匯出。',
  '請於上方<strong>「⚡ Power BI 全域篩選」</strong>列揀好 Affiliate（可多選）同日期範圍，再按下面按鈕從 Power BI 匯出。改咗 Affiliate 會自動重新載入，唔使再撳。'
);

/* ============ 7. Patch supply JS ============ */
// add saveSupplyState / loadSupplyState before the createApp return + save after analyze
const supplyPreloadCheck = `if (window.__PRELOADED_SALES__ && window.__PRELOADED_INV__) {`;
assert(supplyAppJs.includes(supplyPreloadCheck), 'supply preload check not found');
// restore from localStorage FIRST, then fall back to embedded preload
const restoreBlock = `// 合併頁：優先由 localStorage 還原供需分析資料（唔使每次重新載入）
            if (!window.__PRELOADED_SALES__ && window.loadSupplyState && window.loadSupplyState()) {
                // restored from localStorage — fall through to shared preload block below
            }
            ${supplyPreloadCheck}`;
supplyAppJs = supplyAppJs.replace(supplyPreloadCheck, restoreBlock);

// persist after embedded-preload analyze (setup boot) + notify pill
supplyAppJs = supplyAppJs.split('analyzeData(window.__PRELOADED_SALES__, window.__PRELOADED_INV__, window.__PRELOADED_PQ__ || null);').join(
  'analyzeData(window.__PRELOADED_SALES__, window.__PRELOADED_INV__, window.__PRELOADED_PQ__ || null);\n                if (window.saveSupplyState) window.saveSupplyState();\n                if (window.updateSupplyPill) window.updateSupplyPill(true);'
);

// capture restored file names for persistence (sales / inv / pq)
const preloadPqName = `pqFile.value = { name: window.__PRELOADED_PQ_NAME__ || 'PQ_report.xlsx' };`;
assert(supplyAppJs.includes(preloadPqName), 'preload pq name not found');
supplyAppJs = supplyAppJs.replace(preloadPqName,
  preloadPqName + `\n                    window.__supplyPqName__ = pqFile.value.name;`);
const preloadInvName = `invFile.value = { name: window.__PRELOADED_INV_NAME__ || 'ProductList.xlsx' };`;
assert(supplyAppJs.includes(preloadInvName), 'preload inv name not found');
supplyAppJs = supplyAppJs.replace(preloadInvName,
  preloadInvName + `\n                window.__supplySalesName__ = salesFile.value.name;\n                window.__supplyInvName__ = invFile.value.name;`);

// persist after manual processData analyze + capture file names for persistence
const pd = `analyzeData(rawSales, rawInv, rawPq);
                    isDataLoaded.value = true;`;
assert(supplyAppJs.includes(pd), 'processData analyze not found');
supplyAppJs = supplyAppJs.replace(pd,
  `analyzeData(rawSales, rawInv, rawPq);
                    window.__supplySalesName__ = salesFile.value ? salesFile.value.name : '';
                    window.__supplyInvName__ = invFile.value ? invFile.value.name : '';
                    window.__supplyPqName__ = pqFile.value ? pqFile.value.name : '';
                    isDataLoaded.value = true;
                    if (window.saveSupplyState) window.saveSupplyState();
                    if (window.updateSupplyPill) window.updateSupplyPill(true);`);

// resetData: clear supply localStorage + pill
supplyAppJs = supplyAppJs.replace(
  /const resetData = \(\) => \{/,
  `const resetData = () => {
                try { localStorage.removeItem('EDD_SUPPLY_DASHBOARD_STATE_V1'); } catch(e) {}
                if (window.updateSupplyPill) window.updateSupplyPill(false);`
);

// savePage: remove merged-only nodes in exported doc
const spOld = `const oldScript = newDoc.getElementById('preloaded-data-script');`;
assert(supplyAppJs.includes(spOld), 'savePage oldScript not found');
supplyAppJs = supplyAppJs.replace(spOld,
  `// 合併頁：移除唔屬於供需分析嘅節點
                ['#view-sales', '#toast-container', '#merged-controller-script', '#bi-version-footer'].forEach(sel => {
                    const n = newDoc.querySelector(sel);
                    if (n) n.remove();
                });
                const embedSaleNode = newDoc.getElementById('embedded-dashboard-data-sale');
                if (embedSaleNode) embedSaleNode.remove();
                
                ${spOld}`);

/* ============ 8. Patch supply markup (app) ============ */
// strip h-screen → h-full：#view-supply 用 CSS 話咗佢嘅確實高度（calc(100vh - 4rem)），
// #app 用 h-full 接住，成條高度鏈（sidebar 撐滿 + 主區內部捲動）先唔會斷
appMarkup = appMarkup.replace(
  '<div id="app" class="flex h-screen overflow-hidden" @dragover.prevent @drop.prevent>',
  '<div id="app" class="flex h-full overflow-hidden" @dragover.prevent @drop.prevent>'
);
assert(appMarkup.includes('class="flex h-full overflow-hidden"'), 'app class strip failed');

// inject 供需 status pill next to sidebar title
const sideTitle = '供需分析儀表板';
assert(appMarkup.includes(sideTitle), 'supply sidebar title not found');
appMarkup = appMarkup.replace(sideTitle,
  sideTitle + `
            <span id="supply-status-pill" class="ml-2 hidden px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 whitespace-nowrap">已載入</span>`);

/* ============ 9. Global filter bar（兩頁共用嘅銷售資料範圍控制） ============
   Affiliate + 日期係「銷售記錄」嘅範圍：業績頁拉銷售明細用佢，供需頁第一張表
   「載入銷售記錄」都係同一份資料，所以放喺頂部兩頁共用。
   注意：業績空狀態卡入面嗰套重複控制會喺 section 6 剝走，ID 保持唯一，
   pbi-sales-performance-autoload.js snippet 會自動接管呢條列嘅 UI。 */
const globalFilterBar = `
    <!-- 全域篩選：銷售資料範圍（Affiliate + 日期），業績頁同供需頁共用 -->
    <div id="global-filter-bar" class="fixed top-16 left-0 right-0 z-30 px-4 sm:px-6 lg:px-8 py-2.5">
      <div class="max-w-7xl mx-auto flex flex-wrap items-end gap-x-5 gap-y-2">
        <div class="flex items-center gap-2 pr-3.5 border-r border-slate-200">
          <span class="inline-grid place-items-center w-6 h-6 rounded-lg bg-gradient-to-br from-indigo-500 to-blue-600 text-white text-[13px] shadow-sm shadow-indigo-500/30">⚡</span>
          <span class="text-[13px] font-extrabold text-slate-800 tracking-tight whitespace-nowrap">Power BI 全域篩選</span>
        </div>
        <div class="flex flex-col">
          <span class="gf-label">開始日期</span>
          <input type="date" id="pbi-date-from" class="gf-input" />
        </div>
        <div class="flex flex-col">
          <span class="gf-label">結束日期</span>
          <input type="datetime-local" id="pbi-date-to" class="gf-input" />
        </div>
        <div class="flex flex-col relative" id="pbi-affiliate-wrapper">
          <span class="gf-label">Affiliate（可多選）</span>
          <button type="button" id="pbi-affiliate-toggle" class="gf-input inline-flex items-center justify-between gap-2 min-w-[200px] max-w-[260px] cursor-pointer">
            <span id="pbi-affiliate-summary" class="truncate text-left">載入 Affiliate 清單中…</span>
            <svg class="w-3.5 h-3.5 text-slate-400 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" /></svg>
          </button>
          <div id="pbi-affiliate-panel" class="hidden absolute left-0 top-full mt-1 w-72 rounded-xl border border-slate-200 bg-white shadow-xl z-50">
            <div class="p-2 border-b border-slate-100 flex items-center gap-1.5">
              <input type="text" id="pbi-affiliate-search" placeholder="搜尋 Affiliate…" class="flex-1 min-w-0 rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500" />
              <button type="button" id="pbi-affiliate-all" class="shrink-0 text-xs font-bold text-indigo-600 hover:text-indigo-800 px-2 py-1.5 cursor-pointer" title="選取目前篩選出嘅全部">全選</button>
              <button type="button" id="pbi-affiliate-none" class="shrink-0 text-xs font-bold text-slate-500 hover:text-slate-700 px-2 py-1.5 cursor-pointer">清除</button>
            </div>
            <div id="pbi-affiliate-list" class="max-h-56 overflow-y-auto p-1.5"></div>
            <p id="pbi-affiliate-status" class="px-3 py-1.5 text-[11px] text-slate-400 border-t border-slate-100"></p>
          </div>
        </div>
        <div class="flex items-center gap-2 pb-0.5">
          <span id="global-data-pill" class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-slate-100 text-slate-500 border border-slate-200 whitespace-nowrap">尚未載入資料</span>
        </div>
      </div>
    </div>
`;

/* ============ 10. Merged controller script ============ */
const mergedController = `
/* ===== 合併頁控制器：view 切換、資料保留、狀態同步、Affiliate 改變自動重載 ===== */
(function () {
  'use strict';

  var currentView = 'sales'; // 'sales' | 'supply'

  function $(id) { return document.getElementById(id); }

  // ---- 狀態 pill（全域篩選列嘅載入狀態 + 供頁 sidebar 嘅「已載入」標記）----
  window.updateSalesPill = function (loaded) { updateGlobalPill(); };
  window.updateSupplyPill = function (loaded) {
    var pill = $('supply-status-pill');
    if (pill) pill.classList.toggle('hidden', !loaded);
    updateGlobalPill();
  };

  window.salesDataLoaded = function () {
    var el = $('empty-state-view');
    return !!(el && el.classList.contains('hidden'));
  };
  window.supplyDataLoaded = function () {
    var pill = $('supply-status-pill');
    return !!(pill && !pill.classList.contains('hidden'));
  };

  function updateGlobalPill() {
    var pill = $('global-data-pill');
    if (!pill) return;
    var sale = window.salesDataLoaded();
    var supply = window.supplyDataLoaded();
    var txt, cls;
    if (sale && supply) { txt = '業績 ✓ · 供需 ✓'; cls = 'bg-emerald-50 text-emerald-700 border-emerald-200'; }
    else if (sale) { txt = '業績 ✓ · 供需 —'; cls = 'bg-blue-50 text-blue-700 border-blue-200'; }
    else if (supply) { txt = '業績 — · 供需 ✓'; cls = 'bg-indigo-50 text-indigo-700 border-indigo-200'; }
    else { txt = '尚未載入資料'; cls = 'bg-slate-100 text-slate-500 border-slate-200'; }
    pill.textContent = txt;
    pill.className = 'inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border whitespace-nowrap ' + cls;
  }
  window.updateGlobalPill = updateGlobalPill;

  // ---- View 切換 ----
  function switchView(name) {
    currentView = name;
    var sales = $('view-sales');
    var supply = $('view-supply');
    if (!sales || !supply) return;
    sales.classList.toggle('hidden', name !== 'sales');
    supply.classList.toggle('hidden', name !== 'supply');
    var navSale = $('nav-view-sales');
    var navSupply = $('nav-view-supply');
    if (navSale && navSupply) {
      var activeCls = ['bg-white', 'text-brand-700', 'shadow-sm', 'ring-1', 'ring-slate-200'];
      var inactiveCls = ['text-slate-500', 'hover:text-slate-800', 'hover:bg-white/60'];
      [navSale, navSupply].forEach(function (b) {
        b.classList.remove.apply(b.classList, activeCls.concat(inactiveCls));
      });
      var active = name === 'sales' ? navSale : navSupply;
      var inactive = name === 'sales' ? navSupply : navSale;
      active.classList.add.apply(active.classList, activeCls);
      inactive.classList.add.apply(inactive.classList, inactiveCls);
    }
    window.scrollTo(0, 0);
  }
  window.switchView = switchView;

  // ---- 供需分析：localStorage 持久化 ----
  window.saveSupplyState = function () {
    try {
      if (!window.__rawSalesData || !window.__rawInvData) return;
      var payload = {
        sales: window.__rawSalesData,
        inv: window.__rawInvData,
        pq: window.__rawPqData || null,
        salesName: (window.__supplySalesName || ''),
        invName: (window.__supplyInvName || ''),
        pqName: (window.__supplyPqName || ''),
        savedAt: new Date().toISOString()
      };
      localStorage.setItem('EDD_SUPPLY_DASHBOARD_STATE_V1', JSON.stringify(payload));
    } catch (e) { console.warn('供需狀態儲存失敗', e); }
  };
  window.loadSupplyState = function () {
    try {
      var raw = localStorage.getItem('EDD_SUPPLY_DASHBOARD_STATE_V1');
      if (!raw) return false;
      var p = JSON.parse(raw);
      if (!p || !p.sales || !p.inv) return false;
      window.__PRELOADED_SALES__ = p.sales;
      window.__PRELOADED_INV__ = p.inv;
      window.__PRELOADED_PQ__ = p.pq || null;
      window.__PRELOADED_SALES_NAME__ = p.salesName || 'TableDetail.xlsx';
      window.__PRELOADED_INV_NAME__ = p.invName || 'ProductList.xlsx';
      window.__PRELOADED_PQ_NAME__ = p.pqName || 'PQ_report.xlsx';
      return true;
    } catch (e) { return false; }
  };

  // ---- Affiliate / 日期 ----
  // 注意：PbiAffiliateGetSelected / PbiAffiliateSetSelected 由 pbi-sales-performance-autoload.js
  // snippet 定義（綁定業績卡嘅真 UI 狀態）。呢度千祈唔好覆寫，否則 Affiliate 持久化會讀到空陣列。

  function currentDatesValid() {
    var f = $('pbi-date-from'), t = $('pbi-date-to');
    return f && t && f.value && t.value;
  }

  // 當 Affiliate 改變：如果業績已有數據 → 自動用新 Affiliate 重新載入（唔使清空再撳）
  // 加 debounce：連續勾/唔勾幾個 Affiliate 時，只拉最後一次（淨係拉 sales，唔郁供需）
  var affiliateReloadTimer = null;
  window.onGlobalAffiliateChange = function () {
    if (!window.salesDataLoaded()) return; // 未有數據唔使郁
    if (!currentDatesValid()) return;
    if (typeof window.runSalesAutoLoad !== 'function') return;
    clearTimeout(affiliateReloadTimer);
    affiliateReloadTimer = setTimeout(function () {
      window.runSalesAutoLoad({ auto: true });
    }, 800);
  };

  // init
  function boot() {
    var navSale = $('nav-view-sales');
    var navSupply = $('nav-view-supply');
    if (navSale) navSale.addEventListener('click', function () { switchView('sales'); });
    if (navSupply) navSupply.addEventListener('click', function () { switchView('supply'); });
    switchView('sales');
    setTimeout(updateGlobalPill, 300);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
`;

/* ============ 12. Assemble merged document ============ */
const merged = [];
merged.push('<!DOCTYPE html>');
merged.push('<html lang="zh-Hant">');
merged.push(mergedHead);
merged.push('<body class="min-h-screen flex flex-col antialiased selection:bg-brand-100 selection:text-brand-900">');
merged.push(patchedHeader);
// 全域篩選列：放喺 <body> 頂層（唔好放喺任何一個 view 入面），兩頁共用
merged.push(globalFilterBar);
// toast container is inside salesBody already? No — toast is between header and main. It's in salesBody?
// We extracted salesBody starting at <main — toast container is BEFORE <main>. So it's not included. Need it.
merged.push('<div id="toast-container" class="fixed bottom-5 right-5 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0"></div>');

// sales view（main 已自帶 pt-24 避開 64px fixed header）
merged.push('<div id="view-sales">');
merged.push(salesBody);
merged.push('</div>');

// supply view（高度由 head CSS 話咗：calc(100vh - 4rem)，唔用 flex-1 以免俾 body flex 改掉）
merged.push('<div id="view-supply" class="hidden flex flex-col">');
merged.push(appMarkup);
merged.push('</div>');

// version footer
merged.push(`<div id="bi-version-footer" style="text-align:center;font-size:11px;color:#94a3b8;padding:6px 0 10px">
  頁面 <!-- EXT_VERSION_START -->1.1.0<!-- EXT_VERSION_END -->
  ・擴充功能 <span id="ext-version" class="font-mono" style="font-family:ui-monospace,Consolas,monospace">—</span>
</div>`);

// embedded data (sale)
merged.push('<script id="embedded-dashboard-data-sale" type="application/json">null</script>');

// scripts
merged.push('<!-- PBI_TOKEN_BRIDGE_START -->');
merged.push('<script>\n' + snipBridge + '\n</script>');
merged.push('<script>\n' + snipLoading + '\n</script>');
merged.push('<script>\n' + snipAutoLoad + '\n</script>');
merged.push('<script>\n' + snipSalesAuto + '\n</script>');
merged.push('<!-- PBI_TOKEN_BRIDGE_END -->');

merged.push('<script>\n' + salesAppJs + '\n</script>');
merged.push('<script>\n' + supplyAppJs + '\n</script>');
merged.push('<script id="merged-controller-script">\n' + mergedController + '\n</script>');

merged.push('</body>');
merged.push('</html>');

const out = merged.join('\n');
fs.writeFileSync(path.join(dir, 'index.html'), out, 'utf8');
console.log('WROTE index.html  (' + out.length + ' chars)');
console.log('salesAppJs len', salesAppJs.length, 'supplyAppJs len', supplyAppJs.length, 'appMarkup len', appMarkup.length);
