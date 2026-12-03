/**
 * pbi-sales-scope.js — 把「日期範圍 + Affiliate」套用到銷售記錄表嘅查詢 payload
 *
 * 為什麼要獨立一支：供需頁「銷售記錄」同業績頁係同一張 Power BI 表，
 * 兩邊都要用同一套 patch 邏輯（改 DAX 的 Year / AffiliateName 篩選、匯出後再逐行過濾）。
 * 業績頁那份內嵌喺 pbi-sales-performance-autoload.js；供需頁唔會載入嗰支
 * （嗰支會綁 #btn-pbi-load-sales 同自己一套 Affiliate 狀態），所以喺呢度提供
 * 同樣嘅純函式版本，零狀態、零 DOM 依賴。
 *
 * 對外 API：
 *   PbiSalesPayloadPatch.years(payload, fromDate, toDate)
 *   PbiSalesPayloadPatch.affiliates(payload, names)
 *   PbiSalesPayloadPatch.filterRows(rows, fromDate, toDate)
 */
(function () {
  'use strict';

  if (window.PbiSalesPayloadPatch && typeof window.PbiSalesPayloadPatch.years === 'function') {
    return; // 已經有（例如業績頁自己嗰份），唔好覆寫
  }

  var MONTH_ORDER = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];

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
    return abbrIdx !== -1 ? MONTH_ORDER[abbrIdx] : null;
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

  function queryOf(payload) {
    var q = payload &&
      payload.executeSemanticQueryRequest &&
      payload.executeSemanticQueryRequest.queries &&
      payload.executeSemanticQueryRequest.queries[0] &&
      payload.executeSemanticQueryRequest.queries[0].Query &&
      payload.executeSemanticQueryRequest.queries[0].Query.Commands &&
      payload.executeSemanticQueryRequest.queries[0].Query.Commands[0] &&
      payload.executeSemanticQueryRequest.queries[0].Query.Commands[0].SemanticQueryDataShapeCommand &&
      payload.executeSemanticQueryRequest.queries[0].Query.Commands[0].SemanticQueryDataShapeCommand.Query;
    return q || null;
  }

  function exportCommandOf(payload) {
    var cmds = payload &&
      payload.executeSemanticQueryRequest &&
      payload.executeSemanticQueryRequest.queries &&
      payload.executeSemanticQueryRequest.queries[0] &&
      payload.executeSemanticQueryRequest.queries[0].Query &&
      payload.executeSemanticQueryRequest.queries[0].Query.Commands;
    return (cmds && cmds[1]) || null;
  }

  function patchYears(payload, fromDate, toDate) {
    var clone = JSON.parse(JSON.stringify(payload));
    var years = yearsInRange(fromDate, toDate);
    var q = queryOf(clone);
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

    var exportCmd = exportCommandOf(clone);
    if (exportCmd && exportCmd.ExportDataCommand && exportCmd.ExportDataCommand.FiltersDescription) {
      exportCmd.ExportDataCommand.FiltersDescription =
        exportCmd.ExportDataCommand.FiltersDescription.replace(
          /Year is \d+/,
          'Year is ' + years.join(' or ')
        );
    }
    return clone;
  }

  /** DAX 字串 literal：外層單引號、內部單引號雙寫 */
  function toDaxStringLiteral(name) {
    return "'" + String(name).replace(/'/g, "''") + "'";
  }

  function patchAffiliates(payload, names) {
    if (!Array.isArray(names) || names.length === 0) return payload;
    var clone = JSON.parse(JSON.stringify(payload));
    var q = queryOf(clone);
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

    var exportCmd = exportCommandOf(clone);
    if (exportCmd && exportCmd.ExportDataCommand && exportCmd.ExportDataCommand.FiltersDescription) {
      exportCmd.ExportDataCommand.FiltersDescription =
        exportCmd.ExportDataCommand.FiltersDescription.replace(
          /AffiliateName is [^\n]*/,
          'AffiliateName is ' + names.join(', ')
        );
    }
    return clone;
  }

  function filterRows(rows, fromDate, toDate) {
    var fromYm = fromDate.getFullYear() * 100 + (fromDate.getMonth() + 1);
    var toYm = toDate.getFullYear() * 100 + (toDate.getMonth() + 1);
    return (rows || []).filter(function (row) {
      var year = parseInt(String(row.Year || row['年度'] || '').trim(), 10);
      var month = normalizeMonth(row.Month || row['月份']);
      var key = ymKey(year, month);
      if (key == null) return false;
      return key >= fromYm && key <= toYm;
    });
  }

  window.PbiSalesPayloadPatch = {
    years: patchYears,
    affiliates: patchAffiliates,
    filterRows: filterRows,
  };
})();
