/**
 * 各平台業績儀表板 — 依日期區間從 Power BI 匯出銷售明細並餵給 #file-input。
 */
(function () {
  'use strict';

  var HOST = 'https://wabi-east-asia-a-primary-redirect.analysis.windows.net';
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

  var BTN_DEFAULT_HTML = null;

  function setBtnLoading(loading) {
    var btn = document.getElementById('btn-pbi-load-sales');
    if (!btn) return;
    if (BTN_DEFAULT_HTML === null) BTN_DEFAULT_HTML = btn.innerHTML;
    btn.disabled = !!loading;
    btn.textContent = loading ? '⏳ 正在從 Power BI 載入…' : BTN_DEFAULT_HTML;
  }

  async function runSalesAutoLoad() {
    var fromEl = document.getElementById('pbi-date-from');
    var toEl = document.getElementById('pbi-date-to');
    var fromDate = parseDateInput(fromEl && fromEl.value);
    var toDate = parseDatetimeLocal(toEl && toEl.value);

    if (!fromDate || !toDate) {
      if (typeof showToast === 'function') showToast('請選擇資料起日與迄日時間', 'error');
      return;
    }
    if (fromDate > toDate) {
      if (typeof showToast === 'function') showToast('起日不能晚於迄日', 'error');
      return;
    }
    if (!window.PBITokenBridge || typeof window.PBITokenBridge.getPresetJson !== 'function') {
      if (typeof showToast === 'function') {
        showToast('請安裝 EDD BI Token Bridge 並允許存取檔案網址', 'error');
      }
      return;
    }
    if (typeof ensurePbiToken !== 'function') {
      if (typeof showToast === 'function') showToast('Bridge snippet 未完整載入', 'error');
      return;
    }

    setBtnLoading(true);
    if (window.PbiPageLoading) {
      window.PbiPageLoading.show('從 Power BI 載入銷售資料', '正在檢查登入…');
    }

    try {
      var token = await ensurePbiToken({
        foreground: true,
        closeOnCapture: true,
        onProgress: function (ev) {
          if (ev.stage === 'waiting-powerbi' && window.PbiPageLoading) {
            window.PbiPageLoading.update('等待 Power BI', '已開啟 Power BI 攞 token，到手會自動關閉分頁…');
          }
        },
      });
      if (!token) throw new Error('無法取得 Power BI token，請先登入');

      if (window.PbiPageLoading) window.PbiPageLoading.update('讀取匯出範本', '套用所選日期…');
      var presetRes = await window.PBITokenBridge.getPresetJson('sales-records');
      if (!presetRes || !presetRes.ok || !presetRes.payload) {
        throw new Error('無法載入 sales-records preset');
      }
      var body = patchSalesPayloadYears(presetRes.payload, fromDate, toDate);

      if (window.PbiPageLoading) {
        window.PbiPageLoading.update('匯出銷售明細', 'Power BI 運算中（可能需數十秒）…');
      }
      var res = await window.PBITokenBridge.exportXlsx(body, { host: HOST });
      if (!res || !res.ok) {
        throw new Error((res && (res.error || res.status)) || '匯出失敗');
      }

      if (window.PbiPageLoading) window.PbiPageLoading.update('解析並篩選', '依選定日期範圍過濾列…');
      var wb = XLSX.read(res.xlsxBase64, { type: 'base64' });
      var sheet = wb.Sheets[wb.SheetNames[0]];
      var rows = XLSX.utils.sheet_to_json(sheet, { defval: null, raw: true });
      var filtered = filterRowsByRange(rows, fromDate, toDate);
      if (filtered.length === 0) {
        throw new Error('選定區間內沒有資料列，請放大年度或日期範圍');
      }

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

      if (window.PbiPageLoading) {
        window.PbiPageLoading.update('✓ 完成', '已載入 ' + filtered.length.toLocaleString() + ' 筆');
        setTimeout(function () {
          window.PbiPageLoading.hide();
        }, 1200);
      }
      if (typeof showToast === 'function') {
        showToast('已從 Power BI 載入 ' + filtered.length.toLocaleString() + ' 筆銷售資料', 'success');
      }
    } catch (e) {
      if (window.PbiPageLoading) {
        window.PbiPageLoading.error('載入失敗', String((e && e.message) || e).slice(0, 120));
        setTimeout(function () {
          window.PbiPageLoading.hide();
        }, 6000);
      }
      if (typeof showToast === 'function') showToast(String((e && e.message) || e), 'error');
    } finally {
      setBtnLoading(false);
    }
  }

  function initDefaults() {
    var fromEl = document.getElementById('pbi-date-from');
    var toEl = document.getElementById('pbi-date-to');
    if (!fromEl || !toEl) return;
    var now = new Date();
    var yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 23, 59);
    var from = new Date(yesterday.getFullYear() - 1, 0, 1);
    fromEl.value = toDateInputValue(from);
    toEl.value = toDatetimeLocalValue(yesterday);
  }

  function boot() {
    initDefaults();
    var btn = document.getElementById('btn-pbi-load-sales');
    if (btn) btn.addEventListener('click', runSalesAutoLoad);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();