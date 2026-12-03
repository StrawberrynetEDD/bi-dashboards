/**
 * 全頁 loading 遮罩 — 供 Power BI 自動取數／分析時顯示進度。
 */
(function () {
  'use strict';

  var OVERLAY_ID = 'pbi-loading-overlay';
  var STYLE_ID = 'pbi-loading-styles';

  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      '#' + OVERLAY_ID + '{',
      'position:fixed;inset:0;z-index:99999;',
      'background:rgba(15,23,42,.72);backdrop-filter:blur(4px);',
      'display:flex;align-items:center;justify-content:center;padding:24px;',
      'font-family:system-ui,-apple-system,sans-serif;',
      '}',
      '#' + OVERLAY_ID + ' .pbi-load-card{',
      'background:#fff;border-radius:16px;padding:32px 40px;max-width:420px;width:100%;',
      'box-shadow:0 25px 50px -12px rgba(0,0,0,.35);text-align:center;',
      '}',
      '#' + OVERLAY_ID + ' .pbi-spinner{',
      'width:48px;height:48px;margin:0 auto 16px;border:4px solid #e5e7eb;',
      'border-top-color:#2563eb;border-radius:50%;animation:pbi-spin .85s linear infinite;',
      '}',
      '@keyframes pbi-spin{to{transform:rotate(360deg)}}',
      '#' + OVERLAY_ID + ' .pbi-pct{font-size:34px;font-weight:800;color:#1e293b;line-height:1;margin:0 0 4px;font-variant-numeric:tabular-nums;}',
      '#' + OVERLAY_ID + ' .pbi-pct small{font-size:18px;font-weight:700;color:#64748b;}',
      '#' + OVERLAY_ID + ' .pbi-bar{width:100%;height:6px;background:#e5e7eb;border-radius:9999px;overflow:hidden;margin:0 0 18px;}',
      '#' + OVERLAY_ID + ' .pbi-bar-fill{height:100%;width:0%;background:linear-gradient(90deg,#4f46e5,#2563eb);border-radius:9999px;transition:width .3s ease;}',
      '#' + OVERLAY_ID + ' .pbi-title{font-size:18px;font-weight:700;color:#1e293b;margin:0 0 8px;}',
      '#' + OVERLAY_ID + ' .pbi-detail{font-size:14px;color:#64748b;margin:0;line-height:1.5;min-height:2.5em;}',
      '#' + OVERLAY_ID + '.pbi-error .pbi-spinner{border-top-color:#dc2626;display:none;}',
      '#' + OVERLAY_ID + '.pbi-error .pbi-pct,#' + OVERLAY_ID + '.pbi-error .pbi-bar{display:none;}',
      '#' + OVERLAY_ID + '.pbi-error .pbi-title{color:#dc2626;}',
    ].join('');
    document.head.appendChild(style);
  }

  function ensureOverlay() {
    ensureStyles();
    var el = document.getElementById(OVERLAY_ID);
    if (el) return el;
    el = document.createElement('div');
    el.id = OVERLAY_ID;
    el.setAttribute('role', 'alertdialog');
    el.setAttribute('aria-live', 'polite');
    el.setAttribute('aria-busy', 'true');
    el.innerHTML =
      '<div class="pbi-load-card">' +
      '<div class="pbi-spinner" aria-hidden="true"></div>' +
      '<p class="pbi-pct"><span id="pbi-load-pct">0</span><small>%</small></p>' +
      '<div class="pbi-bar"><div class="pbi-bar-fill" id="pbi-load-bar"></div></div>' +
      '<p class="pbi-title" id="pbi-load-title">載入中</p>' +
      '<p class="pbi-detail" id="pbi-load-detail"></p>' +
      '</div>';
    el.style.display = 'none';
    document.body.appendChild(el);
    return el;
  }

  function setPct(p) {
    if (typeof p !== 'number' || isNaN(p)) return;
    p = Math.max(0, Math.min(100, Math.round(p)));
    var pctEl = document.getElementById('pbi-load-pct');
    var barEl = document.getElementById('pbi-load-bar');
    if (pctEl) pctEl.textContent = String(p);
    if (barEl) barEl.style.width = p + '%';
  }

  window.PbiPageLoading = {
    show: function (title, detail, pct) {
      var el = ensureOverlay();
      el.classList.remove('pbi-error');
      el.style.display = 'flex';
      el.setAttribute('aria-busy', 'true');
      var t = document.getElementById('pbi-load-title');
      var d = document.getElementById('pbi-load-detail');
      if (t) t.textContent = title || '載入中';
      if (d) d.textContent = detail || '';
      setPct(typeof pct === 'number' ? pct : 0);
    },

    update: function (title, detail, pct) {
      var el = document.getElementById(OVERLAY_ID);
      if (!el || el.style.display === 'none') this.show(title, detail, pct);
      else {
        var t = document.getElementById('pbi-load-title');
        var d = document.getElementById('pbi-load-detail');
        if (title && t) t.textContent = title;
        if (detail !== undefined && d) d.textContent = detail;
        if (typeof pct === 'number') setPct(pct);
      }
    },

    setProgress: function (pct) { setPct(pct); },

    error: function (title, detail) {
      var el = ensureOverlay();
      el.classList.add('pbi-error');
      el.style.display = 'flex';
      this.update(title || '載入失敗', detail || '');
    },

    hide: function () {
      var el = document.getElementById(OVERLAY_ID);
      if (el) {
        el.style.display = 'none';
        el.classList.remove('pbi-error');
        el.setAttribute('aria-busy', 'false');
      }
    },

    isVisible: function () {
      var el = document.getElementById(OVERLAY_ID);
      return !!(el && el.style.display !== 'none');
    },
  };
})();