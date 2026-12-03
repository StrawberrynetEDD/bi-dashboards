/**
 * 僅「一鍵」從 Power BI 載入三表並分析（唔會開頁自動載入）。
 */
(function () {
  'use strict';

  function log() {
    var args = ['%c[PBI]', 'color:#107c10;font-weight:bold'];
    for (var i = 0; i < arguments.length; i++) args.push(arguments[i]);
    console.log.apply(console, args);
  }

  // ---- 回報進度俾外層 shell（bi_shell.html）----
  function reportProgress(ev) {
    try {
      if (window.parent === window) return; // 唔係 iframe，直接略過
      var stage = ev && ev.stage;
      var label = (ev && ev.label) || '';
      var detail = ev && (ev.message || ev.reason || ev.error || '');
      var shellStage = null;
      var frac = 0;

      if (stage === 'token') shellStage = 'token';
      else if (stage === 'waiting-powerbi') shellStage = 'waiting-powerbi';
      else if (stage === 'dataset' || stage === 'exporting') {
        var l = label.toLowerCase();
        if (l.indexOf('銷售') !== -1 || l.indexOf('sales') !== -1) shellStage = 'exporting-sales';
        else if (l.indexOf('庫存') !== -1 || l.indexOf('inventory') !== -1) shellStage = 'exporting-inventory';
        else if (l.indexOf('pq') !== -1 || l.indexOf('在途') !== -1) shellStage = 'exporting-pq';
        else shellStage = 'exporting';
        if (stage === 'exporting') frac = 0.5;
        detail = detail || ('匯出：' + label);
      } else if (stage === 'parsing') shellStage = 'parsing';
      else if (stage === 'injecting') shellStage = 'injecting';
      else if (stage === 'analyzing' || stage === 'analyzing-running') shellStage = 'analyzing';
      else if (stage === 'done') { shellStage = 'done'; frac = 1; }
      else if (stage === 'dataset-done') { shellStage = 'exporting'; frac = 1; detail = '已完成：' + label; }

      if (!shellStage) return;
      window.parent.postMessage({
        source: 'edd-bi-shell',
        type: 'PROGRESS',
        view: 'supply',
        stage: shellStage,
        frac: frac,
        detail: detail,
      }, '*');
    } catch (e) { /* noop */ }
  }

  function progressToOverlay(ev) {
    if (!window.PbiPageLoading) return;
    var stage = ev && ev.stage;
    var label = (ev && ev.label) || (ev && ev.parent) || '';
    if (stage === 'token') window.PbiPageLoading.update('取得 Power BI 登入', '正在檢查 token…', 5);
    else if (stage === 'waiting-powerbi') {
      window.PbiPageLoading.update('等待 Power BI', '已開啟 Power BI，請確認已登入（或稍候自動捕捉 token）…', 12);
    } else if (stage === 'dataset') window.PbiPageLoading.update('匯出：' + (ev.label || ''), '向 Power BI 請求 Excel…（可能需數十秒）', 20);
    else if (stage === 'exporting') window.PbiPageLoading.update('匯出：' + label, '伺服器運算中…', 45);
    else if (stage === 'parsing') window.PbiPageLoading.update('解析 Excel', label, 62);
    else if (stage === 'injecting') window.PbiPageLoading.update('填入載入欄位', label, 74);
    else if (stage === 'dataset-done') window.PbiPageLoading.update('已完成：' + (ev.label || ''), (ev.rows != null ? ev.rows.toLocaleString() + ' 筆' : ''), 82);
    else if (stage === 'dataset-skipped') window.PbiPageLoading.update('略過：' + (ev.label || 'PQ'), ev.reason || ev.error || '', 82);
    else if (stage === 'analyzing' || stage === 'analyzing-running') {
      window.PbiPageLoading.update('運算分析', ev.message || '正在解析並關聯三表…', 92);
    } else if (stage === 'done') window.PbiPageLoading.update('完成', ev.message || '儀表板已就緒', 100);
  }

  // ---- 用全域篩選（頂部 ⚡ Power BI 全域篩選列）砌銷售記錄表嘅範圍掛勾 ----
  // 供頁第一張表「銷售記錄」同業績頁共用同一組 Affiliate + 日期範圍。
  function buildSalesScopeHooks() {
    var patch = window.PbiSalesPayloadPatch;
    if (!patch) return {};
    var fromEl = document.getElementById('pbi-date-from');
    var toEl = document.getElementById('pbi-date-to');
    var fromDate = null;
    var toDate = null;
    if (fromEl && fromEl.value) {
      var fp = fromEl.value.split('-');
      if (fp.length === 3) fromDate = new Date(+fp[0], +fp[1] - 1, +fp[2]);
    }
    if (toEl && toEl.value) {
      var td = new Date(toEl.value);
      if (!isNaN(td.getTime())) toDate = td;
    }
    var affiliates = [];
    if (typeof window.PbiAffiliateGetSelected === 'function') {
      try { affiliates = window.PbiAffiliateGetSelected() || []; } catch (e) { affiliates = []; }
    }

    var hooks = {};
    var hasDates = fromDate && toDate && fromDate <= toDate;
    if (hasDates || affiliates.length) {
      hooks.patchSalesPayload = function (payload) {
        var p = payload;
        if (hasDates && typeof patch.years === 'function') p = patch.years(p, fromDate, toDate);
        if (affiliates.length && typeof patch.affiliates === 'function') p = patch.affiliates(p, affiliates);
        return p;
      };
    }
    if (hasDates && typeof patch.filterRows === 'function') {
      hooks.filterSalesRows = function (rows) {
        return patch.filterRows(rows, fromDate, toDate);
      };
    }
    return hooks;
  }

  function runAllDatasets(options) {
    if (typeof window.autoLoadAllDatasets !== 'function') {
      return Promise.reject(new Error('autoLoadAllDatasets 未載入（請確認 bridge snippet）'));
    }
    var opts = options || {};
    var useOverlay = opts.useOverlay !== false;
    if (useOverlay && window.PbiPageLoading) {
      window.PbiPageLoading.show('從 Power BI 載入資料', '準備中…', 0);
    }
    var scopeHooks = buildSalesScopeHooks();
    var merged = {
      includePq: opts.includePq !== false,
      autoAnalyze: opts.autoAnalyze !== false,
      foregroundToken: !!opts.foregroundToken,
      closeTokenTabOnCapture: !!opts.closeTokenTabOnCapture,
      patchSalesPayload: scopeHooks.patchSalesPayload || null,
      filterSalesRows: scopeHooks.filterSalesRows || null,
      onProgress: function (ev) {
        progressToOverlay(ev);
        reportProgress(ev);
        if (typeof opts.onProgress === 'function') opts.onProgress(ev);
      },
    };
    return window
      .autoLoadAllDatasets(merged)
      .then(function (r) {
        if (useOverlay && window.PbiPageLoading) {
          window.PbiPageLoading.update('✓ 載入完成', '可開始使用儀表板', 100);
          setTimeout(function () {
            window.PbiPageLoading.hide();
          }, 1200);
        }
        return r;
      })
      .catch(function (e) {
        if (useOverlay && window.PbiPageLoading) {
          window.PbiPageLoading.error('載入失敗', String((e && e.message) || e).slice(0, 120));
          setTimeout(function () {
            window.PbiPageLoading.hide();
          }, 8000);
        }
        throw e;
      });
  }

  // ---- 篩選卡（日期範圍 + Affiliate）：插在一鍵掣上方 ----
  // 樣式對齊業績頁嗰組卡（p-4 rounded-xl bg-slate-50 border）。
  // 所有 ID 由 pbi-affiliate-filter.js 接管，呢度純粹係 HTML 容器。
  function buildFilterCard() {
    var wrap = document.createElement('div');
    wrap.id = 'pbi-scope-card';
    wrap.style.cssText = 'width:100%;max-width:640px;text-align:left;';
    wrap.innerHTML =
      '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:10px;">' +
        '<span style="display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;background:#e0e7ff;color:#3730a3;font-size:11px;font-weight:800;letter-spacing:.03em;">⚡ 篩選條件</span>' +
        '<span style="font-size:12px;color:#64748b;">以下範圍會套用到「銷售記錄」表</span>' +
      '</div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">' +
        '<div style="padding:12px;border-radius:12px;background:#f8fafc;border:1px solid #e2e8f0;">' +
          '<label for="pbi-date-from" style="display:block;font-size:11px;font-weight:800;color:#475569;margin-bottom:6px;">開始日期</label>' +
          '<input type="date" id="pbi-date-from" style="width:100%;border-radius:8px;border:1px solid #cbd5e1;padding:8px 10px;font-size:13px;color:#0f172a;background:#fff;outline:none;box-sizing:border-box;" />' +
        '</div>' +
        '<div style="padding:12px;border-radius:12px;background:#f8fafc;border:1px solid #e2e8f0;">' +
          '<label for="pbi-date-to" style="display:block;font-size:11px;font-weight:800;color:#475569;margin-bottom:6px;">結束日期</label>' +
          '<input type="datetime-local" id="pbi-date-to" style="width:100%;border-radius:8px;border:1px solid #cbd5e1;padding:8px 10px;font-size:13px;color:#0f172a;background:#fff;outline:none;box-sizing:border-box;" />' +
        '</div>' +
        '<div style="grid-column:1 / -1;position:relative;padding:12px;border-radius:12px;background:#f8fafc;border:1px solid #e2e8f0;" id="pbi-affiliate-wrapper">' +
          '<label style="display:block;font-size:11px;font-weight:800;color:#475569;margin-bottom:6px;">Affiliate（可多選）</label>' +
          '<button type="button" id="pbi-affiliate-toggle" aria-expanded="false" style="width:100%;display:inline-flex;align-items:center;justify-content:space-between;gap:8px;border-radius:8px;border:1px solid #cbd5e1;padding:8px 10px;font-size:13px;color:#0f172a;background:#fff;cursor:pointer;box-sizing:border-box;">' +
            '<span id="pbi-affiliate-summary" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:left;">載入 Affiliate 清單中…</span>' +
            '<svg style="width:14px;height:14px;color:#94a3b8;flex-shrink:0;" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" /></svg>' +
          '</button>' +
          '<div id="pbi-affiliate-panel" class="hidden" style="position:absolute;left:12px;right:12px;top:100%;margin-top:4px;border-radius:10px;border:1px solid #e2e8f0;background:#fff;box-shadow:0 12px 32px -8px rgba(15,23,42,.18);z-index:40;overflow:hidden;">' +
            '<div style="padding:8px;border-bottom:1px solid #f1f5f9;display:flex;align-items:center;gap:6px;">' +
              '<input type="text" id="pbi-affiliate-search" placeholder="搜尋 Affiliate…" style="flex:1;min-width:0;border-radius:6px;border:1px solid #cbd5e1;padding:6px 9px;font-size:12px;color:#0f172a;outline:none;box-sizing:border-box;" />' +
              '<button type="button" id="pbi-affiliate-all" style="flex-shrink:0;font-size:11px;font-weight:800;color:#2563eb;background:none;border:none;padding:6px 8px;cursor:pointer;" title="選取目前篩選出嘅全部">全選</button>' +
              '<button type="button" id="pbi-affiliate-none" style="flex-shrink:0;font-size:11px;font-weight:800;color:#64748b;background:none;border:none;padding:6px 8px;cursor:pointer;">清除</button>' +
            '</div>' +
            '<div id="pbi-affiliate-list" style="max-height:220px;overflow-y:auto;padding:6px;"></div>' +
            '<p id="pbi-affiliate-status" style="margin:0;padding:6px 12px;font-size:11px;color:#94a3b8;border-top:1px solid #f1f5f9;"></p>' +
          '</div>' +
        '</div>' +
      '</div>';
    return wrap;
  }

  function mountOneClickBar() {
    if (document.getElementById('pbi-master-bar')) return true;
    var subtitle = document.querySelector('p.text-gray-500.mb-10');
    if (!subtitle) return false;

    var bar = document.createElement('div');
    bar.id = 'pbi-master-bar';
    bar.style.cssText = 'margin-bottom:28px;display:flex;flex-direction:column;align-items:center;gap:14px;';

    // 篩選卡放最上，一鍵掣喺佢下面
    bar.appendChild(buildFilterCard());

    // hover/active 狀態用一次過 style tag（inline style 做唔到 pseudo-class）
    if (!document.getElementById('pbi-master-bar-style')) {
      var st = document.createElement('style');
      st.id = 'pbi-master-bar-style';
      st.textContent = '#pbi-auto-load-all-btn{transition:background .15s ease,box-shadow .15s ease,transform .05s ease}'
        + '#pbi-auto-load-all-btn:hover{background:linear-gradient(90deg,#4338ca,#1d4ed8);box-shadow:0 12px 20px -5px rgba(79,70,229,.45)}'
        + '#pbi-auto-load-all-btn:active{transform:scale(.99)}'
        + '#pbi-auto-load-all-btn:disabled{opacity:.75;cursor:wait}';
      document.head.appendChild(st);
    }

    var mainBtn = document.createElement('button');
    mainBtn.type = 'button';
    mainBtn.id = 'pbi-auto-load-all-btn';
    mainBtn.textContent = '⚡ 一鍵從 Power BI 載入三表並分析';
    mainBtn.style.cssText = [
      'padding:16px 36px', 'background:linear-gradient(90deg,#4f46e5,#2563eb)', 'color:#fff',
      'border:none', 'border-radius:12px', 'font-weight:800', 'font-size:16px', 'cursor:pointer',
      'box-shadow:0 10px 15px -3px rgba(79,70,229,.4)', 'width:100%', 'max-width:520px',
    ].join(';');

    var hint = document.createElement('p');
    hint.style.cssText = 'font-size:12px;color:#94a3b8;margin:0;text-align:center;max-width:520px;line-height:1.5;';
    hint.textContent = '手動上傳或拖曳檔案仍可用。上面嘅日期範圍同 Affiliate 會套用到「銷售記錄」表；庫存同 PQ 會全量載入。';

    mainBtn.addEventListener('click', function () {
      if (mainBtn.disabled) return;

      // 先驗證篩選（日期 + Affiliate），避免無意義地開 Power BI 分頁
      var range = typeof window.PbiDateGetRange === 'function' ? window.PbiDateGetRange() : null;
      if (range && (!range.from || !range.to)) {
        alert('請先選擇開始日期與結束日期');
        return;
      }
      if (range && range.from && range.to && range.from > range.to) {
        alert('開始日期不能晚於結束日期');
        return;
      }
      var affs = typeof window.PbiAffiliateGetSelected === 'function'
        ? window.PbiAffiliateGetSelected() : [];
      if (affs.length === 0) {
        alert('請至少選擇一個 Affiliate');
        var panel = document.getElementById('pbi-affiliate-panel');
        if (panel && panel.classList.contains('hidden')) {
          var tog = document.getElementById('pbi-affiliate-toggle');
          if (tog) tog.click();
        }
        return;
      }

      var orig = mainBtn.textContent;
      mainBtn.disabled = true;
      mainBtn.textContent = '⏳ 載入中…';

      runAllDatasets({ foregroundToken: true, closeTokenTabOnCapture: true, useOverlay: true })
        .then(function () {
          mainBtn.textContent = '✓ 完成';
          setTimeout(function () {
            mainBtn.textContent = orig;
            mainBtn.disabled = false;
          }, 4000);
        })
        .catch(function () {
          mainBtn.textContent = '✗ 請重試';
          setTimeout(function () {
            mainBtn.textContent = orig;
            mainBtn.disabled = false;
          }, 5000);
        });
    });

    bar.appendChild(mainBtn);
    bar.appendChild(hint);
    subtitle.parentNode.insertBefore(bar, subtitle.nextSibling);

    // 篩選卡係啱啱才插入 DOM，boot 時啲 input 仲未存在 → 喺度補做初始化：
    // 先還原上次存落嘅篩選，再補預設日期（預設只填空白格）
    restoreFilterState();
    if (typeof window.PbiDateSetDefaults === 'function') window.PbiDateSetDefaults(false);

    // Affiliate UI 喺 filter snippet 綁定時可能仲未見到此卡，補綁一次
    if (typeof window.PbiAffiliateBindUi === 'function') window.PbiAffiliateBindUi();

    return true;
  }

  // ------------------------------------------------ 篩選持久化
  // 只存「用戶揀咗嘅篩選」（日期 + Affiliate），唔存資料本身；
  // 資料持久化由供頁自己嗰套 EDD_SUPPLY_DASHBOARD_STATE_V1 負責。
  var FILTER_KEY = 'EDD_SUPPLY_FILTER_V1';

  function saveFilterState() {
    try {
      var range = typeof window.PbiDateGetRange === 'function' ? window.PbiDateGetRange() : null;
      var fromEl = document.getElementById('pbi-date-from');
      var toEl = document.getElementById('pbi-date-to');
      var payload = {
        dateFrom: (fromEl && fromEl.value) || '',
        dateTo: (toEl && toEl.value) || '',
        affiliates: typeof window.PbiAffiliateGetSelected === 'function'
          ? window.PbiAffiliateGetSelected() : [],
        savedAt: new Date().toISOString(),
      };
      localStorage.setItem(FILTER_KEY, JSON.stringify(payload));
    } catch (e) { /* quota / private mode：忽略 */ }
  }

  function restoreFilterState() {
    var raw;
    try { raw = localStorage.getItem(FILTER_KEY); } catch (e) { return; }
    if (!raw) return;
    var p;
    try { p = JSON.parse(raw); } catch (e) { return; }
    if (!p || typeof p !== 'object') return;

    var fromEl = document.getElementById('pbi-date-from');
    var toEl = document.getElementById('pbi-date-to');
    if (fromEl && p.dateFrom) fromEl.value = p.dateFrom;
    if (toEl && p.dateTo) toEl.value = p.dateTo;

    if (Array.isArray(p.affiliates) && p.affiliates.length) {
      // 清單可能未載入完，等 ready 才套用（否則 all 係空，勾唔到）
      var applySel = function () {
        if (typeof window.PbiAffiliateSuppressNotify === 'function') {
          window.PbiAffiliateSuppressNotify(true);
        }
        if (typeof window.PbiAffiliateSetSelected === 'function') {
          window.PbiAffiliateSetSelected(p.affiliates);
        }
        if (typeof window.PbiAffiliateSuppressNotify === 'function') {
          window.PbiAffiliateSuppressNotify(false);
        }
      };
      if (typeof window.PbiAffiliateWhenReady === 'function') {
        window.PbiAffiliateWhenReady(applySel);
      } else {
        applySel();
      }
    }
  }

  function boot() {
    // 先還原使用者上次揀嘅篩選，再入預設值（預設只會填空白格，唔會蓋過還原值）
    restoreFilterState();
    if (typeof window.PbiDateSetDefaults === 'function') window.PbiDateSetDefaults(false);

    // 任何篩選變動即存（Affiliate 由 filter snippet 經 onAffiliateChanged 通知）
    window.onAffiliateChanged = saveFilterState;
    window.onFilterDateChanged = saveFilterState;

    var tries = 0;
    var timer = setInterval(function () {
      tries++;
      if (mountOneClickBar() || tries > 80) {
        clearInterval(timer);
        if (tries <= 80) log('一鍵載入按鈕已掛上');
      }
    }, 250);

    // Vue 會喺 isDataLoaded 切換時成棵空狀態 DOM 拔掉重render，
    // 注入嘅按鈕會連舊樹一齊消失 → 用 MutationObserver 長期補掛
    var appRoot = document.getElementById('app') || document.body;
    var scheduled = false;
    new MutationObserver(function () {
      if (scheduled) return;
      scheduled = true;
      setTimeout(function () {
        scheduled = false;
        if (!document.getElementById('pbi-auto-load-all-btn')) mountOneClickBar();
      }, 100);
    }).observe(appRoot, { childList: true, subtree: true });
  }

  window.pbiRunAllDatasets = runAllDatasets;

  // ---- 外層 shell 觸發：供需只喺「明確載入」先至拉三表，唔會因篩選改動而載入 ----
  window.addEventListener('message', function (ev) {
    var d = ev.data;
    if (!d || typeof d !== 'object') return;
    if (d.source !== 'edd-bi-shell') return;
    if (d.type !== 'SHELL_FILTER') return;
    runAllDatasets({ foregroundToken: true, closeTokenTabOnCapture: true, useOverlay: true })
      .catch(function () { /* overlay 已顯示錯誤 */ });
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();