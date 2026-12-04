/**
 * 各平台業績儀表板 — 依日期區間從 Power BI 匯出銷售明細並餵給 #file-input。
 */
(function () {
  'use strict';

  var HOST = 'https://wabi-east-asia-a-primary-redirect.analysis.windows.net';
  var AFFILIATES_API =
    'https://s42.strawberrynet.com/BiDashboards/api/affiliates?filter=affiliateName';
  var DEFAULT_AFFILIATES = ['Cosmetify'];
  var MONTH_ORDER = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];

  function pad(n) {
    return String(n).padStart(2, '0');
  }

  function toDateInputValue(d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function toDatetimeLocalValue(d) {
    return (
      d.getFullYear() +
      '-' +
      pad(d.getMonth() + 1) +
      '-' +
      pad(d.getDate()) +
      'T' +
      pad(d.getHours()) +
      ':' +
      pad(d.getMinutes())
    );
  }

  function parseDateInput(val) {
    if (!val) return null;
    if (String(val).indexOf('T') !== -1) {
      var dt = new Date(val);
      return isNaN(dt.getTime()) ? null : dt;
    }
    var parts = val.split('-');
    if (parts.length !== 3) return null;
    return new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
  }

  function parseDatetimeLocal(val) {
    if (!val) return null;
    var d = new Date(val);
    return isNaN(d.getTime()) ? null : d;
  }

  function normalizeMonth(raw) {
    if (raw === null || raw === undefined) return null;
    var str = String(raw).trim();
    if (!str) return null;
    var exactIdx = MONTH_ORDER.findIndex(function (m) {
      return m.toLowerCase() === str.toLowerCase();
    });
    if (exactIdx !== -1) return MONTH_ORDER[exactIdx];
    var num = parseInt(str, 10);
    if (num >= 1 && num <= 12) return MONTH_ORDER[num - 1];
    var abbrIdx = MONTH_ORDER.findIndex(function (m) {
      return m.slice(0, 3).toLowerCase() === str.slice(0, 3).toLowerCase();
    });
    if (abbrIdx !== -1) return MONTH_ORDER[abbrIdx];
    return null;
  }

  function ymKey(year, monthName) {
    if (!year || !monthName) return null;
    var idx = MONTH_ORDER.indexOf(monthName);
    if (idx < 0) return null;
    return year * 100 + (idx + 1);
  }

  function yearsInRange(fromDate, toDate) {
    var ys = [];
    for (var y = fromDate.getFullYear(); y <= toDate.getFullYear(); y++) ys.push(y);
    return ys;
  }

  function patchSalesPayloadYears(payload, fromDate, toDate) {
    var clone = JSON.parse(JSON.stringify(payload));
    var years = yearsInRange(fromDate, toDate);
    var q = clone.executeSemanticQueryRequest.queries[0].Query.Commands[0]
      .SemanticQueryDataShapeCommand.Query;
    if (!q || !q.Where) return clone;

    for (var i = 0; i < q.Where.length; i++) {
      var cond = q.Where[i].Condition;
      var list = cond && cond.In;
      if (!list || !list.Expressions || !list.Expressions[0]) continue;
      var col = list.Expressions[0].Column;
      if (!col || col.Property !== 'Year') continue;
      list.Values = years.map(function (y) {
        return [{ Literal: { Value: y + 'L' } }];
      });
    }

    var exportCmd = clone.executeSemanticQueryRequest.queries[0].Query.Commands[1];
    if (exportCmd && exportCmd.ExportDataCommand && exportCmd.ExportDataCommand.FiltersDescription) {
      exportCmd.ExportDataCommand.FiltersDescription = exportCmd.ExportDataCommand.FiltersDescription.replace(
        /Year is \d+/,
        'Year is ' + years.join(' or ')
      );
    }
    return clone;
  }

  /** DAX 字串 literal：外層單引號、內部單引號雙寫（同 PLdimension 嘅 '''...'' 格式一致） */
  function toDaxStringLiteral(name) {
    return "'" + String(name).replace(/'/g, "''") + "'";
  }

  /** 把 Where 入面 AffiliateName 嘅 In 篩選換成使用者所選 */
  function patchSalesPayloadAffiliates(payload, names) {
    if (!Array.isArray(names) || names.length === 0) return payload;
    var clone = JSON.parse(JSON.stringify(payload));
    var q = clone.executeSemanticQueryRequest.queries[0].Query.Commands[0]
      .SemanticQueryDataShapeCommand.Query;
    if (q && q.Where) {
      for (var i = 0; i < q.Where.length; i++) {
        var cond = q.Where[i].Condition;
        var list = cond && cond.In;
        if (!list || !list.Expressions || !list.Expressions[0]) continue;
        var col = list.Expressions[0].Column;
        if (!col || col.Property !== 'AffiliateName') continue;
        list.Values = names.map(function (n) {
          return [{ Literal: { Value: toDaxStringLiteral(n) } }];
        });
      }
    }

    var exportCmd = clone.executeSemanticQueryRequest.queries[0].Query.Commands[1];
    if (exportCmd && exportCmd.ExportDataCommand && exportCmd.ExportDataCommand.FiltersDescription) {
      exportCmd.ExportDataCommand.FiltersDescription = exportCmd.ExportDataCommand.FiltersDescription.replace(
        /AffiliateName is [^\n]*/,
        'AffiliateName is ' + names.join(', ')
      );
    }
    return clone;
  }

  function filterRowsByRange(rows, fromDate, toDate) {
    var fromYm = fromDate.getFullYear() * 100 + (fromDate.getMonth() + 1);
    var toYm = toDate.getFullYear() * 100 + (toDate.getMonth() + 1);
    return rows.filter(function (row) {
      var year = parseInt(String(row.Year || row['年度'] || '').trim(), 10);
      var month = normalizeMonth(row.Month || row['月份']);
      var key = ymKey(year, month);
      if (key == null) return false;
      return key >= fromYm && key <= toYm;
    });
  }

  // ------------------------------------------------ Affiliate 多選

  var affiliateState = {
    all: [], // 完整清單（字串陣列）
    selected: {}, // name -> true
    ready: false,
    note: '',
  };

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function affEl(id) {
    return document.getElementById(id);
  }

  // 右側 dock 頁面會先載入 pbi-affiliate-filter.js。嗰陣唔好再覆蓋同一組 API。
  var useSharedAffiliate = window.__PBI_AFFILIATE_SHARED === true
    || typeof window.PbiAffiliateBindUi === 'function';

  function getSelectedAffiliates() {
    if (useSharedAffiliate) return window.PbiAffiliateGetSelected();
    return affiliateState.all.filter(function (n) {
      return affiliateState.selected[n];
    });
  }

  // ---- 對外 API：俾合併頁控制器讀寫 Affiliate 選擇（獨立頁已改由共用 snippet 提供）----
  if (!useSharedAffiliate) {
  window.PbiAffiliateGetSelected = function () {
    return getSelectedAffiliates();
  };
  window.PbiAffiliateSetSelected = function (names) {
    affiliateState.selected = {};
    if (Array.isArray(names)) {
      names.forEach(function (n) {
        if (n != null && n !== '') affiliateState.selected[String(n)] = true;
      });
    }
    var search = affEl('pbi-affiliate-search');
    renderAffiliateList(search ? search.value : '');
    updateAffiliateSummary();
  };
  }

  var suppressChangeNotify = false;
  function notifyAffiliateChanged() {
    if (suppressChangeNotify) return;
    if (typeof window.onGlobalAffiliateChange === 'function') {
      try { window.onGlobalAffiliateChange(); } catch (e) { /* noop */ }
    }
  }

  function updateAffiliateSummary() {
    var summary = affEl('pbi-affiliate-summary');
    if (!summary) return;
    if (!affiliateState.ready) {
      summary.textContent = '載入 Affiliate 清單中…';
      return;
    }
    var sel = getSelectedAffiliates();
    if (sel.length === 0) {
      summary.textContent = '請選擇 Affiliate（至少一個）…';
    } else if (affiliateState.all.length && sel.length === affiliateState.all.length) {
      summary.textContent = '全部（' + sel.length + ' 個）';
    } else if (sel.length <= 2) {
      summary.textContent = sel.join(', ');
    } else {
      summary.textContent = '已選 ' + sel.length + ' 個：' + sel.slice(0, 2).join(', ') + '…';
    }
    var status = affEl('pbi-affiliate-status');
    if (status) {
      status.textContent = affiliateState.note
        ? affiliateState.note
        : '共 ' + affiliateState.all.length + ' 個，已選 ' + sel.length + ' 個';
    }
  }

  function renderAffiliateList(filter) {
    var list = affEl('pbi-affiliate-list');
    if (!list) return;
    var kw = String(filter || '').trim().toLowerCase();
    var html = '';
    for (var i = 0; i < affiliateState.all.length; i++) {
      var name = affiliateState.all[i];
      if (kw && name.toLowerCase().indexOf(kw) === -1) continue;
      var checked = affiliateState.selected[name] ? ' checked' : '';
      html +=
        '<label class="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-slate-100 cursor-pointer text-sm text-slate-700">' +
        '<input type="checkbox" class="pbi-affiliate-item accent-indigo-600 shrink-0" value="' +
        escapeHtml(name) +
        '"' +
        checked +
        ' />' +
        '<span class="truncate">' +
        escapeHtml(name) +
        '</span></label>';
    }
    list.innerHTML = html || '<p class="px-3 py-2 text-xs text-slate-400">冇符合嘅 Affiliate</p>';
  }

  function setAffiliateData(names, note) {
    var seen = {};
    var deduped = [];
    for (var i = 0; i < names.length; i++) {
      var n = String(names[i] || '').trim();
      if (!n || seen[n]) continue;
      seen[n] = true;
      deduped.push(n);
    }
    affiliateState.all = deduped.length ? deduped : DEFAULT_AFFILIATES.slice();
    var next = {};
    affiliateState.all.forEach(function (n) { next[n] = true; });
    affiliateState.selected = next;
    affiliateState.ready = true;
    affiliateState.note = note || '';
    renderAffiliateList('');
    updateAffiliateSummary();
  }

  async function loadAffiliates() {
    try {
      var data = null;
      if (
        window.PBITokenBridge &&
        typeof window.PBITokenBridge.fetchJson === 'function'
      ) {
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
      setAffiliateData(data, '');
    } catch (err) {
      console.warn('[pbi-sales-autoload] Affiliate 清單載入失敗，用預設值：', err);
      setAffiliateData(DEFAULT_AFFILIATES, '清單載入失敗，暫用預設值（Cosmetify）');
    }
  }

  function toggleAffiliatePanel(show) {
    var panel = affEl('pbi-affiliate-panel');
    if (!panel) return;
    var willShow = typeof show === 'boolean' ? show : panel.classList.contains('hidden');
    panel.classList.toggle('hidden', !willShow);
    if (willShow) {
      var search = affEl('pbi-affiliate-search');
      if (search) {
        search.value = '';
        renderAffiliateList('');
        search.focus();
      }
    }
  }

  function initAffiliateUi() {
    var toggle = affEl('pbi-affiliate-toggle');
    var list = affEl('pbi-affiliate-list');
    if (!toggle || !list) return;

    toggle.addEventListener('click', function (ev) {
      ev.stopPropagation();
      toggleAffiliatePanel();
    });

    // 點外面收埋面板
    document.addEventListener('click', function (ev) {
      var wrapper = affEl('pbi-affiliate-wrapper');
      if (wrapper && !wrapper.contains(ev.target)) toggleAffiliatePanel(false);
    });

    var search = affEl('pbi-affiliate-search');
    if (search) {
      search.addEventListener('input', function () {
        renderAffiliateList(search.value);
      });
    }

    var btnAll = affEl('pbi-affiliate-all');
    if (btnAll) {
      btnAll.addEventListener('click', function () {
        var kw = String((search && search.value) || '').trim().toLowerCase();
        affiliateState.all.forEach(function (n) {
          if (!kw || n.toLowerCase().indexOf(kw) !== -1) affiliateState.selected[n] = true;
        });
        renderAffiliateList(search ? search.value : '');
        updateAffiliateSummary();
        notifyAffiliateChanged();
      });
    }

    var btnNone = affEl('pbi-affiliate-none');
    if (btnNone) {
      btnNone.addEventListener('click', function () {
        affiliateState.selected = {};
        renderAffiliateList(search ? search.value : '');
        updateAffiliateSummary();
        notifyAffiliateChanged();
      });
    }

    // 事件代理：checkbox 改動
    list.addEventListener('change', function (ev) {
      var t = ev.target;
      if (!t || !t.classList || !t.classList.contains('pbi-affiliate-item')) return;
      if (t.checked) affiliateState.selected[t.value] = true;
      else delete affiliateState.selected[t.value];
      updateAffiliateSummary();
      notifyAffiliateChanged();
    });

    updateAffiliateSummary();
    loadAffiliates();
  }

  // ------------------------------------------------ 按鈕與主流程

  var BTN_DEFAULT_HTML = null;

  function setBtnLoading(loading) {
    var btn = document.getElementById('btn-pbi-load-sales');
    if (!btn) return;
    if (BTN_DEFAULT_HTML === null) BTN_DEFAULT_HTML = btn.innerHTML;
    btn.disabled = !!loading;
    btn.textContent = loading ? '⏳ 正在從 Power BI 載入…' : BTN_DEFAULT_HTML;
  }

  async function runSalesAutoLoad(opts) {
    opts = opts || {};
    var fromEl = document.getElementById('pbi-date-from');
    var toEl = document.getElementById('pbi-date-to');
    var fromDate = parseDateInput(fromEl && fromEl.value);
    var toDate = parseDatetimeLocal(toEl && toEl.value);
    var isAuto = !!opts.auto;

    if (!fromDate || !toDate) {
      if (!isAuto && typeof showToast === 'function') showToast('請選擇開始日期與結束日期', 'error');
      return;
    }
    if (fromDate > toDate) {
      if (!isAuto && typeof showToast === 'function') showToast('開始日期不能晚於結束日期', 'error');
      return;
    }
    var affiliates = getSelectedAffiliates();
    if (affiliates.length === 0) {
      if (!isAuto && typeof showToast === 'function') showToast('請至少選擇一個 Affiliate', 'error');
      return;
    }
    if (!window.PBITokenBridge || typeof window.PBITokenBridge.getPresetJson !== 'function') {
      if (typeof showToast === 'function') {
        showToast('偵測唔到 EDD BI Token Bridge：請到 chrome://extensions 重新載入擴充功能後再 F5', 'error');
      }
      return;
    }
    if (typeof ensurePbiToken !== 'function') {
      if (typeof showToast === 'function') showToast('Bridge snippet 未完整載入', 'error');
      return;
    }

    var PL = window.PbiPageLoading;
    setBtnLoading(true);
    if (PL) PL.show('從 Power BI 載入銷售資料', '正在檢查登入…', 3);

    try {
      var token = await ensurePbiToken({
        foreground: true,
        closeOnCapture: true,
        onProgress: function (ev) {
          if (!PL) return;
          if (ev.stage === 'opening-powerbi') {
            PL.update('開啟 Power BI', '正在開啟分頁以取得登入 token…', 8);
          } else if (ev.stage === 'waiting-powerbi') {
            PL.update('等待 Power BI', '已開啟 Power BI，登入後會自動取得 token 並關閉分頁…', 15);
          }
        },
      });
      if (!token) throw new Error('無法取得 Power BI token，請先登入');

      if (PL) PL.update('讀取匯出範本', '套用所選日期與 ' + affiliates.length + ' 個 Affiliate…', 30);
      var presetRes = await window.PBITokenBridge.getPresetJson('sales-records');
      if (!presetRes || !presetRes.ok || !presetRes.payload) {
        throw new Error('無法載入 sales-records preset');
      }
      var body = patchSalesPayloadYears(presetRes.payload, fromDate, toDate);
      body = patchSalesPayloadAffiliates(body, affiliates);

      if (PL) PL.update('匯出銷售明細', 'Power BI 運算中（可能需數十秒）…', 45);
      var res = await window.PBITokenBridge.exportXlsx(body, { host: HOST });
      if (!res || !res.ok) {
        throw new Error((res && (res.error || res.status)) || '匯出失敗');
      }

      if (PL) PL.update('解析並篩選', '依選定日期範圍過濾列…', 80);
      var wb = XLSX.read(res.xlsxBase64, { type: 'base64' });
      var sheet = wb.Sheets[wb.SheetNames[0]];
      var rows = XLSX.utils.sheet_to_json(sheet, { defval: null, raw: true });
      var filtered = filterRowsByRange(rows, fromDate, toDate);
      if (filtered.length === 0) {
        throw new Error('選定區間內沒有資料列，請放大年度或日期範圍');
      }

      if (PL) PL.update('寫入儀表板', '準備 ' + filtered.length.toLocaleString() + ' 筆資料…', 90);
      var outWb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(outWb, XLSX.utils.json_to_sheet(filtered), 'Data');
      var outBytes = XLSX.write(outWb, { bookType: 'xlsx', type: 'array' });
      var file = new File([outBytes], 'TableDetail.xlsx', {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });

      var input = document.getElementById('file-input');
      if (!input) throw new Error('找不到檔案輸入框');
      var dt = new DataTransfer();
      dt.items.add(file);
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));

      if (PL) {
        PL.update('✓ 完成', '已載入 ' + filtered.length.toLocaleString() + ' 筆', 100);
        setTimeout(function () {
          PL.hide();
        }, 1200);
      }
      if (typeof showToast === 'function') {
        showToast('已從 Power BI 載入 ' + filtered.length.toLocaleString() + ' 筆銷售資料', 'success');
      }
    } catch (e) {
      if (PL) {
        PL.error('載入失敗', String((e && e.message) || e).slice(0, 120));
        setTimeout(function () {
          PL.hide();
        }, 6000);
      }
      if (typeof showToast === 'function') showToast(String((e && e.message) || e), 'error');
    } finally {
      setBtnLoading(false);
    }
  }
  window.runSalesAutoLoad = runSalesAutoLoad;

  // 公開俾其他流程（例如供需頁一鍵載入）套用同一套銷售表篩選邏輯：
  // 年份 DAX patch、Affiliate DAX patch、解析後嘅日期範圍過濾。
  window.PbiSalesPayloadPatch = {
    years: patchSalesPayloadYears,
    affiliates: patchSalesPayloadAffiliates,
    filterRows: filterRowsByRange,
  };

  // ------------------------------------------------ EDD BI Shell 整合
  var shellAutoTimer = null;

  function setDateInputs(fromVal, toVal) {
    var fromEl = document.getElementById('pbi-date-from');
    var toEl = document.getElementById('pbi-date-to');
    if (fromEl && typeof fromVal === 'string' && fromVal) fromEl.value = fromVal;
    if (toEl && typeof toVal === 'string' && toVal) toEl.value = toVal;
  }

  function handleShellFilter(data) {
    if (Array.isArray(data.affiliates)) {
      suppressChangeNotify = true;
      window.PbiAffiliateSetSelected(data.affiliates);
      suppressChangeNotify = false;
    }
    setDateInputs(data.dateFrom, data.dateTo);

    var reason = String(data.reason || '');
    if (reason.indexOf('auto') === 0) {
      clearTimeout(shellAutoTimer);
      shellAutoTimer = setTimeout(function () {
        if (getSelectedAffiliates().length === 0) return;
        runSalesAutoLoad({ auto: true });
      }, 800);
    } else {
      runSalesAutoLoad({ auto: true });
    }
  }

  window.addEventListener('message', function (ev) {
    var d = ev.data;
    if (!d || typeof d !== 'object') return;
    if (d.source !== 'edd-bi-shell') return;
    if (d.type === 'SHELL_FILTER') handleShellFilter(d);
  });

  function initDefaults() {
    var fromEl = document.getElementById('pbi-date-from');
    var toEl = document.getElementById('pbi-date-to');
    if (!fromEl || !toEl) return;
    var now = new Date();
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59);
    var day = now.getDate();
    var shifted = new Date(now.getFullYear(), now.getMonth() - 6, 1);
    var last = new Date(shifted.getFullYear(), shifted.getMonth() + 1, 0).getDate();
    shifted.setDate(Math.min(day, last));
    shifted.setHours(0, 0, 0, 0);
    fromEl.value = toDatetimeLocalValue(shifted);
    toEl.value = toDatetimeLocalValue(today);
  }

  function boot() {
    if (useSharedAffiliate) {
      if (typeof window.PbiDateSetDefaults === 'function') window.PbiDateSetDefaults(false);
      if (typeof window.PbiAffiliateBindUi === 'function') window.PbiAffiliateBindUi();
    } else {
      initDefaults();
      initAffiliateUi();
    }
    var btn = document.getElementById('btn-pbi-load-sales');
    if (btn) btn.addEventListener('click', runSalesAutoLoad);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();