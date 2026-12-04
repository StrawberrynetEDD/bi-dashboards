/**
 * pbi-dashboard-dock.js — 右側共用欄：直向頁面切換 + 日期／Affiliate 篩選。
 *
 * 兩個獨立 HTML 共用同一組篩選（EDD_BI_SCOPE_FILTER_V1）。
 * 舊鍵 EDD_SUPPLY_FILTER_V1 會讀一次做遷移。
 * 篩選 DOM 的行為由 pbi-affiliate-filter.js（或業績頁舊實作）綁定，呢度只負責外殼同存檔。
 */
(function () {
  'use strict';

  var KEY = 'EDD_BI_SCOPE_FILTER_V1';
  var OLD_KEY = 'EDD_SUPPLY_FILTER_V1';
  var DATE_DEFAULT_ID = 'half-year';
  var PIN_KEY = 'EDD_BI_DOCK_PIN_V1';
  var savedAffiliates = null;
  var muteSave = false;

  function readCollapsed() {
    try { return localStorage.getItem(PIN_KEY) === 'collapsed'; } catch (e) { return false; }
  }

  function readStore() {
    var raw = null;
    try { raw = localStorage.getItem(KEY) || localStorage.getItem(OLD_KEY); } catch (e) { return null; }
    if (!raw) return null;
    try {
      var p = JSON.parse(raw);
      return p && typeof p === 'object' ? p : null;
    } catch (e) { return null; }
  }

  function save() {
    if (muteSave) return;
    try {
      var fromEl = document.getElementById('pbi-date-from');
      var toEl = document.getElementById('pbi-date-to');
      var payload = {
        dateFrom: (fromEl && fromEl.value) || '',
        dateTo: (toEl && toEl.value) || '',
        affiliates: typeof window.PbiAffiliateGetSelected === 'function'
          ? window.PbiAffiliateGetSelected() : (savedAffiliates || []),
        dateDefault: DATE_DEFAULT_ID,
        savedAt: new Date().toISOString(),
      };
      localStorage.setItem(KEY, JSON.stringify(payload));
    } catch (e) { /* quota / private mode */ }
  }

  function applySavedAffiliates() {
    if (!savedAffiliates || !savedAffiliates.length) return;
    if (typeof window.PbiAffiliateSetSelected !== 'function') return;
    if (typeof window.PbiAffiliateSuppressNotify === 'function') window.PbiAffiliateSuppressNotify(true);
    window.PbiAffiliateSetSelected(savedAffiliates);
    if (typeof window.PbiAffiliateSuppressNotify === 'function') window.PbiAffiliateSuppressNotify(false);
  }

  function placeAffiliatePanel() {
    var btn = document.getElementById('pbi-affiliate-toggle');
    var panel = document.getElementById('pbi-affiliate-panel');
    if (!btn || !panel || panel.classList.contains('hidden')) return;
    var r = btn.getBoundingClientRect();
    var margin = 8;
    var width = r.width;
    var left = Math.max(margin, Math.min(r.left, window.innerWidth - width - margin));
    var spaceBelow = window.innerHeight - r.bottom;
    var spaceAbove = r.top;
    panel.style.left = left + 'px';
    panel.style.width = width + 'px';
    if (spaceBelow < 260 && spaceAbove > spaceBelow) {
      panel.style.top = 'auto';
      panel.style.bottom = (window.innerHeight - r.top + 6) + 'px';
      panel.style.maxHeight = Math.max(160, spaceAbove - 16) + 'px';
    } else {
      panel.style.bottom = 'auto';
      panel.style.top = (r.bottom + 6) + 'px';
      panel.style.maxHeight = Math.max(160, spaceBelow - 16) + 'px';
    }
  }

  function dockHtml(isSupply) {
    var salesActive = isSupply ? '' : ' is-active';
    var supplyActive = isSupply ? ' is-active' : '';
    var salesCurrent = isSupply ? '' : ' aria-current="page"';
    var supplyCurrent = isSupply ? ' aria-current="page"' : '';
    return (
      '<div class="bi-dock-filter">' +
        '<div class="bi-dock-filter-scroll">' +
        '<div class="bi-dock-filter-inner">' +
          '<div class="bi-dock-head">' +
            '<span class="bi-dock-kicker">篩選條件</span>' +
            '<p class="bi-dock-note">兩個儀表板共用。只套用到銷售記錄；庫存同 PQ 全量載入。</p>' +
          '</div>' +
          '<label class="bi-dock-label" for="pbi-date-from">開始日期</label>' +
          '<input type="datetime-local" id="pbi-date-from" class="bi-dock-input" />' +
          '<label class="bi-dock-label" for="pbi-date-to">結束日期</label>' +
          '<input type="datetime-local" id="pbi-date-to" class="bi-dock-input" />' +
          '<div id="pbi-affiliate-wrapper" class="bi-dock-aff">' +
            '<span class="bi-dock-label">Affiliate（可多選）</span>' +
            '<button type="button" id="pbi-affiliate-toggle" class="bi-dock-input bi-dock-toggle" aria-expanded="false">' +
              '<span id="pbi-affiliate-summary">載入 Affiliate 清單中…</span>' +
              '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" /></svg>' +
            '</button>' +
            '<div id="pbi-affiliate-panel" class="hidden">' +
              '<div class="bi-aff-tools">' +
                '<input type="text" id="pbi-affiliate-search" placeholder="搜尋 Affiliate…" />' +
                '<button type="button" id="pbi-affiliate-all">全選</button>' +
                '<button type="button" id="pbi-affiliate-none">清除</button>' +
              '</div>' +
              '<div id="pbi-affiliate-list"></div>' +
              '<p id="pbi-affiliate-status"></p>' +
            '</div>' +
          '</div>' +
          '<button type="button" id="' + (isSupply ? 'pbi-auto-load-all-btn' : 'btn-pbi-load-sales') + '" class="bi-dock-load">' +
            'Power BI 載入並開始分析' +
          '</button>' +
          '<p class="bi-dock-load-hint">' +
            (isSupply
              ? '日期同 Affiliate 只套用到銷售記錄。庫存同 PQ 全量載入。'
              : '揀好上面的日期同 Affiliate，再按此從 Power BI 匯出。') +
          '</p>' +
        '</div>' +
        '</div>' +
        '<div class="bi-dock-meta" id="bi-dock-meta">' +
          '<p><span class="bi-dock-meta-k">頁面</span> <span id="bi-page-version">—</span></p>' +
          '<p><span class="bi-dock-meta-k">擴充功能</span> <span id="ext-version">—</span></p>' +
          '<button type="button" id="bi-bridge-status">正在檢查 EDD BI Token Bridge…</button>' +
        '</div>' +
      '</div>' +
      '<nav class="bi-dock-switch" aria-label="切換儀表板">' +
        '<button type="button" id="bi-dock-pin" class="bi-dock-pin" aria-pressed="true" title="已固定，按一下收起" aria-label="已固定，按一下收起">' +
          '<svg class="bi-dock-pin-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M16 9V4h1V2H7v2h1v5c0 1.66-1.34 3-3 3v2h5.97v7l1 1 1-1v-7H19v-2c-1.66 0-3-1.34-3-3z"/></svg>' +
          '<svg class="bi-dock-pin-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5"/></svg>' +
        '</button>' +
        '<div class="bi-dock-switch-links">' +
          '<a href="sales_performance_dashboard.html" class="' + salesActive.trim() + '"' + salesCurrent + ' title="EDD 各平台業績儀表板"><span>業績</span></a>' +
          '<a href="supply_demand_dashboard.html" class="' + supplyActive.trim() + '"' + supplyCurrent + ' title="產品供需分析儀表板"><span>供需</span></a>' +
        '</div>' +
      '</nav>'
    );
  }

  function isInitialPage() {
    var empty = document.getElementById('empty-state-view');
    if (empty) return !empty.classList.contains('hidden');
    var title = document.querySelector('#app h1');
    return !!(title && title.textContent.indexOf('產品供需分析儀表板') !== -1);
  }

  function syncPin(collapsed) {
    var btn = document.getElementById('bi-dock-pin');
    var filter = document.querySelector('#bi-dock .bi-dock-filter');
    var lockedOpen = isInitialPage();
    var label = lockedOpen
      ? '尚未載入資料，篩選欄保持展開'
      : (collapsed ? '已收起，按一下固定展開' : '已固定，按一下收起');
    if (btn) {
      btn.setAttribute('aria-pressed', collapsed ? 'false' : 'true');
      btn.title = label;
      btn.setAttribute('aria-label', label);
    }
    if (filter) filter.setAttribute('aria-hidden', collapsed ? 'true' : 'false');
    if (collapsed) {
      var panel = document.getElementById('pbi-affiliate-panel');
      var toggle = document.getElementById('pbi-affiliate-toggle');
      if (panel) panel.classList.add('hidden');
      if (toggle) toggle.setAttribute('aria-expanded', 'false');
    }
  }

  function applyCollapsed(collapsed) {
    var showCollapsed = !!collapsed && !isInitialPage();
    document.documentElement.classList.toggle('bi-dock-collapsed', showCollapsed);
    syncPin(showCollapsed);
  }

  function setCollapsed(collapsed) {
    try { localStorage.setItem(PIN_KEY, collapsed ? 'collapsed' : 'pinned'); } catch (e) { /* private mode */ }
    applyCollapsed(collapsed);
  }

  function watchInitialPage() {
    var sync = function () { applyCollapsed(readCollapsed()); };
    var salesEmpty = document.getElementById('empty-state-view');
    if (salesEmpty) {
      new MutationObserver(sync).observe(salesEmpty, { attributes: true, attributeFilter: ['class'] });
    }
    var supplyRoot = document.querySelector('#app > div.flex-1.overflow-y-auto.bg-gray-100');
    if (supplyRoot) {
      new MutationObserver(sync).observe(supplyRoot, { childList: true });
    }
  }

  function inject() {
    if (document.getElementById('bi-dock')) return;
    document.querySelectorAll('nav.bi-switcher').forEach(function (n) { n.parentNode.removeChild(n); });
    applyCollapsed(readCollapsed());

    var file = (location.pathname.split('/').pop() || '').toLowerCase();
    var isSupply = file.indexOf('supply') !== -1;

    if (!document.getElementById('bi-dock-style')) {
      var st = document.createElement('style');
      st.id = 'bi-dock-style';
      st.textContent = [
        ':root { --bi-dock-w: 332px; --bi-dock-switch: 48px; }',
        'html.bi-dock-collapsed { --bi-dock-w: var(--bi-dock-switch); }',
        'body { padding-right: var(--bi-dock-w); }',
        'body > header { right: var(--bi-dock-w) !important; }',
        '#toast-container { right: calc(var(--bi-dock-w) + 1.25rem) !important; }',
        'html.bi-dock-animate body { transition: padding-right .22s ease; }',
        'html.bi-dock-animate body > header { transition: right .22s ease; }',
        'html.bi-dock-animate #toast-container { transition: right .22s ease; }',
        '#bi-dock {',
        '  position: fixed; top: 0; right: 0; bottom: 0; z-index: 80;',
        '  width: var(--bi-dock-w); display: flex; background: #fff;',
        '  border-left: 1px solid #e2e8f0;',
        '  box-shadow: -16px 0 40px -24px rgba(15, 23, 42, .45);',
        '  box-sizing: border-box;',
        '}',
        'html.bi-dock-animate #bi-dock { transition: width .22s ease; }',
        '.bi-dock-filter { flex: 1 1 auto; min-width: 0; min-height: 0; overflow: hidden; display: flex; flex-direction: column; }',
        'html.bi-dock-collapsed .bi-dock-filter { flex: 0 0 0; width: 0; overflow: hidden; opacity: 0; pointer-events: none; }',
        'html.bi-dock-animate .bi-dock-filter { transition: opacity .16s ease; }',
        '.bi-dock-filter-scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; }',
        '.bi-dock-filter-inner { margin: auto 0; padding: 22px 16px 28px; display: flex; flex-direction: column; gap: 8px; }',
        '.bi-dock-meta { flex: none; border-top: 1px solid #e2e8f0; background: #f8fafc; padding: 10px 14px 12px; }',
        '.bi-dock-meta p { margin: 0; font-size: 11px; line-height: 1.5; color: #64748b; }',
        '.bi-dock-meta-k { font-weight: 800; color: #475569; }',
        '#bi-page-version, #ext-version { font-family: ui-monospace, Consolas, monospace; color: #0f172a; }',
        '#bi-bridge-status {',
        '  display: block; width: 100%; margin-top: 2px; padding: 0; border: 0; background: transparent;',
        '  text-align: left; font: inherit; font-size: 11px; line-height: 1.5; color: #64748b; cursor: default;',
        '}',
        '.bi-dock-meta.is-ok #bi-bridge-status { color: #047857; font-weight: 700; }',
        '.bi-dock-meta.is-ok #bi-bridge-status.is-install { color: #b45309; }',
        '.bi-dock-meta.is-missing #bi-bridge-status, .bi-dock-meta.is-missing #ext-version { color: #b91c1c; font-weight: 700; }',
        '#bi-bridge-status.is-install { cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }',
        '#bi-bridge-status.is-install:hover { color: #991b1b; }',
        '.bi-bridge-install { position: fixed; inset: 0; z-index: 10000; }',
        '.bi-bridge-install[hidden] { display: none; }',
        '.bi-bridge-install-backdrop { position: absolute; inset: 0; background: rgba(15, 23, 42, .48); }',
        '.bi-bridge-install-dialog {',
        '  position: relative; z-index: 1; width: min(480px, calc(100vw - 32px)); max-height: calc(100vh - 48px);',
        '  margin: 48px auto 0; overflow: auto; box-sizing: border-box; padding: 22px 22px 18px;',
        '  background: #fff; color: #0f172a; border-radius: 16px;',
        '  box-shadow: 0 24px 60px -24px rgba(15, 23, 42, .55);',
        '}',
        '.bi-bridge-install-x {',
        '  position: absolute; top: 12px; right: 12px; width: 32px; height: 32px; border: 0; border-radius: 8px;',
        '  background: transparent; color: #64748b; font-size: 20px; line-height: 1; cursor: pointer;',
        '}',
        '.bi-bridge-install-x:hover { background: #f1f5f9; color: #0f172a; }',
        '.bi-bridge-install-dialog h2 { margin: 0 36px 8px 0; font-size: 18px; line-height: 1.35; }',
        '.bi-bridge-install-lead { margin: 0 0 14px; font-size: 13px; line-height: 1.6; color: #475569; }',
        '.bi-bridge-install-dl {',
        '  display: flex; align-items: center; justify-content: center; box-sizing: border-box;',
        '  width: 100%; margin: 0 0 14px; padding: 12px 14px; border: 0; border-radius: 12px; text-decoration: none;',
        '  background: linear-gradient(90deg, #4f46e5, #2563eb); color: #fff; font: inherit; font-size: 14px; font-weight: 800; cursor: pointer;',
        '}',
        '.bi-bridge-install-dl:hover { background: linear-gradient(90deg, #4338ca, #1d4ed8); }',
        '.bi-bridge-install-dl[hidden] { display: none; }',
        '.bi-bridge-install-dialog ol { margin: 0; padding-left: 1.2em; font-size: 13px; line-height: 1.65; color: #1e293b; }',
        '.bi-bridge-install-dialog li { margin: 0 0 6px; }',
        '.bi-bridge-install-dialog code {',
        '  font-family: ui-monospace, Consolas, monospace; font-size: 12px; color: #1e3a8a;',
        '  background: #eef2ff; border-radius: 6px; padding: 1px 6px;',
        '}',
        '.bi-bridge-install-copy {',
        '  margin-left: 6px; border: 0; border-radius: 6px; background: #e2e8f0; color: #334155;',
        '  font: inherit; font-size: 11px; font-weight: 800; padding: 2px 6px; cursor: pointer;',
        '}',
        '.bi-bridge-install-warn { margin: 12px 0 0; font-size: 12px; line-height: 1.55; color: #9a3412; }',
        '.bi-dock-head { margin-bottom: 6px; }',
        '.bi-dock-kicker {',
        '  display: inline-flex; align-items: center; padding: 3px 8px; border-radius: 999px;',
        '  background: #e0e7ff; color: #3730a3; font-size: 11px; font-weight: 800; letter-spacing: .04em;',
        '}',
        '.bi-dock-note { margin: 8px 0 0; font-size: 12px; line-height: 1.5; color: #64748b; }',
        '.bi-dock-label { display: block; margin-top: 8px; font-size: 11px; font-weight: 800; color: #475569; }',
        '.bi-dock-input {',
        '  width: 100%; box-sizing: border-box; margin-top: 4px;',
        '  border: 1px solid #cbd5e1; border-radius: 10px; background: #fff; color: #0f172a;',
        '  padding: 8px 10px; font: inherit; font-size: 13px; outline: none;',
        '}',
        '.bi-dock-input:focus { border-color: #2563eb; box-shadow: 0 0 0 3px rgba(37, 99, 235, .15); }',
        '.bi-dock-toggle {',
        '  display: flex; align-items: center; justify-content: space-between; gap: 8px;',
        '  text-align: left; cursor: pointer;',
        '}',
        '.bi-dock-toggle span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
        '.bi-dock-toggle svg { width: 14px; height: 14px; flex: none; color: #94a3b8; }',
        '.bi-dock-aff { position: relative; }',
        '#pbi-affiliate-panel {',
        '  position: fixed; z-index: 120; display: flex; flex-direction: column;',
        '  background: #fff; border: 1px solid #e2e8f0; border-radius: 12px;',
        '  box-shadow: 0 18px 40px -16px rgba(15, 23, 42, .35); overflow: hidden;',
        '}',
        '#pbi-affiliate-panel.hidden { display: none; }',
        '.bi-aff-tools { display: flex; align-items: center; gap: 4px; padding: 8px; border-bottom: 1px solid #f1f5f9; }',
        '#pbi-affiliate-search {',
        '  flex: 1; min-width: 0; box-sizing: border-box; border: 1px solid #cbd5e1; border-radius: 8px;',
        '  padding: 6px 8px; font: inherit; font-size: 12px; outline: none;',
        '}',
        '#pbi-affiliate-search:focus { border-color: #2563eb; }',
        '#pbi-affiliate-all, #pbi-affiliate-none {',
        '  flex: none; border: 0; background: transparent; cursor: pointer;',
        '  font-size: 11px; font-weight: 800; padding: 6px;',
        '}',
        '#pbi-affiliate-all { color: #2563eb; }',
        '#pbi-affiliate-none { color: #64748b; }',
        '#pbi-affiliate-list { overflow-y: auto; padding: 6px; min-height: 0; }',
        '#pbi-affiliate-status { margin: 0; padding: 6px 10px; font-size: 11px; color: #94a3b8; border-top: 1px solid #f1f5f9; }',
        '.bi-dock-load {',
        '  margin-top: 16px; width: 100%; box-sizing: border-box;',
        '  border: 0; border-radius: 12px; padding: 12px 12px;',
        '  background: linear-gradient(90deg, #4f46e5, #2563eb); color: #fff;',
        '  font: inherit; font-size: 13px; font-weight: 800; line-height: 1.4; cursor: pointer;',
        '  box-shadow: 0 10px 18px -8px rgba(79, 70, 229, .55);',
        '}',
        '.bi-dock-load:hover { background: linear-gradient(90deg, #4338ca, #1d4ed8); }',
        '.bi-dock-load:active { transform: scale(.99); }',
        '.bi-dock-load:disabled { opacity: .75; cursor: wait; }',
        '.bi-dock-load-hint { margin: 8px 0 0; font-size: 11px; line-height: 1.5; color: #94a3b8; }',
        '.bi-dock-switch {',
        '  position: relative; width: var(--bi-dock-switch); flex: none; display: flex; flex-direction: column;',
        '  border-left: 1px solid #e2e8f0; background: #f8fafc;',
        '}',
        'html.bi-dock-collapsed .bi-dock-switch { border-left: 0; }',
        '.bi-dock-pin {',
        '  position: absolute; top: 10px; left: 50%; transform: translateX(-50%); z-index: 2;',
        '  width: 32px; height: 32px; padding: 0; border: 0; border-radius: 8px;',
        '  display: flex; align-items: center; justify-content: center; cursor: pointer;',
        '  background: #eef2ff; color: #2563eb;',
        '}',
        '.bi-dock-pin:hover { background: #e0e7ff; }',
        '.bi-dock-pin svg { width: 16px; height: 16px; }',
        '.bi-dock-pin-icon { fill: currentColor; }',
        '.bi-dock-pin-chevron { display: none; }',
        'html.bi-dock-collapsed .bi-dock-pin { background: transparent; color: #475569; }',
        'html.bi-dock-collapsed .bi-dock-pin:hover { background: #eef2ff; color: #1d4ed8; }',
        'html.bi-dock-collapsed .bi-dock-pin-icon { display: none; }',
        'html.bi-dock-collapsed .bi-dock-pin-chevron { display: block; }',
        '.bi-dock-switch-links { flex: 1; display: flex; flex-direction: column; justify-content: center; min-height: 0; }',
        '.bi-dock-switch a {',
        '  display: flex; align-items: center; justify-content: center;',
        '  width: 100%; box-sizing: border-box; min-height: 92px; padding: 16px 0;',
        '  text-decoration: none; color: #475569; border-bottom: 1px solid #e2e8f0;',
        '}',
        '.bi-dock-switch a span {',
        '  writing-mode: vertical-rl; text-orientation: mixed;',
        '  font-size: 13px; font-weight: 800; letter-spacing: .35em; line-height: 1;',
        '  transform: translateY(.08em);',
        '}',
        '.bi-dock-switch a:last-child { border-bottom: 0; }',
        '.bi-dock-switch a:hover { background: #eef2ff; color: #1e293b; }',
        '.bi-dock-switch a.is-active { background: #2563eb; color: #fff; }',
      ].join('\n');
      document.head.appendChild(st);
    }

    var dock = document.createElement('aside');
    dock.id = 'bi-dock';
    dock.setAttribute('aria-label', '篩選與切換儀表板');
    dock.innerHTML = dockHtml(isSupply);
    document.body.appendChild(dock);
    syncPin(document.documentElement.classList.contains('bi-dock-collapsed'));
    watchInitialPage();
    var pinBtn = document.getElementById('bi-dock-pin');
    if (pinBtn) {
      pinBtn.addEventListener('click', function () {
        if (isInitialPage()) {
          applyCollapsed(false);
          return;
        }
        setCollapsed(!document.documentElement.classList.contains('bi-dock-collapsed'));
      });
    }
    requestAnimationFrame(function () {
      document.documentElement.classList.add('bi-dock-animate');
    });
    function pageVersion() {
      var src = document.getElementById('bi-page-version-source');
      return ((src && src.textContent) || '').trim();
    }

    function bridgeZipUrl(version) {
      var v = version || pageVersion() || '1.1.0';
      return 'http://s42.strawberrynet.com/BiDashboards/pages/EDD-BI-Token-Bridge-' + v + '.zip';
    }

    function compareVersions(a, b) {
      function parts(v) {
        return String(v || '').replace(/^v/i, '').split('.').map(function (n) { return parseInt(n, 10) || 0; });
      }
      var pa = parts(a);
      var pb = parts(b);
      for (var i = 0; i < 3; i++) {
        var da = pa[i] || 0;
        var db = pb[i] || 0;
        if (da < db) return -1;
        if (da > db) return 1;
      }
      return 0;
    }

    function closeInstallModal() {
      var modal = document.getElementById('bi-bridge-install');
      if (!modal || modal.hidden) return;
      modal.hidden = true;
      document.body.style.overflow = '';
      var statusEl = document.getElementById('bi-bridge-status');
      if (statusEl) statusEl.focus();
    }

    function closeUpdateModal() {
      var modal = document.getElementById('bi-bridge-update');
      if (!modal || modal.hidden) return;
      modal.hidden = true;
      document.body.style.overflow = '';
    }

    function openUpdateModal(info) {
      info = info || {};
      var key = info.kind + ':' + info.latest;
      try {
        if (!info.force && sessionStorage.getItem('EDD_BI_UPDATE_SHOWN') === key) return;
        sessionStorage.setItem('EDD_BI_UPDATE_SHOWN', key);
      } catch (e) { /* private mode */ }
      var modal = document.getElementById('bi-bridge-update');
      if (!modal) {
        modal = document.createElement('div');
        modal.id = 'bi-bridge-update';
        modal.className = 'bi-bridge-install';
        modal.hidden = true;
        modal.innerHTML =
          '<div class="bi-bridge-install-backdrop" data-close="1"></div>' +
          '<div class="bi-bridge-install-dialog" role="dialog" aria-modal="true" aria-labelledby="bi-bridge-update-title">' +
            '<button type="button" class="bi-bridge-install-x" data-close="1" aria-label="關閉">×</button>' +
            '<h2 id="bi-bridge-update-title"></h2>' +
            '<p class="bi-bridge-install-lead" id="bi-bridge-update-lead"></p>' +
            '<a class="bi-bridge-install-dl" id="bi-bridge-update-dl" hidden>下載新版本</a>' +
            '<button type="button" class="bi-bridge-install-dl" id="bi-bridge-update-reload" hidden>重新整理</button>' +
            '<p class="bi-bridge-install-warn" id="bi-bridge-update-note"></p>' +
          '</div>';
        document.body.appendChild(modal);
        modal.addEventListener('click', function (event) {
          var target = event.target;
          if (target && target.closest && target.closest('[data-close]')) closeUpdateModal();
        });
        document.getElementById('bi-bridge-update-reload').addEventListener('click', function () {
          location.reload();
        });
        document.addEventListener('keydown', function (event) {
          if (event.key === 'Escape') closeUpdateModal();
        });
      }
      var title = document.getElementById('bi-bridge-update-title');
      var lead = document.getElementById('bi-bridge-update-lead');
      var link = document.getElementById('bi-bridge-update-dl');
      var reloadBtn = document.getElementById('bi-bridge-update-reload');
      var note = document.getElementById('bi-bridge-update-note');
      if (info.kind === 'page') {
        title.textContent = '頁面有新版本';
        lead.textContent = '這個分頁仍是 ' + (info.local || '舊版') + '，伺服器已是 ' + info.latest + '。請重新整理以載入新版本。';
        link.hidden = true;
        reloadBtn.hidden = false;
        note.textContent = '';
      } else {
        var file = 'EDD-BI-Token-Bridge-' + info.latest + '.zip';
        title.textContent = '擴充功能有新版本';
        lead.textContent = '已安裝 v' + info.installed + '，最新是 v' + info.latest + '。請下載後覆蓋原本的資料夾，再到擴充功能頁按重新載入。';
        link.hidden = false;
        link.href = bridgeZipUrl(info.latest);
        link.textContent = '下載 ' + file;
        reloadBtn.hidden = true;
        note.textContent = '覆蓋後在 chrome://extensions 按「重新載入」，再回到這個頁面按 F5。';
      }
      modal.hidden = false;
      document.body.style.overflow = 'hidden';
      var closeBtn = modal.querySelector('.bi-bridge-install-x');
      if (closeBtn) closeBtn.focus();
    }

    function checkUpdates(installed) {
      var local = pageVersion();
      fetch('version.json', { cache: 'no-store' }).then(function (res) {
        if (!res.ok) throw new Error('no version');
        return res.json();
      }).then(function (data) {
        var latest = data && data.version ? String(data.version).trim() : '';
        if (!/^\d+\.\d+\.\d+$/.test(latest)) return;
        if (local && compareVersions(local, latest) < 0) {
          openUpdateModal({ kind: 'page', local: local, latest: latest });
          return;
        }
        if (installed && compareVersions(installed, latest) < 0) {
          var statusEl = document.getElementById('bi-bridge-status');
          var meta = document.getElementById('bi-dock-meta');
          if (statusEl) {
            statusEl.textContent = '擴充功能有新版本，按此更新';
            statusEl.classList.add('is-install');
            statusEl.tabIndex = 0;
            statusEl.dataset.mode = 'update';
            statusEl.dataset.installed = installed;
            statusEl.dataset.latest = latest;
            statusEl.setAttribute('aria-haspopup', 'dialog');
          }
          if (meta) {
            meta.classList.add('is-ok');
            meta.classList.remove('is-missing');
          }
          openUpdateModal({ kind: 'extension', installed: installed, latest: latest });
        }
      }).catch(function () { /* 沒有 version.json 就唔提示 */ });
    }

    function openInstallModal() {
      var modal = document.getElementById('bi-bridge-install');
      if (!modal) {
        modal = document.createElement('div');
        modal.id = 'bi-bridge-install';
        modal.className = 'bi-bridge-install';
        modal.hidden = true;
        modal.innerHTML =
          '<div class="bi-bridge-install-backdrop" data-close="1"></div>' +
          '<div class="bi-bridge-install-dialog" role="dialog" aria-modal="true" aria-labelledby="bi-bridge-install-title">' +
            '<button type="button" class="bi-bridge-install-x" data-close="1" aria-label="關閉">×</button>' +
            '<h2 id="bi-bridge-install-title">安裝 EDD BI Token Bridge</h2>' +
            '<p class="bi-bridge-install-lead">未安裝擴充功能時，不能從 Power BI 載入資料。手動匯入 Excel 仍然可用。</p>' +
            '<a class="bi-bridge-install-dl" id="bi-bridge-install-dl" href="' + bridgeZipUrl(pageVersion()) + '">下載 EDD-BI-Token-Bridge-' + (pageVersion() || '1.1.0') + '.zip</a>' +
            '<ol>' +
              '<li>下載後解壓。資料夾要留住，不要放在會被清掉的位置。</li>' +
              '<li>在 Chrome 網址列輸入 <code>chrome://extensions</code> <button type="button" class="bi-bridge-install-copy" id="bi-bridge-copy-url">複製</button>，然後 Enter。這個網址不能從網頁直接打開。</li>' +
              '<li>打開右上角「開發人員模式」。</li>' +
              '<li>按「載入未封裝項目」，選解壓後、裡面看得到 <code>manifest.json</code> 的資料夾。</li>' +
              '<li>回到這個頁面按 F5。右側應顯示已安裝。</li>' +
            '</ol>' +
            '<p class="bi-bridge-install-warn">不要雙擊 zip，也不要把 zip 拖進 Chrome。一定要用「載入未封裝項目」。</p>' +
          '</div>';
        document.body.appendChild(modal);
        modal.addEventListener('click', function (event) {
          var target = event.target;
          if (target && target.closest && target.closest('[data-close]')) closeInstallModal();
        });
        var copyBtn = document.getElementById('bi-bridge-copy-url');
        if (copyBtn) {
          copyBtn.addEventListener('click', function () {
            var done = function () { copyBtn.textContent = '已複製'; };
            if (navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText('chrome://extensions').then(done).catch(done);
            } else {
              done();
            }
          });
        }
        document.addEventListener('keydown', function (event) {
          if (event.key === 'Escape') closeInstallModal();
        });
      }
      modal.hidden = false;
      document.body.style.overflow = 'hidden';
      var closeBtn = modal.querySelector('.bi-bridge-install-x');
      if (closeBtn) closeBtn.focus();
    }

    function mountMeta() {
      var src = document.getElementById('bi-page-version-source');
      var pageEl = document.getElementById('bi-page-version');
      if (pageEl) pageEl.textContent = (src && src.textContent || '').trim() || '—';
      var statusEl = document.getElementById('bi-bridge-status');
      var verEl = document.getElementById('ext-version');
      var meta = document.getElementById('bi-dock-meta');
      function paint(kind, label, versionText) {
        var actionable = kind === 'missing' || kind === 'update';
        if (verEl) verEl.textContent = versionText;
        if (statusEl) {
          statusEl.textContent = kind === 'missing'
            ? 'EDD BI Token Bridge 未安裝，按此安裝'
            : (kind === 'update' ? '擴充功能有新版本，按此更新' : label);
          statusEl.classList.toggle('is-install', actionable);
          statusEl.tabIndex = actionable ? 0 : -1;
          statusEl.dataset.mode = kind === 'missing' ? 'install' : (kind === 'update' ? 'update' : '');
          statusEl.setAttribute('aria-haspopup', actionable ? 'dialog' : 'false');
        }
        if (meta) {
          meta.classList.toggle('is-ok', kind === 'ok' || kind === 'update');
          meta.classList.toggle('is-missing', kind === 'missing' || kind === 'offline');
        }
      }
      if (statusEl && !statusEl.dataset.installBound) {
        statusEl.dataset.installBound = '1';
        statusEl.addEventListener('click', function () {
          if (statusEl.dataset.mode === 'install') openInstallModal();
          else if (statusEl.dataset.mode === 'update') {
            openUpdateModal({
              kind: 'extension',
              installed: statusEl.dataset.installed,
              latest: statusEl.dataset.latest,
              force: true,
            });
          }
        });
      }
      var bridge = window.PBITokenBridge;
      if (!bridge || typeof bridge.getStatus !== 'function') {
        paint('missing', 'EDD BI Token Bridge 未安裝', '未安裝');
        checkUpdates('');
        return;
      }
      bridge.getStatus().then(function (status) {
        var installed = (status && status.version) ? String(status.version) : '';
        var v = installed ? ('v' + installed) : '?';
        paint('ok', 'EDD BI Token Bridge 已安裝', v);
        checkUpdates(installed);
      }).catch(function () {
        paint('offline', 'EDD BI Token Bridge 未連線', '未連線');
        checkUpdates('');
      });
    }
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', mountMeta);
    } else {
      mountMeta();
    }

    var stored = readStore();
    if (stored) {
      var fromEl = document.getElementById('pbi-date-from');
      var toEl = document.getElementById('pbi-date-to');
      if (fromEl && stored.dateFrom && stored.dateDefault === DATE_DEFAULT_ID) {
        fromEl.value = stored.dateFrom.indexOf('T') === -1 ? stored.dateFrom + 'T00:00' : stored.dateFrom;
      }
      if (toEl && stored.dateTo && stored.dateDefault === DATE_DEFAULT_ID) {
        toEl.value = stored.dateTo.indexOf('T') === -1 ? stored.dateTo + 'T23:59' : stored.dateTo;
      }
      if (Array.isArray(stored.affiliates)) savedAffiliates = stored.affiliates;
    }

    dock.addEventListener('change', save);
    dock.addEventListener('click', function (ev) {
      var t = ev.target;
      if (!t || !t.closest) return;
      if (t.closest('#pbi-affiliate-all, #pbi-affiliate-none')) save();
      if (t.closest('#pbi-affiliate-toggle')) setTimeout(placeAffiliatePanel, 0);
    });
    window.addEventListener('resize', placeAffiliatePanel);
  }

  window.PbiScopeFilterClear = function () {
    muteSave = true;
    try {
      localStorage.removeItem(KEY);
      localStorage.removeItem(OLD_KEY);
    } catch (e) { /* ignore */ }
    savedAffiliates = null;
    var fromEl = document.getElementById('pbi-date-from');
    var toEl = document.getElementById('pbi-date-to');
    if (fromEl) fromEl.value = '';
    if (toEl) toEl.value = '';
    if (typeof window.PbiDateSetDefaults === 'function') window.PbiDateSetDefaults(true);
    if (typeof window.PbiAffiliateSelectAll === 'function') window.PbiAffiliateSelectAll();
    else if (typeof window.PbiAffiliateSetSelected === 'function') window.PbiAffiliateSetSelected([]);
    muteSave = false;
  };

  inject();

  function onReady() {
    applySavedAffiliates();
    if (typeof window.PbiAffiliateWhenReady === 'function') {
      window.PbiAffiliateWhenReady(applySavedAffiliates);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', onReady);
  } else {
    onReady();
  }
})();
