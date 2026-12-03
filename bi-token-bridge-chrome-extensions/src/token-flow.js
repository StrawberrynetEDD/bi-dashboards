/**
 * token-flow.js — 純函數，唔依賴 chrome.*，方便寫單元測試。
 */

/**
 * 呢個分頁係唔係仍然喺 Microsoft 登入／Power BI 流程之內？
 *
 * 用途：使用者可能喺等 token 期間自己用同一個分頁去咗其他網站，
 * 咁就唔應該關佢（會整唔見佢開緊嘅嘢）。
 */
export function isTokenFlowUrl(url) {
  if (!url || typeof url !== 'string') return false;
  return /^https:\/\/([^/]*\.)?(powerbi\.com|microsoftonline\.com|live\.com|microsoft\.com)\//i.test(
    url
  );
}

/**
 * 統一 pending-close 記錄格式。
 * 舊版本只存 tabId（number），新版本存 { tabId, returnTabId, returnWindowId, addedAt }。
 */
export function normalisePendingEntries(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry) => (typeof entry === 'number' ? { tabId: entry } : entry))
    .filter((entry) => entry && entry.tabId != null);
}

/**
 * 由 pending 記錄揀「關完之後要切返去邊個分頁」。
 *
 * 條件：要有 returnTabId、唔可以等於自己（即係唔可以切去啱啱關咗嗰個）、
 * 亦唔可以係今次已經關咗嘅分頁。
 */
export function pickReturnTarget(entries, closedTabIds) {
  const closed = new Set(closedTabIds || []);
  for (const entry of entries || []) {
    if (entry.returnTabId == null) continue;
    if (entry.returnTabId === entry.tabId) continue;
    if (closed.has(entry.returnTabId)) continue;
    return entry;
  }
  return null;
}
