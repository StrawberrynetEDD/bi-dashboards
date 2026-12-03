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

  function runAllDatasets(options) {
    if (typeof window.autoLoadAllDatasets !== 'function') {
      return Promise.reject(new Error('autoLoadAllDatasets 未載入（請確認 bridge snippet）'));
    }
    var opts = options || {};
    var useOverlay = opts.useOverlay !== false;
    if (useOverlay && window.PbiPageLoading) {
      window.PbiPageLoading.show('從 Power BI 載入資料', '準備中…', 0);
    }
    var merged = {
      includePq: opts.includePq !== false,
      autoAnalyze: opts.autoAnalyze !== false,
      foregroundToken: !!opts.foregroundToken,
      closeTokenTabOnCapture: !!opts.closeTokenTabOnCapture,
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
    if (document.getElementById('pbi-master-bar')) return true;
    var subtitle = document.querySelector('p.text-gray-500.mb-10');
    if (!subtitle) return false;

    var bar = document.createElement('div');
    bar.id = 'pbi-master-bar';
    bar.style.cssText = 'margin-bottom:28px;display:flex;flex-direction:column;align-items:center;gap:10px;';

    var mainBtn = document.createElement('button');
    mainBtn.type = 'button';
    mainBtn.id = 'pbi-auto-load-all-btn';
    mainBtn.textContent = '⚡ 一鍵從 Power BI 載入三表並分析';
    mainBtn.style.cssText = [
      'padding:16px 36px', 'background:linear-gradient(135deg,#4f46e5,#2563eb)', 'color:#fff',
      'border:none', 'border-radius:14px', 'font-weight:800', 'font-size:16px', 'cursor:pointer',
      'box-shadow:0 4px 14px rgba(37,99,235,.35)', 'width:100%', 'max-width:520px',
    ].join(';');

    var hint = document.createElement('p');
    hint.style.cssText = 'font-size:12px;color:#94a3b8;margin:0;text-align:center;max-width:520px;line-height:1.5;';
    hint.textContent = '手動上傳或拖曳檔案仍可用。按此鍵會向 Power BI 取銷售、庫存、PQ 並自動開始分析。';

    mainBtn.addEventListener('click', function () {
      if (mainBtn.disabled) return;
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
    return true;
  }

  function boot() {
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