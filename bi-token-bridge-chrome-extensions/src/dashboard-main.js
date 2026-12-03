/**
 * dashboard-main.js — 注入到本機 Dashboard（file://）的「頁面世界」。
 *
 * 為 Dashboard 提供一個乾淨的 JS API：
 *
 *   await PBITokenBridge.getToken()   // => { ok, token, info, expired }
 *   await PBITokenBridge.getStatus()  // => 狀態摘要
 *   await PBITokenBridge.verify()     // => 即時打 API 驗一次
 *   PBITokenBridge.onToken(cb)        // 有新 token 時回呼
 *   PBITokenBridge.openPowerBI()      // 開／切到已登入的 Power BI 分頁
 *
 * 設計重點：所有真正的 chrome.* 呼叫都在隔離世界的 dashboard-bridge.js，
 * 這裡只用 postMessage，所以 Dashboard 本身唔需要任何 extension 權限認知。
 */
(() => {
  const TAG = 'pbi-token-bridge';
  const REQ = 'PBI_BRIDGE_REQUEST';
  const RES = 'PBI_BRIDGE_RESPONSE';
  const PUSH = 'PBI_BRIDGE_PUSH';

  let seq = 0;
  const pending = new Map();
  const tokenListeners = new Set();

  /** 一般呼叫的超時 */
  const DEFAULT_TIMEOUT = 8000;

  /**
   * 匯出 xlsx 可能超過 30 秒（24k 筆產品資料約 30–45 秒），
   * 而且 base64 傳遞也要時間，所以給獨立、寬鬆得多的超時。
   */
  const LONG_TIMEOUT_METHODS = new Set(['EXPORT_XLSX', 'EXPORT_JSON']);
  const LONG_TIMEOUT = 180000;

  function call(method, payload) {
    return new Promise((resolve, reject) => {
      const id = ++seq;
      const timeoutMs = LONG_TIMEOUT_METHODS.has(method) ? LONG_TIMEOUT : DEFAULT_TIMEOUT;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(
          new Error(
            `PBITokenBridge: ${method} 超時（${Math.round(timeoutMs / 1000)} 秒）。` +
              'extension 可能未載入、未允許檔案網址存取，或匯出太慢。'
          )
        );
      }, timeoutMs);

      pending.set(id, { resolve, reject, timer });

      window.postMessage({ source: TAG, type: REQ, id, method, payload: payload || null }, '*');
    });
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.source !== TAG) return;

    if (data.type === RES && pending.has(data.id)) {
      const { resolve, reject, timer } = pending.get(data.id);
      clearTimeout(timer);
      pending.delete(data.id);
      if (data.error) reject(new Error(data.error));
      else resolve(data.result);
      return;
    }

    if (data.type === PUSH && data.event === 'token') {
      for (const fn of tokenListeners) {
        try {
          fn(data.payload);
        } catch {
          /* noop */
        }
      }
    }
  });

  window.PBITokenBridge = {
    version: '1.1.0',

    /** 取目前的 access token（若過期會標記 expired: true，但仍然回傳） */
    getToken: () => call('GET_TOKEN'),

    /** 取狀態摘要，不會回傳完整 token 以外的敏感資料 */
    getStatus: () => call('GET_STATUS'),

    /** 即時向 api.powerbi.com 驗證目前 token */
    verify: () => call('REVERIFY'),

    /**
     * 開／切換到 Power BI 分頁（讓你在那裡登入並產生 token）。
     * 可傳字串 url，或物件：
     *   { url, background: true }      — 背景開，唔搶焦點
     *   { url, closeOnCapture: true }  — 攞到新 token 後自動關閉「新開」嘅分頁
     */
    openPowerBI: (opts) =>
      call('OPEN_POWERBI', typeof opts === 'string' ? { url: opts } : opts || {}),

    /** 立即取用最新 token（等同 getToken，語意更清楚） */
    fetchNow: () => call('GET_TOKEN'),

    /**
     * 取消「攞到 token 就自動關閉 Power BI 分頁」嘅等待。
     * 超時放棄時呼叫，避免之後突然關掉使用者已經開始用嘅分頁。
     */
    cancelPendingClose: () => call('CANCEL_PENDING_CLOSE'),

    /**
     * 已攞到 token，要求 extension 即刻收尾（關閉 Power BI 分頁並切返嚟）。
     * 內部會重試，處理 Power BI 分頁仲喺跳轉中嘅情況。
     */
    flushPendingClose: () => call('FLUSH_PENDING_CLOSE'),

    /** 直接用 token 打 Power BI REST API；CORS 由 extension 代理處理 */
    apiFetch: (pathOrUrl, init) =>
      call('API_FETCH', {
        url: pathOrUrl,
        method: (init && init.method) || 'GET',
        body: (init && init.body) || null,
        headers: (init && init.headers) || null,
      }),

    /**
     * 匯出 xlsx。走 Power BI UI 自己用的 /export/xlsx 端點（非官方）。
     *
     * 回傳 { ok, status, xlsxBase64, bytes, filename }。
     * xlsxBase64 可直接餵給 SheetJS：XLSX.read(b64, { type: 'base64' })
     */
    exportXlsx: (payload, opts) =>
      call('EXPORT_XLSX', {
        payload,
        payloadName: (opts && opts.payloadName) || null,
        host: (opts && opts.host) || null,
      }),

    /** 匯出並在 background 用 SheetJS 解成 JSON 列，直接回傳陣列 */
    exportJson: (payload, opts) =>
      call('EXPORT_JSON', {
        payload,
        payloadName: (opts && opts.payloadName) || null,
        host: (opts && opts.host) || null,
      }),

    /** 把 payload 存起來，下次只需名字（固定 payload 錄一次就夠） */
    saveExportPayload: (name, payload) => call('SAVE_EXPORT_PAYLOAD', { name, payload }),

    /** 列出已儲存的 payload 名字 */
    listExportPayloads: () => call('LIST_EXPORT_PAYLOADS'),

    /** 讀取內建 preset 的完整 JSON（可在頁面改 Year 等篩選後再 exportXlsx） */
    getPresetJson: (name) => call('GET_PRESET_JSON', { payloadName: name }),

    /**
     * 代理 fetch 白名單內部 JSON API（唔需要 PBI token）。
     * file:// 頁面 Origin 是 null 會被 CORS 攔；白名單由 background 控制。
     */
    fetchJson: (url) => call('FETCH_JSON', { url }),

    /** 用已儲存的 payload 匯出成 JSON */
    exportByName: (name, opts) =>
      call('EXPORT_JSON', { payloadName: name, host: (opts && opts.host) || null }),

    /** 訂閱 token 更新；回傳取消訂閱函式 */
    onToken(fn) {
      if (typeof fn !== 'function') return () => {};
      tokenListeners.add(fn);
      return () => tokenListeners.delete(fn);
    },
  };

  // 通知隔離世界：橋已就緒
  window.postMessage({ source: TAG, type: 'PBI_DASHBOARD_READY', href: location.href }, '*');
})();
