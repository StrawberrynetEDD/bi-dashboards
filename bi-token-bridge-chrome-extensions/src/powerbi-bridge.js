/**
 * powerbi-bridge.js — 隔離世界 (ISOLATED) 的 content script。
 *
 * 負責兩件事：
 *   1. 接收 inject-main.js 由頁面世界 postMessage 過來的 token，轉交 background。
 *   2. 在 Dashboard 同 extension 之間做橋（Dashboard 用 file:// 開，係 opaque
 *      origin，所以要靠 content script 在頁面內注入）。
 *
 * Token 一律即時轉發，唔會留在頁面變數或 window 上。
 */
(() => {
  const TAG = 'pbi-token-bridge';

  window.addEventListener('message', (event) => {
    // 只接受同一個 document 發出的訊息
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.source !== TAG) return;

    if (data.type === 'PBI_TOKEN') {
      chrome.runtime
        .sendMessage({
          type: 'PBI_TOKEN_CAPTURED',
          token: data.token,
          sourceUrl: data.sourceUrl,
          href: data.href,
          capturedAt: data.capturedAt,
        })
        .catch(() => {
          /* background 可能正在重啟，忽略 */
        });
      return;
    }

    if (data.type === 'PBI_HOOK_READY') {
      chrome.runtime.sendMessage({ type: 'PBI_HOOK_READY', href: data.href }).catch(() => {});
      return;
    }

    if (data.type === 'PBI_HARVEST_RESULT') {
      chrome.runtime.sendMessage({ type: 'PBI_HARVEST_RESULT', count: data.count }).catch(() => {});
    }
  });
})();
