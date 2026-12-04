/**
 * pbi-affiliate-filter.js — 「日期範圍 + Affiliate 多選」篩選控件（兩頁共用）
 *
 * 只負責 UI 與狀態，唔綁任何頁面嘅載入掣：
 *   - 日期：#pbi-date-from / #pbi-date-to（HTML 內已存在）
 *   - Affiliate：#pbi-affiliate-toggle / -panel / -list / -search / -all / -none / -summary / -status
 *
 * 對外 API：
 *   PbiAffiliateGetSelected() -> string[]
 *   PbiAffiliateSetSelected(names)
 *   PbiAffiliateReady() -> bool
 *   PbiAffiliateWhenReady(cb)   等到清單載入完（或失敗用預設值）才 call
 *   PbiAffiliateReload()        重新拉清單
 *   PbiDateGetRange() -> { from: Date|null, to: Date|null, valid: bool }
 *   PbiDateSetDefaults()        預設：今日往前半年 → 今日 23:59（若輸入框為空）
 *   PbiDateToInputValue(d) / PbiDateToDatetimeLocalValue(d)
 *   PbiDateParseInput(v) / PbiDateParseDatetimeLocal(v)
 *
 * 變更通知：
 *   window.onAffiliateChanged      有勾選改動時（全選／清除／逐個勾）
 *   window.onFilterDateChanged     日期改動時
 */
(function () {
  'use strict';

  var AFFILIATES_API =
    'https://s42.strawberrynet.com/BiDashboards/api/affiliates?filter=affiliateName';
  var DEFAULT_AFFILIATES = ['Cosmetify'];

  // ------------------------------------------------ 日期工具

  function pad(n) {
    return String(n).padStart(2, '0');
  }

  function toInputValue(d) {
    if (!d) return '';
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function toDatetimeLocalValue(d) {
    if (!d) return '';
    return (
      d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
      'T' + pad(d.getHours()) + ':' + pad(d.getMinutes())
    );
  }

  function parseInput(v) {
    if (!v) return null;
    var p = String(v).split('-');
    if (p.length !== 3) return null;
    var d = new Date(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2], 10));
    return isNaN(d.getTime()) ? null : d;
  }

  function parseDatetimeLocal(v) {
    if (!v) return null;
    var d = new Date(v);
    return isNaN(d.getTime()) ? null : d;
  }

  function el(id) {
    return document.getElementById(id);
  }

  function getDateRange() {
    var fromRaw = (el('pbi-date-from') || {}).value;
    var fromDate = fromRaw && String(fromRaw).indexOf('T') !== -1
      ? parseDatetimeLocal(fromRaw)
      : parseInput(fromRaw);
    var toDate = parseDatetimeLocal((el('pbi-date-to') || {}).value);
    return {
      from: fromDate,
      to: toDate,
      valid: !!(fromDate && toDate && fromDate <= toDate),
    };
  }

  // 預設範圍：今日往前半年 → 今日 23:59（只在輸入框空白時填）
  function shiftMonths(base, delta) {
    var day = base.getDate();
    var shifted = new Date(base.getFullYear(), base.getMonth() + delta, 1);
    var last = new Date(shifted.getFullYear(), shifted.getMonth() + 1, 0).getDate();
    shifted.setDate(Math.min(day, last));
    return shifted;
  }

  function setDateDefaults(force) {
    var fromEl = el('pbi-date-from');
    var toEl = el('pbi-date-to');
    if (!fromEl || !toEl) return false;
    if (!force && fromEl.value && toEl.value) return false;
    var now = new Date();
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59);
    var from = shiftMonths(new Date(now.getFullYear(), now.getMonth(), now.getDate()), -6);
    from.setHours(0, 0, 0, 0);
    fromEl.value = toDatetimeLocalValue(from);
    toEl.value = toDatetimeLocalValue(today);
    return true;
  }

  // ------------------------------------------------ Affiliate 多選狀態

  var state = {
    all: [],
    selected: {},
    ready: false,
    note: '',
  };
  var readyWaiters = [];
  var suppressNotify = false;

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getSelected() {
    return state.all.filter(function (n) {
      return state.selected[n];
    });
  }

  function notifyChanged() {
    if (suppressNotify) return;
    if (typeof window.onAffiliateChanged === 'function') {
      try { window.onAffiliateChanged(); } catch (e) { /* noop */ }
    }
  }

  function updateSummary() {
    var summary = el('pbi-affiliate-summary');
    if (summary) {
      if (!state.ready) {
        summary.textContent = '載入 Affiliate 清單中…';
      } else {
        var sel = getSelected();
        if (sel.length === 0) summary.textContent = '請選擇 Affiliate（至少一個）…';
        else if (state.all.length && sel.length === state.all.length) summary.textContent = '全部（' + sel.length + ' 個）';
        else if (sel.length <= 2) summary.textContent = sel.join(', ');
        else summary.textContent = '已選 ' + sel.length + ' 個：' + sel.slice(0, 2).join(', ') + '…';
      }
    }
    var status = el('pbi-affiliate-status');
    if (status) {
      var n = getSelected().length;
      status.textContent = state.note
        ? state.note
        : '共 ' + state.all.length + ' 個，已選 ' + n + ' 個';
    }
  }

  function renderList(filter) {
    var list = el('pbi-affiliate-list');
    if (!list) return;
    var kw = String(filter || '').trim().toLowerCase();
    var html = '';
    for (var i = 0; i < state.all.length; i++) {
      var name = state.all[i];
      if (kw && name.toLowerCase().indexOf(kw) === -1) continue;
      html +=
        '<label class="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-slate-100 cursor-pointer text-sm text-slate-700">' +
        '<input type="checkbox" class="pbi-affiliate-item accent-indigo-600 shrink-0" value="' +
        escapeHtml(name) + '"' + (state.selected[name] ? ' checked' : '') + ' />' +
        '<span class="truncate">' + escapeHtml(name) + '</span></label>';
    }
    list.innerHTML = html || '<p class="px-3 py-2 text-xs text-slate-400">冇符合嘅 Affiliate</p>';
  }

  function applyList(names, note) {
    var seen = {};
    var deduped = [];
    for (var i = 0; i < (names || []).length; i++) {
      var n = String(names[i] || '').trim();
      if (!n || seen[n]) continue;
      seen[n] = true;
      deduped.push(n);
    }
    state.all = deduped.length ? deduped : DEFAULT_AFFILIATES.slice();
    var want = state.pendingSelection;
    state.pendingSelection = null;
    state.ready = true;
    state.note = note || '';
    // 冇已儲存的選擇時預設全選；有具體名單先套用該名單
    if (Array.isArray(want) && want.length) {
      window.PbiAffiliateSetSelected(want);
    } else {
      var next = {};
      state.all.forEach(function (n) { next[n] = true; });
      state.selected = next;
      renderList('');
    }
    updateSummary();
    flushReadyWaiters();
  }

  function flushReadyWaiters() {
    var waiters = readyWaiters.slice();
    readyWaiters = [];
    waiters.forEach(function (cb) {
      try { cb(); } catch (e) { console.warn('[pbi-affiliate-filter] waiter error', e); }
    });
  }

  async function loadList() {
    try {
      var data = null;
      if (window.PBITokenBridge && typeof window.PBITokenBridge.fetchJson === 'function') {
        // 經 extension 代理（file:// 直接 fetch 會被 CORS 攔）
        var res = await window.PBITokenBridge.fetchJson(AFFILIATES_API);
        if (!res || !res.ok) throw new Error((res && (res.error || res.status)) || '請求失敗');
        data = res.data;
      } else {
        var resp = await fetch(AFFILIATES_API, { headers: { Accept: 'application/json' } });
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        data = await resp.json();
      }
      if (!Array.isArray(data) || data.length === 0) throw new Error('清單格式唔啱');
      applyList(data, '');
    } catch (err) {
      console.warn('[pbi-affiliate-filter] 清單載入失敗，用預設值：', err);
      applyList(DEFAULT_AFFILIATES, '清單載入失敗，暫用預設值（Cosmetify）');
    }
  }

  function togglePanel(show) {
    var panel = el('pbi-affiliate-panel');
    if (!panel) return;
    var willShow = typeof show === 'boolean' ? show : panel.classList.contains('hidden');
    panel.classList.toggle('hidden', !willShow);
    var btn = el('pbi-affiliate-toggle');
    if (btn) btn.setAttribute('aria-expanded', willShow ? 'true' : 'false');
    if (willShow) {
      var search = el('pbi-affiliate-search');
      if (search) {
        search.value = '';
        renderList('');
        search.focus();
      }
    }
  }

  function bindUi() {
    var toggle = el('pbi-affiliate-toggle');
    var list = el('pbi-affiliate-list');
    if (!toggle || !list) return false;
    if (toggle.getAttribute('data-pbi-bound') === '1') return true; // 已綁過
    toggle.setAttribute('data-pbi-bound', '1');

    toggle.addEventListener('click', function (ev) {
      ev.stopPropagation();
      togglePanel();
    });

    document.addEventListener('click', function (ev) {
      var wrapper = el('pbi-affiliate-wrapper');
      if (wrapper && !wrapper.contains(ev.target)) togglePanel(false);
    });

    var search = el('pbi-affiliate-search');
    if (search) {
      search.addEventListener('input', function () { renderList(search.value); });
    }

    var btnAll = el('pbi-affiliate-all');
    if (btnAll) {
      btnAll.addEventListener('click', function () {
        var kw = String((search && search.value) || '').trim().toLowerCase();
        state.all.forEach(function (n) {
          if (!kw || n.toLowerCase().indexOf(kw) !== -1) state.selected[n] = true;
        });
        renderList(search ? search.value : '');
        updateSummary();
        notifyChanged();
      });
    }

    var btnNone = el('pbi-affiliate-none');
    if (btnNone) {
      btnNone.addEventListener('click', function () {
        state.selected = {};
        renderList(search ? search.value : '');
        updateSummary();
        notifyChanged();
      });
    }

    list.addEventListener('change', function (ev) {
      var t = ev.target;
      if (!t || !t.classList || !t.classList.contains('pbi-affiliate-item')) return;
      if (t.checked) state.selected[t.value] = true;
      else delete state.selected[t.value];
      updateSummary();
      notifyChanged();
    });

    // 若清單已經載入（後掛 DOM 的情況），即刻畫返個 list
    if (state.ready) {
      renderList((search && search.value) || '');
    }
    updateSummary();
    return true;
  }
  // 俾後掛 DOM 的頁面（例如供需頁 filter 卡由另一支 snippet 先插入）補綁
  window.PbiAffiliateBindUi = bindUi;
  window.__PBI_AFFILIATE_SHARED = true;

  // ------------------------------------------------ 對外 API

  window.PbiAffiliateSelectAll = function () {
    if (!state.ready) {
      state.pendingSelection = null;
      return;
    }
    var next = {};
    state.all.forEach(function (n) { next[n] = true; });
    state.selected = next;
    var search = el('pbi-affiliate-search');
    renderList(search ? search.value : '');
    updateSummary();
    notifyChanged();
  };
  window.PbiAffiliateGetSelected = function () { return getSelected(); };
  window.PbiAffiliateSetSelected = function (names) {
    var wanted = {};
    if (Array.isArray(names)) {
      names.forEach(function (n) {
        if (n != null && n !== '') wanted[String(n)] = true;
      });
    }
    if (!state.ready) {
      // 清單未載入：記住，等 applyList 完成後再套用（否則 all 係空，勾唔到任何東西）
      state.pendingSelection = names || [];
      return;
    }
    state.selected = {};
    Object.keys(wanted).forEach(function (k) { state.selected[k] = true; });
    var search = el('pbi-affiliate-search');
    renderList(search ? search.value : '');
    updateSummary();
  };
  window.PbiAffiliateReady = function () { return state.ready; };
  window.PbiAffiliateWhenReady = function (cb) {
    if (typeof cb !== 'function') return;
    if (state.ready) { cb(); return; }
    readyWaiters.push(cb);
  };
  window.PbiAffiliateReload = function () { return loadList(); };

  window.PbiDateGetRange = getDateRange;
  window.PbiDateSetDefaults = setDateDefaults;
  window.PbiDateToInputValue = toInputValue;
  window.PbiDateToDatetimeLocalValue = toDatetimeLocalValue;
  window.PbiDateParseInput = parseInput;
  window.PbiDateParseDatetimeLocal = parseDatetimeLocal;

  // 內部用（俾同頁其他 snippet 嘅 suppress 需求）
  window.PbiAffiliateSuppressNotify = function (on) { suppressNotify = !!on; };

  // ------------------------------------------------ boot

  function boot() {
    // 篩選 DOM 由 pbi-dashboard-dock.js 喺 parse 時插入，呢度 DOMContentLoaded 先綁。
    bindUi();

    var fromEl = el('pbi-date-from');
    var toEl = el('pbi-date-to');
    [fromEl, toEl].forEach(function (node) {
      if (!node) return;
      node.addEventListener('change', function () {
        if (typeof window.onFilterDateChanged === 'function') {
          try { window.onFilterDateChanged(); } catch (e) { /* noop */ }
        }
      });
    });

    loadList();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
