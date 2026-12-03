/**
 * dashboard-bridge.js — 隔離世界的 content script，跑在本機 Dashboard (file://)。
 *
 * 做三件事：
 *   1. 把 dashboard-main.js 的請求轉去 background service worker。
 *   2. 代理 Power BI REST API（file:// 頁面 Origin 是 null，直接 fetch 一定被 CORS 攔）。
 *   3. 攔截 Dashboard 上「PowerBI」連結的點擊 —— 這是整個流程的起點：
 *      按下 → 開／切到已登入的 Power BI 分頁 → inject-main.js 在頁面內
 *      捕捉 Power BI 自己發出的 Authorization → 存起 → 推回 Dashboard。
 */
(() => {
  const TAG = 'pbi-token-bridge';
  const REQ = 'PBI_BRIDGE_REQUEST';
  const RES = 'PBI_BRIDGE_RESPONSE';
  const PUSH = 'PBI_BRIDGE_PUSH';

  function reply(id, result, error) {
    window.postMessage(
      { source: TAG, type: RES, id, result: error ? null : result, error: error || null },
      '*'
    );
  }

  async function handle(method, payload) {
    switch (method) {
      case 'GET_TOKEN':
        return chrome.runtime.sendMessage({ type: 'GET_TOKEN' });
      case 'GET_STATUS':
        return chrome.runtime.sendMessage({ type: 'GET_STATUS' });
      case 'REVERIFY':
        return chrome.runtime.sendMessage({ type: 'REVERIFY' });
      case 'OPEN_POWERBI':
        return chrome.runtime.sendMessage({
          type: 'OPEN_POWERBI',
          url: payload && payload.url ? payload.url : undefined,
          background: !!(payload && payload.background),
          closeOnCapture: !!(payload && payload.closeOnCapture),
          closeReused: !!(payload && payload.closeReused),
        });
      case 'API_FETCH':
        return chrome.runtime.sendMessage({
          type: 'API_FETCH',
          url: payload.url,
          method: payload.method,
          body: payload.body,
          headers: payload.headers,
        });
      case 'GET_PRESET_JSON':
        return chrome.runtime.sendMessage({
          type: 'GET_PRESET_JSON',
          payloadName: payload && payload.payloadName,
        });
      case 'CANCEL_PENDING_CLOSE':
        return chrome.runtime.sendMessage({ type: 'CANCEL_PENDING_CLOSE' });
      case 'FLUSH_PENDING_CLOSE':
        return chrome.runtime.sendMessage({ type: 'FLUSH_PENDING_CLOSE' });
      case 'FETCH_JSON':
        return chrome.runtime.sendMessage({
          type: 'FETCH_JSON',
          url: payload && payload.url,
        });
      case 'EXPORT_XLSX':
      case 'EXPORT_JSON':
      case 'SAVE_EXPORT_PAYLOAD':
      case 'LIST_EXPORT_PAYLOADS':
        return chrome.runtime.sendMessage({ ...payload, type: method });
      default:
        throw new Error(`未知的 method: ${method}`);
    }
  }

  window.addEventListener('message', async (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.source !== TAG) return;

    if (data.type === REQ) {
      try {
        const result = await handle(data.method, data.payload);
        reply(data.id, result, null);
      } catch (err) {
        reply(data.id, null, String(err && err.message ? err.message : err));
      }
      return;
    }

    if (data.type === 'PBI_DASHBOARD_READY') {
      chrome.runtime.sendMessage({ type: 'DASHBOARD_READY', href: data.href }).catch(() => {});
    }
  });

  // -------------------------------------------- background 要求再掃一次

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === 'PBI_HARVEST_REQUEST') {
      window.postMessage(
        { source: TAG, type: 'PBI_HARVEST_REQUEST', force: msg.force === true },
        '*'
      );
    }
  });

  // ---------------------------------------------------- 攔截 PowerBI 連結

  /**
   * Dashboard 上那幾條 Power BI 連結是普通 <a target="_blank">。
   * 我們改成由 extension 開分頁，一來可以確保用同一個已登入的分頁
   * （避免重複登入），二來可以由 background 統一處理。
   */
  function findPowerBiAnchor(node) {
    let el = node;
    while (el && el !== document) {
      if (el.tagName === 'A' && el.href && /(^https:\/\/[^/]*\.powerbi\.com\/)/i.test(el.href)) {
        return el;
      }
      el = el.parentNode;
    }
    return null;
  }

  document.addEventListener(
    'click',
    (event) => {
      if (event.defaultPrevented) return;
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey) return;

      const anchor = findPowerBiAnchor(event.target);
      if (!anchor) return;

      event.preventDefault();
      event.stopPropagation();

      chrome.runtime
        .sendMessage({ type: 'OPEN_POWERBI', url: anchor.href })
        .then((res) => {
          window.postMessage(
            {
              source: TAG,
              type: PUSH,
              event: 'powerbi-opened',
              payload: { ok: !!(res && res.ok), url: anchor.href },
            },
            '*'
          );
        })
        .catch(() => {});
    },
    true
  );

  // background 抓到新 token 時，主動推給 Dashboard
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === 'PBI_TOKEN_PUSH') {
      window.postMessage({ source: TAG, type: PUSH, event: 'token', payload: msg.payload }, '*');
    }
  });
})();
