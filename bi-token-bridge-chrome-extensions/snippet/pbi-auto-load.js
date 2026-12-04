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
      var rawFrom = fromEl.value;
      if (rawFrom.indexOf('T') !== -1) {
        var fd = new Date(rawFrom);
        if (!isNaN(fd.getTime())) fromDate = fd;
      } else {
        var fp = rawFrom.split('-');
        if (fp.length === 3) fromDate = new Date(+fp[0], +fp[1] - 1, +fp[2]);
      }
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

  function mountOneClickBar() {
    var mainBtn = document.getElementById('pbi-auto-load-all-btn');
    if (!mainBtn) return false;
    if (mainBtn.getAttribute('data-pbi-bound') === '1') return true;
    mainBtn.setAttribute('data-pbi-bound', '1');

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

    if (typeof window.PbiDateSetDefaults === 'function') window.PbiDateSetDefaults(false);
    if (typeof window.PbiAffiliateBindUi === 'function') window.PbiAffiliateBindUi();

    return true;
  }

  function boot() {
    if (typeof window.PbiDateSetDefaults === 'function') window.PbiDateSetDefaults(false);

    var tries = 0;
    var timer = setInterval(function () {
      tries++;
      if (mountOneClickBar() || tries > 80) {
        clearInterval(timer);
        if (tries <= 80) log('一鍵載入按鈕已掛上');
      }
    }, 250);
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