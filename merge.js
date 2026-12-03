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
    /* =====================================================
       EDD BI 設計系統（Design Tokens + 共用元件）
       兩個儀表板共用同一套顏色、圓角、陰影、按鈕與表單語言
       ===================================================== */
    :root {
      --edd-brand: #2563eb;
      --edd-brand-2: #4f46e5;
      --edd-brand-dark: #1d4ed8;
      --edd-ink: #0f172a;
      --edd-sub: #475569;
      --edd-mute: #94a3b8;
      --edd-line: #e2e8f0;
      --edd-line-2: #cbd5e1;
      --edd-bg: #f8fafc;
      --edd-card: #ffffff;
      --edd-ok: #059669;
      --edd-danger: #dc2626;
      --edd-radius: 12px;
      --edd-radius-sm: 10px;
      --edd-ring: 0 0 0 3px rgba(37, 99, 235, .14);
      --edd-shadow-sm: 0 1px 2px rgba(15, 23, 42, .05);
      --edd-shadow-md: 0 4px 12px -2px rgba(15, 23, 42, .08);
      --edd-shadow-lg: 0 12px 32px -8px rgba(15, 23, 42, .18);

      /* 版面節奏：全站唯一一組寬度／高度常數，header、篩選列、主內容全部跟佢，
         咁三層嘅左邊界同欄寬先會完全對齊 */
      --edd-container-max: 80rem;  /* = Tailwind max-w-7xl，同兩頁原有主內容一致 */
      --edd-gutter: 20px;
      --edd-header-h: 102px;       /* 56 品牌列 + 44 導航列 + 2 border */
      --edd-filter-h: 75px;
    }
    @media (min-width: 1024px) {
      :root { --edd-gutter: 32px; }
    }

    body {
      background-color: var(--edd-bg);
      color: var(--edd-ink);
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
      border-color: var(--edd-brand) !important;
      background-color: #eff6ff !important;
    }

    /* ===== 統一按鈕系統（header / 篩選列 / 兩頁共用） ===== */
    .edd-btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 6px;
      height: 36px; padding: 0 14px; border-radius: var(--edd-radius-sm);
      font-size: 13px; font-weight: 600; line-height: 1;
      border: 1px solid transparent; cursor: pointer; white-space: nowrap; user-select: none;
      transition: background .15s ease, border-color .15s ease, color .15s ease, box-shadow .15s ease, transform .05s ease;
    }
    .edd-btn:active { transform: scale(.98); }
    .edd-btn:focus-visible { outline: none; box-shadow: var(--edd-ring); }
    .edd-btn.hidden { display: none; } /* 保證 JS toggle hidden 一定有效，唔受 style 次序影響 */
    .edd-btn svg { width: 16px; height: 16px; flex-shrink: 0; }
    .edd-btn-ghost { background: var(--edd-card); border-color: var(--edd-line-2); color: #334155; box-shadow: var(--edd-shadow-sm); }
    .edd-btn-ghost:hover { background: var(--edd-bg); border-color: var(--edd-mute); }
    .edd-btn-primary { background: var(--edd-brand); color: #fff; box-shadow: 0 2px 6px -1px rgba(37, 99, 235, .4); }
    .edd-btn-primary:hover { background: var(--edd-brand-dark); }
    .edd-btn-success { background: var(--edd-ok); color: #fff; box-shadow: 0 2px 6px -1px rgba(5, 150, 105, .35); }
    .edd-btn-success:hover { background: #047857; }

    /* ===== Header（頂部導覽列） ===== */
    .app-header {
      background: rgba(255, 255, 255, .94);
      backdrop-filter: blur(10px);
      -webkit-backdrop-filter: blur(10px);
      border-bottom: 1px solid var(--edd-line);
    }
    .edd-logo-badge {
      background: linear-gradient(135deg, var(--edd-brand) 0%, var(--edd-brand-2) 100%);
      box-shadow: 0 4px 10px -2px rgba(37, 99, 235, .45);
    }
    /* 版面容器：Header / 篩選列 / 兩頁主內容共用同一條左邊界，先會有「對齊」嘅感覺 */
    .edd-container {
      width: 100%; max-width: var(--edd-container-max);
      margin-left: auto; margin-right: auto;
      padding-left: var(--edd-gutter); padding-right: var(--edd-gutter);
    }

    /* ===== 主導航：underline tab（唔用 pill —— pill 似 filter chip，underlined 似導航） ===== */
    .edd-tab {
      display: inline-flex; align-items: center; gap: 7px;
      padding: 0 18px; font-size: 13.5px; font-weight: 700; line-height: 1;
      color: #64748b; background: transparent;
      border: none; border-bottom: 2px solid transparent;
      cursor: pointer; white-space: nowrap; user-select: none;
      transition: color .15s ease, border-color .15s ease, background .15s ease;
    }
    .edd-tab:hover { color: var(--edd-ink); background: rgba(248, 250, 252, .85); }
    .edd-tab:focus-visible { outline: none; box-shadow: var(--edd-ring); }
    /* active 狀態由控制器加 .is-active */
    .edd-tab.is-active { color: var(--edd-brand-dark); border-bottom-color: var(--edd-brand); }
    .edd-tab.is-active:hover { background: rgba(239, 246, 255, .7); }

    /* ===== 統一下拉面板（浮層） ===== */
    .edd-panel {
      border-radius: var(--edd-radius); border: 1px solid var(--edd-line);
      background: var(--edd-card); box-shadow: var(--edd-shadow-lg);
      overflow: hidden;
    }
    /* 下拉選單項目：統一高度、hover、圖示對齊 */
    .edd-menu-item {
      display: flex; align-items: center; gap: 9px; width: 100%;
      padding: 9px 14px; font-size: 13px; font-weight: 500; text-align: left;
      color: #334155; background: transparent; border: none; cursor: pointer;
      white-space: nowrap; transition: background .13s ease, color .13s ease;
    }
    .edd-menu-item:hover { background: #f1f5f9; color: var(--edd-ink); }
    .edd-menu-item.is-accent { color: var(--edd-brand-dark); }
    .edd-menu-item.is-accent:hover { background: #eff6ff; }
    .edd-menu-item.is-danger { color: var(--edd-danger); }
    .edd-menu-item.is-danger:hover { background: #fef2f2; }
    .edd-menu-item:disabled { opacity: .45; cursor: not-allowed; }
    .edd-menu-item.hidden { display: none; }
    .edd-menu-sep { height: 1px; background: var(--edd-line); margin: 5px 0; }

    /* ===== 供需分析儀表板專用樣式（作用域限定於 #view-supply） ===== */
    #view-supply { background: var(--edd-bg); }
    /* 主內容區底色跟全站 */
    #view-supply #app > div.flex-1 { background: var(--edd-bg); }
    #view-supply .drop-zone { border: 2px dashed var(--edd-line-2); border-radius: 16px; background: var(--edd-card); transition: border-color .2s ease, background .2s ease; cursor: pointer; }
    #view-supply .drop-zone:hover, #view-supply .drop-zone.dragover { border-color: var(--edd-brand); background-color: #eff6ff; }
    /* 表格統一：表頭底色/字色、行邊框（跟業績頁表格語言） */
    #view-supply table thead th { background: #f8fafc; color: #64748b; font-weight: 700; border-bottom: 1px solid var(--edd-line); }
    #view-supply table tbody td { border-color: #f1f5f9; }
    #view-supply table tbody tr:hover > td { background-color: rgba(248, 250, 252, .6); }

    /* --- 供頁 sidebar：深色 → 全站 light 主題（用結構選擇器覆寫 Tailwind class） --- */
    #view-supply #app > div.w-64 {
      background: var(--edd-card); color: var(--edd-ink);
      border-right: 1px solid var(--edd-line); box-shadow: none;
    }
    #view-supply #app > div.w-64 .border-gray-700 { border-color: var(--edd-line); }
    #view-supply #app > div.w-64 > div:last-child { background: var(--edd-bg); border-color: var(--edd-line); }
    /* sidebar 標題 + 圖示 */
    #view-supply #app > div.w-64 .text-blue-400 { color: var(--edd-brand); }
    /* sidebar 分頁項目（inactive / active 都係 div.cursor-pointer） */
    #view-supply #app > div.w-64 div.block.cursor-pointer { border-left: 4px solid transparent; }
    #view-supply #app > div.w-64 div.block.cursor-pointer.text-gray-300 { color: var(--edd-sub); }
    #view-supply #app > div.w-64 div.block.cursor-pointer.hover\:bg-gray-700:hover { background: #f1f5f9; }
    #view-supply #app > div.w-64 div.block.cursor-pointer.hover\:text-white:hover { color: var(--edd-ink); }
    #view-supply #app > div.w-64 div.block.cursor-pointer.bg-blue-600 {
      background: #eff6ff; color: var(--edd-brand-dark); border-left-color: var(--edd-brand); font-weight: 700;
    }
    /* sidebar 標籤文字 */
    #view-supply #app > div.w-64 label.text-gray-300,
    #view-supply #app > div.w-64 .text-gray-300 { color: var(--edd-sub); }
    #view-supply #app > div.w-64 .text-gray-400 { color: #64748b; }
    /* sidebar 表單控制（白底輸入框，跟全域篩選列同一語言） */
    #view-supply #app > div.w-64 .filter-input {
      background: var(--edd-card) !important; border: 1px solid var(--edd-line-2) !important;
      color: var(--edd-ink) !important; border-radius: 8px; min-height: 34px;
      transition: border-color .15s ease, box-shadow .15s ease;
    }
    #view-supply #app > div.w-64 .filter-input::placeholder { color: var(--edd-mute); }
    #view-supply #app > div.w-64 .filter-input:focus { border-color: var(--edd-brand) !important; box-shadow: var(--edd-ring); }
    /* sidebar 按鈕統一 */
    #view-supply #app > div.w-64 button { border-radius: var(--edd-radius-sm); min-height: 38px; box-shadow: var(--edd-shadow-sm); }
    #view-supply #app > div.w-64 button.bg-blue-600\/90 { background: var(--edd-brand); border-color: var(--edd-brand); }
    #view-supply #app > div.w-64 button.bg-blue-600\/90:hover { background: var(--edd-brand-dark); }
    #view-supply #app > div.w-64 button.bg-gray-700 { background: var(--edd-card); color: var(--edd-sub); border-color: var(--edd-line-2); }
    #view-supply #app > div.w-64 button.bg-gray-700:hover { background: var(--edd-bg); color: var(--edd-ink); }
    #view-supply #app > div.w-64 button.bg-red-600 { background: var(--edd-danger); box-shadow: 0 2px 6px -1px rgba(220, 38, 38, .35); }
    #view-supply #app > div.w-64 button.bg-red-600:hover { background: #b91c1c; }
    #view-supply #app > div.w-64 button.bg-green-600 { background: var(--edd-ok); box-shadow: 0 2px 6px -1px rgba(5, 150, 105, .35); animation: none; }
    #view-supply #app > div.w-64 button.bg-green-600:hover { background: #047857; }
    /* sidebar 已載入來源盒 */
    #view-supply #app > div.w-64 div.bg-gray-800 {
      background: #f1f5f9; border: 1px solid var(--edd-line) !important; color: #64748b; border-radius: var(--edd-radius-sm);
    }
    #view-supply #app > div.w-64 div.bg-gray-800 .text-gray-300 { color: #334155; }
    #view-supply #app > div.w-64 div.bg-gray-800 .text-blue-300 { color: var(--edd-brand); }
    #view-supply #app > div.w-64 div.bg-gray-800 .text-green-300 { color: var(--edd-ok); }
    #view-supply #app > div.w-64 div.bg-gray-800 .text-amber-300 { color: #d97706; }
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

    /* ===== 全域篩選工具列：一條白 bar，內部分組 + 細分隔線 ===== */
    .edd-toolbar {
      display: flex; align-items: center; gap: 0;
      min-height: 46px; padding: 0 10px;
      background: #fff; border: 1px solid var(--edd-line);
      border-radius: var(--edd-radius); box-shadow: var(--edd-shadow-sm);
      overflow-x: auto; scrollbar-width: none;
    }
    .edd-toolbar::-webkit-scrollbar { display: none; }
    .edd-toolbar-group {
      display: flex; align-items: center; gap: 8px;
      padding: 6px 12px;
    }
    .edd-toolbar-div { width: 1px; height: 22px; background: var(--edd-line); flex-shrink: 0; }
    .edd-toolbar-badge {
      display: inline-grid; place-items: center; width: 22px; height: 22px; flex-shrink: 0;
      border-radius: 7px; font-size: 11px;
      background: linear-gradient(135deg, var(--edd-brand) 0%, var(--edd-brand-2) 100%);
      color: #fff; box-shadow: 0 2px 6px -1px rgba(37, 99, 235, .4);
    }
    .edd-toolbar-title {
      font-size: 12px; font-weight: 800; letter-spacing: .01em;
      color: #334155; white-space: nowrap;
    }
    .edd-toolbar-label {
      font-size: 11px; font-weight: 700; letter-spacing: .04em;
      color: var(--edd-mute); text-transform: uppercase; white-space: nowrap;
    }
    /* pill 狀態徽章（統一，唔再逐處寫 Tailwind） */
    .edd-pill {
      display: inline-flex; align-items: center; gap: 5px;
      padding: 4px 10px; border-radius: 999px;
      font-size: 11px; font-weight: 700; white-space: nowrap;
      background: #f1f5f9; color: #64748b; border: 1px solid var(--edd-line);
    }
    .edd-pill.is-sales { background: #eff6ff; color: #1d4ed8; border-color: #bfdbfe; }
    .edd-pill.is-supply { background: #eef2ff; color: #4338ca; border-color: #c7d2fe; }
    .edd-pill.is-both { background: #ecfdf5; color: #047857; border-color: #a7f3d0; }

    /* ===== 全域篩選列（兩頁共用嘅銷售資料範圍：Affiliate + 日期） ===== */
    #global-filter-bar {
      background: linear-gradient(180deg, rgba(255,255,255,.94) 0%, rgba(248,250,252,.94) 100%);
      backdrop-filter: blur(10px);
      -webkit-backdrop-filter: blur(10px);
      border-bottom: 1px solid var(--edd-line);
      box-shadow: 0 4px 12px -2px rgba(15,23,42,.06);
    }
    #global-filter-bar .gf-input {
      height: 34px; border-radius: 8px; border: 1px solid var(--edd-line-2); background: var(--edd-card);
      padding: 0 10px; font-size: 12.5px; color: var(--edd-ink); outline: none;
      transition: border-color .15s ease, box-shadow .15s ease;
    }
    #global-filter-bar .gf-input:hover { border-color: var(--edd-mute); }
    #global-filter-bar .gf-input:focus { border-color: var(--edd-brand); box-shadow: var(--edd-ring); }
    /* Affiliate 下拉面板（同 .edd-panel 同一語言） */
    #pbi-affiliate-panel { border-radius: var(--edd-radius); border: 1px solid var(--edd-line); box-shadow: var(--edd-shadow-lg); overflow: hidden; }
    #pbi-affiliate-panel label {
      display: flex; align-items: center; gap: 8px; padding: 6px 8px;
      border-radius: 8px; font-size: 12px; color: #334155; cursor: pointer;
    }
    #pbi-affiliate-panel label:hover { background: #f1f5f9; }
    #pbi-affiliate-panel input[type="checkbox"] { accent-color: var(--edd-brand); width: 14px; height: 14px; flex-shrink: 0; }
    #pbi-affiliate-search { border-radius: 8px; }

    /* 篩選列係 fixed，緊貼 header 底部。實際偏移唔寫死，
       由控制器 syncTopChrome() 量度真實高度後寫入 --edd-chrome-h，
       咁字體、縮放、甚至將來改 header 高度都唔會錯位。 */
    #global-filter-bar { top: var(--edd-header-h); }
    #view-sales > main { padding-top: calc(var(--edd-chrome-h, 180px) + 14px) !important; }

    /* ===== 供頁全視窗布局 =====
       供頁係一個 h-screen overflow-hidden 嘅 app（sidebar 撐滿 + 主區內部捲動）。
       要啱啱好填滿 header + 篩選列以下嘅空間，高度鏈先唔會斷。 */
    #view-supply {
      margin-top: var(--edd-chrome-h, 180px);
      height: calc(100vh - var(--edd-chrome-h, 180px));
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
/* ============================================================================
   Header（頂部導覽列）— 重建版面，唔再係「左 logo + 右塞爆六個掣」。

   新結構（兩列，專業 BI 系統常見）：
   列 1｜品牌 + 資料狀態（左）      ｜ 主要操作：匯入 + 更多操作選單（右）
   列 2｜主導航 underline tab（左）  ｜ 版本/環境資訊（右）

   咁樣做嘅原因：
   - 「業績 / 供需分析」係**導航**，唔應該同「匯入 / 匯出」等**動作**混成同一排
   - 6 個平排按鈕 → 2 個（1 主要 + 1 選單），視覺噪音大跌
   - 資料狀態（來源檔名 / 儲存時間）擺品牌下面，一眼睇到資料係咩

   保留全部原有 ID（業績 JS 靠 ID 綁事件與 toggle .hidden）：
   header-file-status / header-saved-time / file-input / btn-user-guide /
   btn-upload-trigger / btn-export-share / more-actions-wrapper /
   btn-more-actions / more-actions-menu / btn-email-draft / btn-reset。
   <header> 本身必須保留（業績 JS 用 querySelector('header') 度量高度做捲動偏移）。
   ============================================================================ */
const patchedHeader = `<header class="app-header fixed top-0 left-0 right-0 z-40">
    <!-- ============ 列 1：品牌 + 主要操作 ============ -->
    <div class="edd-container h-14 flex items-center justify-between gap-4">
      <!-- 品牌 -->
      <div class="flex items-center gap-2.5 min-w-0">
        <div class="edd-logo-badge w-8 h-8 rounded-lg text-white flex items-center justify-center shrink-0">
          <svg class="w-[18px] h-[18px]" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z" />
          </svg>
        </div>
        <div class="min-w-0 flex items-baseline gap-2.5">
          <h1 class="text-[15px] font-extrabold text-slate-900 tracking-tight whitespace-nowrap leading-none">EDD 商業智能儀表板</h1>
          <span class="hidden lg:block w-px h-3.5 bg-slate-200 shrink-0" aria-hidden="true"></span>
          <!-- 資料狀態：由業績 JS 動態更新（updateHeaderStatusText） -->
          <p id="header-file-status" class="hidden lg:block text-[11.5px] text-slate-500 truncate leading-none max-w-[340px]">尚未匯入資料（本地端運算，資料不離機）</p>
          <p id="header-saved-time" class="hidden text-[11px] text-slate-400 whitespace-nowrap leading-none"></p>
        </div>
      </div>

      <!-- 主要操作：只留 1 個主要掣 + 1 個選單，其餘收埋 -->
      <div class="flex items-center gap-2 shrink-0">
        <input type="file" id="file-input" accept=".xlsx,.xls,.csv" class="hidden" />

        <button id="btn-upload-trigger" type="button" class="edd-btn edd-btn-primary">
          <svg fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
          </svg>
          <span>匯入 Excel / CSV</span>
        </button>

        <!-- 選單：匯出分享 / 電郵草稿 / 使用指南 / 重設空白 全部收喺呢度 -->
        <!-- 注意：#more-actions-wrapper 原本係 hidden，由業績 JS 載入數據後才顯示；
             但使用指南同匯入一樣要隨時可用，所以 wrapper 常駐顯示，
             內部「匯出分享」「電郵草稿」「重設空白」各自用 .hidden 由 JS 控制。 -->
        <div class="relative" id="more-actions-wrapper">
          <button id="btn-more-actions" type="button" class="edd-btn edd-btn-ghost" aria-haspopup="true" aria-expanded="false" title="更多資料與分享操作">
            <svg fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" d="M6.75 12a.75.75 0 11-1.5 0 .75.75 0 011.5 0zM12.75 12a.75.75 0 11-1.5 0 .75.75 0 011.5 0zM18.75 12a.75.75 0 11-1.5 0 .75.75 0 011.5 0z" />
            </svg>
            <span>更多</span>
            <svg class="!w-3.5 !h-3.5 text-slate-400 -ml-0.5" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
            </svg>
          </button>
          <div id="more-actions-menu" class="hidden edd-panel absolute right-0 mt-2 w-56 z-50 py-1.5">
            <button id="btn-export-share" type="button" class="edd-menu-item is-accent hidden" title="打包目前資料與設定為獨立 HTML 檔案，對方雙擊即可直接查看">
              <span class="w-4 text-center shrink-0">📥</span><span>匯出分享網頁</span>
            </button>
            <button id="btn-email-draft" type="button" class="edd-menu-item hidden" title="依目前儀表板數據自動產生電郵草稿與彩色表格，一鍵複製貼上">
              <span class="w-4 text-center shrink-0">✉️</span><span>電郵草稿</span>
            </button>
            <div class="edd-menu-sep" id="more-actions-sep-1"></div>
            <button id="btn-user-guide" type="button" class="edd-menu-item" title="查看完整系統使用指南與操作說明">
              <span class="w-4 text-center shrink-0">📖</span><span>使用指南</span>
            </button>
            <div class="edd-menu-sep"></div>
            <button id="btn-reset" type="button" class="edd-menu-item is-danger hidden" title="清除目前資料並回到空白版型">
              <span class="w-4 text-center shrink-0">🔄</span><span>重設空白</span>
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- ============ 列 2：主導航（underline tab） + 版本資訊 ============ -->
    <div class="border-t border-slate-100 bg-white/60">
      <div class="edd-container h-11 flex items-center justify-between gap-4">
        <nav class="flex items-stretch h-full -mb-px" role="tablist" aria-label="儀表板導航">
          <button type="button" id="nav-view-sales" class="edd-tab is-active" role="tab" aria-selected="true">
            <span aria-hidden="true">📈</span><span>業績</span>
          </button>
          <button type="button" id="nav-view-supply" class="edd-tab" role="tab" aria-selected="false">
            <span aria-hidden="true">📦</span><span>供需分析</span>
          </button>
        </nav>
        <div class="flex items-center gap-2 text-[11px] text-slate-400 whitespace-nowrap">
          <span class="hidden sm:inline">頁面 <span class="font-mono text-slate-500" id="header-page-version">1.1.0</span></span>
          <span class="hidden sm:inline w-px h-3 bg-slate-200" aria-hidden="true"></span>
          <span>擴充功能 <span class="font-mono text-slate-500" id="ext-version">—</span></span>
        </div>
      </div>
    </div>
  </header>`;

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

// 業績 JS 會 toggle #more-actions-wrapper 嘅 .hidden（原本設計係有數據才顯示「更多操作」）。
// 但新 header 將「使用指南」都收埋落呢個選單，選單要常駐；改為只 toggle 內部項目。
salesAppJs = salesAppJs.split(
  "document.getElementById('btn-export-share').classList.remove('hidden');"
).join(
  "document.getElementById('btn-export-share').classList.remove('hidden');\n" +
  "      document.getElementById('btn-email-draft').classList.remove('hidden');\n" +
  "      document.getElementById('btn-reset').classList.remove('hidden');"
);
assert(
  salesAppJs.includes("document.getElementById('btn-email-draft').classList.remove('hidden');"),
  'email-draft show patch failed'
);

// 舊 header 用 emoji「📖 使用指南」做按鈕文字，新 header 將 emoji 同文字分開兩個 span，
// 所以任何靠按鈕 textContent 判斷嘅地方都要避免。檢查一下有冇這類硬編碼。
assert(!/btn-user-guide'\)\.textContent\s*=/.test(salesAppJs), 'btn-user-guide textContent overwrite found');

// 重設時舊代碼會隱藏 wrapper；新 header 要保留選單（入面有「使用指南」），
// 所以改為隱藏內部資料相關項目，並關閉選單。
salesAppJs = salesAppJs.split(
  "document.getElementById('more-actions-wrapper').classList.add('hidden');"
).join(
  "document.getElementById('btn-export-share').classList.add('hidden');\n" +
  "      document.getElementById('btn-email-draft').classList.add('hidden');\n" +
  "      document.getElementById('btn-reset').classList.add('hidden');"
);
salesAppJs = salesAppJs.split(
  "document.getElementById('more-actions-wrapper').classList.remove('hidden');"
).join(
  "document.getElementById('btn-export-share').classList.remove('hidden');\n" +
  "      document.getElementById('btn-email-draft').classList.remove('hidden');\n" +
  "      document.getElementById('btn-reset').classList.remove('hidden');"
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

// confirmResetData: 用戶喺確認 modal 撳「確認」先真係清 localStorage + pill
// （resetData 淨係開 modal；如果喺 resetData 清，用戶撳取消都會冇咗資料）
const confirmResetDecl = `const confirmResetData = () => {`;
assert(supplyAppJs.includes(confirmResetDecl), 'confirmResetData not found');
supplyAppJs = supplyAppJs.replace(
  confirmResetDecl,
  `const confirmResetData = () => {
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
            <span id="supply-status-pill" class="ml-2 hidden px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">已載入</span>`);

/* ============ 9. Global filter bar（兩頁共用嘅銷售資料範圍控制） ============
   Affiliate + 日期係「銷售記錄」嘅範圍：業績頁拉銷售明細用佢，供需頁第一張表
   「載入銷售記錄」都係同一份資料，所以放喺頂部兩頁共用。
   注意：業績空狀態卡入面嗰套重複控制會喺 section 6 剝走，ID 保持唯一，
   pbi-sales-performance-autoload.js snippet 會自動接管呢條列嘅 UI。 */
const globalFilterBar = `
    <!-- 全域篩選：銷售資料範圍（Affiliate + 日期），業績頁同供需頁共用 -->
    <div id="global-filter-bar" class="fixed left-0 right-0 z-30 py-2">
      <div class="edd-container">
        <div class="edd-toolbar">
          <div class="edd-toolbar-group shrink-0">
            <span class="edd-toolbar-badge">⚡</span>
            <span class="edd-toolbar-title">全域篩選</span>
          </div>
          <span class="edd-toolbar-div" aria-hidden="true"></span>
          <div class="edd-toolbar-group">
            <label class="edd-toolbar-label" for="pbi-date-from">日期</label>
            <input type="date" id="pbi-date-from" class="gf-input w-[132px]" aria-label="開始日期" />
            <span class="text-slate-300 text-xs select-none" aria-hidden="true">→</span>
            <input type="datetime-local" id="pbi-date-to" class="gf-input w-[176px]" aria-label="結束日期" />
          </div>
          <span class="edd-toolbar-div" aria-hidden="true"></span>
          <div class="edd-toolbar-group relative" id="pbi-affiliate-wrapper">
            <label class="edd-toolbar-label" for="pbi-affiliate-toggle">Affiliate</label>
            <button type="button" id="pbi-affiliate-toggle" class="gf-input inline-flex items-center justify-between gap-2 w-[250px] max-w-[38vw] cursor-pointer">
              <span id="pbi-affiliate-summary" class="truncate text-left">載入清單中…</span>
              <svg class="w-3.5 h-3.5 text-slate-400 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" /></svg>
            </button>
          <div id="pbi-affiliate-panel" class="hidden absolute left-0 top-full mt-1.5 w-72 bg-white z-50">
            <div class="p-2 border-b border-slate-100 flex items-center gap-1.5">
              <input type="text" id="pbi-affiliate-search" placeholder="搜尋 Affiliate…" class="flex-1 min-w-0 border border-slate-300 px-3 py-1.5 text-xs text-slate-900 outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500" />
              <button type="button" id="pbi-affiliate-all" class="shrink-0 text-xs font-bold text-blue-600 hover:text-blue-800 px-2 py-1.5 cursor-pointer" title="選取目前篩選出嘅全部">全選</button>
              <button type="button" id="pbi-affiliate-none" class="shrink-0 text-xs font-bold text-slate-500 hover:text-slate-700 px-2 py-1.5 cursor-pointer">清除</button>
            </div>
            <div id="pbi-affiliate-list" class="max-h-56 overflow-y-auto p-1.5"></div>
            <p id="pbi-affiliate-status" class="px-3 py-1.5 text-[11px] text-slate-400 border-t border-slate-100"></p>
          </div>
          </div>
          <div class="ml-auto flex items-center shrink-0">
            <span id="global-data-pill" class="edd-pill">尚未載入資料</span>
          </div>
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
    if (sale && supply) { txt = '業績 ✓ · 供需 ✓'; cls = 'is-both'; }
    else if (sale) { txt = '業績 ✓ · 供需 —'; cls = 'is-sales'; }
    else if (supply) { txt = '業績 — · 供需 ✓'; cls = 'is-supply'; }
    else { txt = '尚未載入資料'; cls = ''; }
    pill.textContent = txt;
    pill.className = 'edd-pill ' + cls;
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
      // underline tab：active / inactive 全靠 .is-active，唔再逐個 class 加減
      [navSale, navSupply].forEach(function (b) {
        b.classList.remove('is-active');
        b.setAttribute('aria-selected', 'false');
      });
      var active = name === 'sales' ? navSale : navSupply;
      active.classList.add('is-active');
      active.setAttribute('aria-selected', 'true');
    }
    window.scrollTo(0, 0);
    // 切換後重算一次（隱藏→顯示會改變可用高度）
    if (typeof syncTopChrome === 'function') requestAnimationFrame(syncTopChrome);
  }
  window.switchView = switchView;

  // ---- 頂部兩層（header + 篩選列）真實高度 → CSS 變數 ----
  function syncTopChrome() {
    var hdr = document.querySelector('header');
    var bar = $('global-filter-bar');
    if (!hdr) return;
    var headerH = Math.round(hdr.getBoundingClientRect().height);
    // 篩選列 top 由 header 高度決定，要先寫入 header 高度變數才量得準
    document.documentElement.style.setProperty('--edd-header-h', headerH + 'px');
    var barH = bar ? Math.round(bar.getBoundingClientRect().height) : 0;
    document.documentElement.style.setProperty('--edd-chrome-h', (headerH + barH) + 'px');
  }
  window.syncTopChrome = syncTopChrome;

  // ---- 供需分析：localStorage 持久化 ----
  // saveSupplyState / loadSupplyState 喺 supplyPersistenceJs（先於 supplyAppJs 執行）定義，
  // 因為供頁 Vue setup() 嘅 localStorage 還原喺 mount 時就要用到。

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

    // 量度 header + 篩選列嘅真實總高度，寫入 --edd-chrome-h。
    // 主內容偏移同供頁高度全部靠佢，避免字體／縮放／換行造成錯位。
    syncTopChrome();
    window.addEventListener('resize', syncTopChrome);
    if (window.ResizeObserver) {
      var ro = new ResizeObserver(syncTopChrome);
      var hdr = document.querySelector('header');
      var bar = $('global-filter-bar');
      if (hdr) ro.observe(hdr);
      if (bar) ro.observe(bar);
    }
    // 字體載入完成後高度可能微變，再量一次
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(syncTopChrome);

    switchView('sales');
    // 供頁喺 controller 之前 mount：如果佢啱啱由 localStorage 還原咗資料，
    // 嗰陣 updateSupplyPill 仲未定義會 skip，所以喺度補返粒 pill
    if (window.__PRELOADED_SALES__ && window.__PRELOADED_INV__) updateSupplyPill(true);
    setTimeout(updateGlobalPill, 300);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
`;

/* ============ 11b. Supply persistence helpers（要先於 supplyAppJs 執行） ============ */
// 供頁 Vue setup() 喺 mount 時就會叫 window.loadSupplyState() 還原 localStorage，
// 所以呢兩個 function 一定要喺 supplyAppJs 之前定義，否則 refresh 還原會靜靜哋 skip。
const supplyPersistenceJs = `
// ---- 供需分析：localStorage 持久化（先於供頁 app 執行） ----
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
// 持久化 helpers 要先於供頁 app：供頁 setup() 一 mount 就會叫 loadSupplyState()
merged.push('<script id="supply-persistence-script">\n' + supplyPersistenceJs + '\n</script>');
merged.push('<script>\n' + supplyAppJs + '\n</script>');
merged.push('<script id="merged-controller-script">\n' + mergedController + '\n</script>');

merged.push('</body>');
merged.push('</html>');

const out = merged.join('\n');
fs.writeFileSync(path.join(dir, 'index.html'), out, 'utf8');
console.log('WROTE index.html  (' + out.length + ' chars)');
console.log('salesAppJs len', salesAppJs.length, 'supplyAppJs len', supplyAppJs.length, 'appMarkup len', appMarkup.length);
