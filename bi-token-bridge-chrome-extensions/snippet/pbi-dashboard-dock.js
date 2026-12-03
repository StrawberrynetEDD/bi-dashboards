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
        savedAt: new Date().toISOString(),
      };
      localStorage.setItem(KEY, JSON.stringify(payload));
    } catch (e) { /* quota / private mode */ }
  }

  function applySavedAffiliates() {
    if (!savedAffiliates) return;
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
        '<div class="bi-dock-filter-inner">' +
          '<div class="bi-dock-head">' +
            '<span class="bi-dock-kicker">篩選條件</span>' +
            '<p class="bi-dock-note">兩個儀表板共用。只套用到銷售記錄；庫存同 PQ 全量載入。</p>' +
          '</div>' +
          '<label class="bi-dock-label" for="pbi-date-from">開始日期</label>' +
          '<input type="date" id="pbi-date-from" class="bi-dock-input" />' +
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

  function syncPin(collapsed) {
    var btn = document.getElementById('bi-dock-pin');
    var filter = document.querySelector('#bi-dock .bi-dock-filter');
    var label = collapsed ? '已收起，按一下固定展開' : '已固定，按一下收起';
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

  function setCollapsed(collapsed) {
    document.documentElement.classList.toggle('bi-dock-collapsed', !!collapsed);
    try { localStorage.setItem(PIN_KEY, collapsed ? 'collapsed' : 'pinned'); } catch (e) { /* private mode */ }
    syncPin(!!collapsed);
  }

  function inject() {
    if (document.getElementById('bi-dock')) return;
    document.querySelectorAll('nav.bi-switcher').forEach(function (n) { n.parentNode.removeChild(n); });
    if (readCollapsed()) document.documentElement.classList.add('bi-dock-collapsed');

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
        '.bi-dock-filter { flex: 1 1 auto; min-width: 0; overflow-y: auto; display: flex; flex-direction: column; }',
        'html.bi-dock-collapsed .bi-dock-filter { flex: 0 0 0; width: 0; overflow: hidden; opacity: 0; pointer-events: none; }',
        'html.bi-dock-animate .bi-dock-filter { transition: opacity .16s ease; }',
        '.bi-dock-filter-inner { margin: auto 0; padding: 22px 16px 28px; display: flex; flex-direction: column; gap: 8px; }',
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
    syncPin(readCollapsed());
    var pinBtn = document.getElementById('bi-dock-pin');
    if (pinBtn) {
      pinBtn.addEventListener('click', function () {
        setCollapsed(!document.documentElement.classList.contains('bi-dock-collapsed'));
      });
    }
    requestAnimationFrame(function () {
      document.documentElement.classList.add('bi-dock-animate');
    });

    var stored = readStore();
    if (stored) {
      var fromEl = document.getElementById('pbi-date-from');
      var toEl = document.getElementById('pbi-date-to');
      if (fromEl && stored.dateFrom) fromEl.value = stored.dateFrom;
      if (toEl && stored.dateTo) toEl.value = stored.dateTo;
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
    if (typeof window.PbiAffiliateSetSelected === 'function') window.PbiAffiliateSetSelected([]);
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
