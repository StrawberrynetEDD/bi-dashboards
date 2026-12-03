/**
 * background.js — service worker。
 *
 * 職責：
 *   - 收集擷取到的 Power BI access token（chrome.storage.local）
 *   - 解出 JWT 的 exp / upn / tid，判斷幾時過期
 *   - 用 api.powerbi.com 實測，只保留真正可用的 token
 *   - 向 Dashboard（file:// 頁面）提供 token，並主動推送
 *
 * 安全取態：token 只留在本機 chrome.storage，唔會送去任何第三方。
 */

import { describeToken, isPowerBiAudience } from './jwt.js';
import { postExport, toBase64, normaliseHost } from './exporter.js';
import { isTokenFlowUrl, normalisePendingEntries, pickReturnTarget } from './token-flow.js';
import { EXTENSION_VERSION } from './version.js';

const STORE_PAYLOADS = 'exportPayloads';

/** 內建 preset，隨 extension 一起發佈；使用者不需錄製即可用 */
const PRESET_FILES = {
  'product-list': 'presets/product-list.json',
  'sales-records': 'presets/sales-records.json',
  'pq-report': 'presets/pq-report.json',
};

const STORE_KEY = 'pbiToken';
const STORE_HISTORY = 'pbiTokenHistory';
const HISTORY_LIMIT = 10;

const PBI_API = 'https://api.powerbi.com';

/**
 * FETCH_JSON 免 token 代理嘅主機白名單。
 * Dashboard 以 file:// 開啟時 Origin 是 null，fetch 內部 API 會被 CORS 攔；
 * 但唔可以開放任意 URL，否則任何 file:// 頁面都可以借 extension 做開放代理。
 */
const FETCH_JSON_ALLOWED_HOSTS = new Set(['s42.strawberrynet.com']);

// -------------------------------------------------------------- storage

async function readState() {
  return chrome.storage.local.get([STORE_KEY, STORE_HISTORY]);
}

// --------------------------------------------------------------- verify

/**
 * 用 /v1.0/myorg/groups 做一次最輕量的呼叫，確認 token 真係可用。
 * 200 = 可用；401 = 過期或無效；403 = 有效但無權限（仍算拎到 token）。
 */
async function verifyToken(token) {
  try {
    const res = await fetch(`${PBI_API}/v1.0/myorg/groups`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    });

    const body = res.ok ? await res.json().catch(() => null) : null;

    return {
      ok: res.status === 200,
      status: res.status,
      workspaceCount: body && Array.isArray(body.value) ? body.value.length : null,
      checkedAt: Date.now(),
      error:
        res.status === 401
          ? 'Token 被拒絕（可能已過期或非 Power BI resource）'
          : res.status === 403
            ? 'Token 有效，但帳號無 Power BI API 權限'
            : res.ok
              ? null
              : `API 回應 ${res.status}`,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: String(err && err.message ? err.message : err),
      checkedAt: Date.now(),
    };
  }
}

// ---------------------------------------------------------------- save

/** 序號化，避免多個 token 同時到齊時互相覆蓋 */
let saveChain = Promise.resolve();

/**
 * 收到候選 token。
 *
 * 實際使用時 Power BI 一頁會同時出現多個 token（不同 scope、不同生命週期）。
 * 如果不加節制，每個都會打一次 API 驗證，很快就會被 throttled。
 * 所以：
 *   - 已有一個「實測有效且更長命」的 token → 直接丟棄新的，不浪費請求
 *   - 相同的 token → 直接丟棄
 *   - 其餘才逐個驗證（並且是序列執行，不是並行）
 */
function saveToken(payload) {
  const next = saveChain.then(() => saveTokenInner(payload)).catch((err) => ({
    accepted: false,
    reason: 'error',
    error: String(err && err.message ? err.message : err),
  }));
  // 讓鏈條不會因為單次失敗而斷掉
  saveChain = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

async function saveTokenInner({ token, sourceUrl, href, capturedAt, force }) {
  if (!token || typeof token !== 'string') return { accepted: false, reason: 'empty' };

  const info = describeToken(token);
  if (info.reason === 'not-a-jwt') return { accepted: false, reason: 'not-a-jwt' };
  if (!info.valid) return { accepted: false, reason: 'expired' };

  // 其他 Microsoft 服務（Graph / SharePoint / Teams）的 token 對 Power BI 一律無效，
  // 早一步濾掉可以避免無謂的 API 呼叫，也避免蓋掉已經可用的 token。
  if (!isPowerBiAudience(info.claims)) {
    return { accepted: false, reason: 'not-pbi-audience', info };
  }

  const { [STORE_KEY]: current } = await readState();

  if (current && current.token === token) {
    return { accepted: false, reason: 'duplicate' };
  }

  // 現有 token 仍然可用，而且比新的活得更久 → 新的沒有價值。
  // 但如果是使用者主動貼上（force），就尊重使用者的選擇。
  if (
    !force &&
    current &&
    current.verify &&
    current.verify.ok &&
    current.info &&
    current.info.expiresAtMs &&
    info.expiresAtMs &&
    current.info.expiresAtMs >= info.expiresAtMs
  ) {
    return { accepted: false, reason: 'existing-better' };
  }

  const verify = await verifyToken(token);

  const record = {
    token,
    info,
    verify,
    sourceUrl: sourceUrl || '',
    href: href || '',
    capturedAt: capturedAt || Date.now(),
    savedAt: Date.now(),
  };

  // 現有 token 仍可用，而新的實測失敗 → 不要蓋掉
  if (current && current.verify && current.verify.ok && !verify.ok) {
    return { accepted: false, reason: 'existing-better', info, verify };
  }

  const { [STORE_HISTORY]: history = [] } = await readState();
  const nextHistory = [
    {
      token,
      sourceUrl: record.sourceUrl,
      expiresAtMs: info.expiresAtMs,
      capturedAt: record.capturedAt,
      apiOk: verify.ok,
    },
    ...history.filter((h) => h.token !== token),
  ].slice(0, HISTORY_LIMIT);

  await chrome.storage.local.set({ [STORE_KEY]: record, [STORE_HISTORY]: nextHistory });

  await broadcastToken(record);

  return { accepted: true, info, verify };
}

/** 把新 token 推去所有 Dashboard 分頁（本機檔案、localhost，或已部署嘅 s42） */
async function broadcastToken(record) {
  try {
    const tabs = await chrome.tabs.query({
      url: ['file:///*', 'http://localhost/*', 'http://127.0.0.1/*', 'https://s42.strawberrynet.com/*'],
    });
    for (const tab of tabs) {
      if (tab.id == null) continue;
      chrome.tabs
        .sendMessage(tab.id, {
          type: 'PBI_TOKEN_PUSH',
          payload: { token: record.token, info: record.info, capturedAt: record.capturedAt },
        })
        .catch(() => {
          /* 該分頁沒有 bridge，忽略 */
        });
    }
  } catch {
    /* noop */
  }
}

/**
 * 「NO_TOKEN 自救」流程：等緊攞到 token 後自動關閉嘅分頁 id。
 *
 * 一定要存 chrome.storage.session，唔可以存記憶體 —— MV3 service worker
 * 喺等待 Power BI 分頁載入嘅幾十秒內會被 Chrome 休眠，記憶體狀態會散。
 * storage.session 可以跨休眠保留（瀏覽器重啟先清）。
 *
 * closeOnCapture 時，今次開到或切去嘅嗰個 Power BI 分頁都會關。
 */
const PENDING_CLOSE_KEY = 'pendingCloseTabs';

/** 超過呢個時間嘅待關記錄唔再處理（避免影響之後嘅操作） */
const PENDING_CLOSE_MAX_AGE_MS = 5 * 60 * 1000;

/**
 * 登記一個「token 到手就關」嘅分頁。
 * returnTabId / returnWindowId = 關閉後要切返去嘅 Dashboard 分頁。
 */
async function addPendingClose(entry) {
  if (!entry || entry.tabId == null) return;
  const { [PENDING_CLOSE_KEY]: raw = [] } = await chrome.storage.session.get(PENDING_CLOSE_KEY);
  const rest = normalisePendingEntries(raw).filter((e) => e.tabId !== entry.tabId);
  rest.push({
    tabId: entry.tabId,
    returnTabId: entry.returnTabId == null ? null : entry.returnTabId,
    returnWindowId: entry.returnWindowId == null ? null : entry.returnWindowId,
    addedAt: Date.now(),
  });
  await chrome.storage.session.set({ [PENDING_CLOSE_KEY]: rest });
}

/**
 * 切返去某個分頁（連視窗一齊聚焦）
 */
async function focusTab(tabId, windowId) {
  if (tabId == null) return;
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab) return;
  try {
    await chrome.tabs.update(tabId, { active: true });
  } catch {
    /* 分頁可能已被關 */
  }
  const winId = tab.windowId != null ? tab.windowId : windowId;
  if (winId != null) {
    try {
      await chrome.windows.update(winId, { focused: true });
    } catch {
      /* 視窗可能已被關 */
    }
  }
}

/**
 * 只要而家有可用 token，就關晒所有待關閉分頁，並把焦點交返 Dashboard。
 *
 * 注意：呼叫端一定要 await 呢個函數（唔可以 fire-and-forget），
 * MV3 service worker 喺事件處理完之後會休眠，未完成嘅 tabs.remove 會直接消失。
 */
let drainChain = Promise.resolve();

function drainPendingCloseTabsIfTokenUsable() {
  const next = drainChain.then(() => drainInner()).catch(() => undefined);
  drainChain = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

async function drainInner() {
  const { [PENDING_CLOSE_KEY]: raw = [] } = await chrome.storage.session.get(PENDING_CLOSE_KEY);
  const entries = normalisePendingEntries(raw);
  if (entries.length === 0) return { pending: 0, closed: 0 };

  // 太舊嘅記錄（超過 5 分鐘）唔再處理，避免影響之後嘅操作
  const now = Date.now();
  const fresh = entries.filter((e) => !e.addedAt || now - e.addedAt < PENDING_CLOSE_MAX_AGE_MS);
  if (fresh.length !== entries.length) {
    await chrome.storage.session.set({ [PENDING_CLOSE_KEY]: fresh });
  }
  if (fresh.length === 0) return { pending: 0, closed: 0 };

  const { [STORE_KEY]: current } = await readState();
  if (!current || !current.token) return { pending: fresh.length, closed: 0 };
  const info = current.info || describeToken(current.token);
  const usable = !info.expiresAtMs || info.expiresAtMs > Date.now();
  if (!usable) return { pending: fresh.length, closed: 0 };

  const remaining = [];
  const closedIds = [];
  for (const entry of fresh) {
    const tab = await chrome.tabs.get(entry.tabId).catch(() => null);
    if (!tab) continue; // 分頁已經冇咗，唔需要再跟

    const url = tab.pendingUrl || tab.url || '';
    // 仲喺跳轉中（url 未定）→ 留住記錄，下次 heartbeat 再試，
    // 唔可以當成「使用者已經去咗其他網站」而放棄關閉。
    if (!url || url === 'about:blank') {
      remaining.push(entry);
      continue;
    }
    // 已確定離開登入／Power BI 流程 → 使用者自己用咗呢個分頁，唔關
    if (!isTokenFlowUrl(url)) continue;

    try {
      await chrome.tabs.remove(entry.tabId);
      closedIds.push(entry.tabId);
    } catch {
      /* 分頁可能已被使用者關咗 */
    }
  }

  if (remaining.length) {
    await chrome.storage.session.set({ [PENDING_CLOSE_KEY]: remaining });
  } else {
    await chrome.storage.session.remove(PENDING_CLOSE_KEY);
  }

  // 真係有關過分頁先切返 Dashboard；冇關就唔好搶焦點。
  if (closedIds.length === 0) return { pending: remaining.length, closed: 0 };
  const returnTarget = pickReturnTarget(fresh, closedIds);
  if (returnTarget) await focusTab(returnTarget.returnTabId, returnTarget.returnWindowId);
  return { pending: remaining.length, closed: closedIds.length };
}

/** 叫所有 Power BI 分頁再掃一次 storage；force=true 時連已回報過的也重送 */
async function requestHarvest(force) {
  try {
    const tabs = await chrome.tabs.query({ url: 'https://*.powerbi.com/*' });
    for (const tab of tabs) {
      if (tab.id == null) continue;
      chrome.tabs
        .sendMessage(tab.id, { type: 'PBI_HARVEST_REQUEST', force: force === true })
        .catch(() => {});
    }
    return tabs.length;
  } catch {
    return 0;
  }
}

// ------------------------------------------------------------- routing

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg.type !== 'string') return;

  (async () => {
    switch (msg.type) {
      case 'PBI_TOKEN_CAPTURED': {
        const result = await saveToken(msg);
        // 唔局限「新接受」：duplicate / existing-better 都代表而家有可用 token
        // 一定要喺 sendResponse 之前 await 完 —— sendResponse 之後 service worker 可能即刻休眠
        await drainPendingCloseTabsIfTokenUsable();
        sendResponse({ ok: result.accepted, ...result });
        break;
      }

      case 'PBI_HARVEST_REQUEST': {
        const count = await requestHarvest(msg.force === true);
        sendResponse({ ok: true, tabs: count });
        break;
      }

      case 'GET_TOKEN': {
        const { [STORE_KEY]: record } = await readState();
        if (!record) {
          sendResponse({ ok: false, error: 'NO_TOKEN' });
          return;
        }
        // 心跳式自癒：Dashboard 每 2 秒輪詢一次，順手清走未關嘅 Power BI 分頁。
        // 呢個係 PBI_TOKEN_CAPTURED 之外嘅保險，就算上次 drain 被中斷都會補救到。
        await drainPendingCloseTabsIfTokenUsable();
        const info = record.info || describeToken(record.token);
        const expired = info.expiresAtMs != null && info.expiresAtMs <= Date.now();
        sendResponse({
          ok: true,
          token: record.token,
          info,
          expired,
          verify: record.verify || null,
          capturedAt: record.capturedAt,
        });
        break;
      }

      case 'GET_STATUS': {
        const { [STORE_KEY]: record, [STORE_HISTORY]: history = [] } = await readState();
        sendResponse({
          ok: true,
          version: EXTENSION_VERSION,
          hasToken: Boolean(record),
          token: record ? record.token : null,
          info: record ? record.info : null,
          verify: record ? record.verify || null : null,
          capturedAt: record ? record.capturedAt : null,
          historyCount: history.length,
        });
        break;
      }

      case 'REVERIFY': {
        const { [STORE_KEY]: record } = await readState();
        if (!record) {
          sendResponse({ ok: false, error: 'NO_TOKEN' });
          return;
        }
        const verify = await verifyToken(record.token);
        await chrome.storage.local.set({ [STORE_KEY]: { ...record, verify } });
        sendResponse({ ok: true, verify });
        break;
      }

      case 'CLEAR_TOKEN': {
        await chrome.storage.local.remove([STORE_KEY, STORE_HISTORY]);
        await chrome.storage.session.remove(PENDING_CLOSE_KEY);
        sendResponse({ ok: true });
        break;
      }

      /**
       * Dashboard 放棄等 token（超時）時呼叫：
       * 唔好之後突然關閉使用者已經開始用嘅 Power BI 分頁。
       */
      case 'CANCEL_PENDING_CLOSE': {
        await chrome.storage.session.remove(PENDING_CLOSE_KEY);
        sendResponse({ ok: true });
        break;
      }

      /**
       * Dashboard 已經攞到 token，主動要求收尾：
       * 重試幾次 drain，因為 Power BI 分頁可能仲喺跳轉中（url 未定）。
       * 呢個係關鍵保險 —— Dashboard 一旦有 token 就唔會再輪詢 GET_TOKEN，
       * 冇呢個訊息，跳轉中嘅分頁就冇人再處理。
       */
      case 'FLUSH_PENDING_CLOSE': {
        const maxAttempts = 6;
        let result = { pending: 0, closed: 0 };
        for (let i = 0; i < maxAttempts; i++) {
          result = await drainPendingCloseTabsIfTokenUsable();
          if (!result || result.pending === 0) break;
          await new Promise((r) => setTimeout(r, 700));
        }
        sendResponse({
          ok: true,
          closed: (result && result.closed) || 0,
          pending: (result && result.pending) || 0,
        });
        break;
      }

      case 'OPEN_POWERBI': {
        const url = msg.url || 'https://app.powerbi.com/home';
        const bg = msg.background === true;
        const closeOnCapture = msg.closeOnCapture === true;
        // 發起請求嘅 Dashboard 分頁：關閉 Power BI 分頁後要切返去呢度
        const returnTabId = sender && sender.tab && sender.tab.id != null ? sender.tab.id : null;
        const returnWindowId =
          sender && sender.tab && sender.tab.windowId != null ? sender.tab.windowId : null;
        const [existing] = await chrome.tabs.query({ url: 'https://app.powerbi.com/*' });
        let tabId;
        let reused = false;
        if (existing && existing.id != null) {
          reused = true;
          tabId = existing.id;
          if (bg) {
            // 靜音模式：只導航（重載）令 inject-main 重新捕捉 token，不搶焦點
            await chrome.tabs.update(existing.id, { url });
          } else {
            await chrome.tabs.update(existing.id, { url, active: true });
            await chrome.windows.update(existing.windowId, { focused: true }).catch(() => {});
          }
        } else {
          const tab = await chrome.tabs.create({ url, active: !bg });
          tabId = tab.id;
        }
        // 今次用到嘅分頁（新開或重用）都要關。先登記再關，避免 token 比登記更早到手。
        if (closeOnCapture && tabId != null) {
          await addPendingClose({
            tabId,
            returnTabId: returnTabId === tabId ? null : returnTabId,
            returnWindowId,
          });
          await drainPendingCloseTabsIfTokenUsable();
        }
        sendResponse({ ok: true, tabId, reused });
        break;
      }

      /**
       * 代理 Dashboard 對 Power BI REST API 的呼叫。
       * Dashboard 以 file:// 開啟時 Origin 是 null，直接 fetch 一定被 CORS 攔；
       * 由 service worker 發出就沒有 Origin 限制。
       */
      case 'API_FETCH': {
        const { [STORE_KEY]: record } = await readState();
        if (!record || !record.token) {
          sendResponse({ ok: false, error: 'NO_TOKEN' });
          return;
        }

        const target = /^https?:\/\//i.test(msg.url || '')
          ? msg.url
          : `${PBI_API}${msg.url || '/'}`;

        const headers = { Accept: 'application/json', ...(msg.headers || {}) };
        headers.Authorization = `Bearer ${record.token}`;

        const res = await fetch(target, {
          method: msg.method || 'GET',
          headers,
          body: msg.body == null ? undefined : msg.body,
        });

        const text = await res.text();
        let data = null;
        try {
          data = text ? JSON.parse(text) : null;
        } catch {
          data = text;
        }

        sendResponse({ ok: res.ok, status: res.status, data });
        break;
      }

      /**
       * 免 token 嘅 JSON API 代理（僅限 FETCH_JSON_ALLOWED_HOSTS 白名單）。
       * 用嚟攞例如 BiDashboards 嘅 affiliate 清單呢類內部唯讀 API。
       */
      case 'FETCH_JSON': {
        const rawUrl = String(msg.url || '');
        let parsed;
        try {
          parsed = new URL(rawUrl);
        } catch {
          sendResponse({ ok: false, error: '無效 URL' });
          return;
        }
        if (parsed.protocol !== 'https:' || !FETCH_JSON_ALLOWED_HOSTS.has(parsed.hostname)) {
          sendResponse({
            ok: false,
            error: 'FETCH_JSON_HOST_NOT_ALLOWED',
            host: parsed.hostname,
          });
          return;
        }

        const res = await fetch(rawUrl, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          credentials: 'omit',
        });
        const text = await res.text();
        let data = null;
        try {
          data = text ? JSON.parse(text) : null;
        } catch {
          data = text;
        }
        sendResponse({ ok: res.ok, status: res.status, data });
        break;
      }

      case 'PBI_MANUAL_TOKEN': {
        const raw = String(msg.raw || '').trim();
        const m = /^bearer\s+(.+)$/i.exec(raw);
        const token = m ? m[1].trim() : raw;

        const info = describeToken(token);
        if (!info || info.reason === 'not-a-jwt') {
          sendResponse({ ok: false, reason: 'not-a-jwt', error: '這不像一個 JWT' });
          return;
        }
        if (!info.valid) {
          sendResponse({ ok: false, reason: 'expired' });
          return;
        }

        // force = true：使用者明確要求用這個 token，不要被「現有的更好」擋住
        const result = await saveToken({
          token,
          sourceUrl: 'manual',
          href: '',
          capturedAt: Date.now(),
          force: true,
        });

        if (!result.accepted && result.verify && result.verify.status === 401) {
          sendResponse({ ok: false, reason: 'not-pbi', verify: result.verify });
          return;
        }

        sendResponse({ ok: result.accepted, ...result });
        break;
      }

      case 'DASHBOARD_READY': {
        // Dashboard 開着的時候，順手叫 Power BI 分頁再掃一次
        requestHarvest().catch(() => {});
        // 自癒：上次如果有未關嘅 Power BI 分頁（例如 service worker 中途休眠），
        // 而家已經有可用 token，就順手關埋同切返嚟。
        await drainPendingCloseTabsIfTokenUsable();
        sendResponse({ ok: true });
        break;
      }

      // ---------------------------------------------------- 匯出 xlsx

      case 'SAVE_EXPORT_PAYLOAD': {
        const name = String(msg.name || '').trim();
        if (!name) {
          sendResponse({ ok: false, error: '需要一個名字' });
          return;
        }
        const { [STORE_PAYLOADS]: all = {} } = await chrome.storage.local.get(STORE_PAYLOADS);
        all[name] = {
          payload: msg.payload,
          savedAt: Date.now(),
          host: msg.host ? normaliseHost(msg.host) : null,
        };
        await chrome.storage.local.set({ [STORE_PAYLOADS]: all });
        sendResponse({ ok: true, name, names: Object.keys(all) });
        break;
      }

      case 'LIST_EXPORT_PAYLOADS': {
        const { [STORE_PAYLOADS]: all = {} } = await chrome.storage.local.get(STORE_PAYLOADS);
        sendResponse({
          ok: true,
          presets: Object.keys(PRESET_FILES),
          names: Object.keys(all),
          items: Object.entries(all).map(([name, v]) => ({
            name,
            savedAt: v.savedAt,
            host: v.host,
            size: JSON.stringify(v.payload || '').length,
            builtin: false,
          })),
        });
        break;
      }

      case 'GET_PRESET_JSON': {
        const name = String(msg.payloadName || '').trim();
        if (!name || !PRESET_FILES[name]) {
          sendResponse({
            ok: false,
            error: 'PRESET_NOT_FOUND',
            availablePresets: Object.keys(PRESET_FILES),
          });
          return;
        }
        try {
          const url = chrome.runtime.getURL(PRESET_FILES[name]);
          const res = await fetch(url);
          const payload = await res.json();
          sendResponse({ ok: true, name, payload });
        } catch (err) {
          sendResponse({
            ok: false,
            error: `載入 preset 失敗：${err && err.message ? err.message : err}`,
          });
        }
        break;
      }

      case 'EXPORT_XLSX':
      case 'EXPORT_JSON': {
        const { [STORE_KEY]: record } = await readState();
        if (!record || !record.token) {
          sendResponse({ ok: false, error: 'NO_TOKEN' });
          return;
        }

        // payload 可由名字取得，或直接提供
        let payload = msg.payload;
        let host = msg.host || null;

        if (!payload && msg.payloadName) {
          // 先找使用者存的自訂 payload，再退回內建 preset
          const { [STORE_PAYLOADS]: all = {} } = await chrome.storage.local.get(STORE_PAYLOADS);
          const saved = all[msg.payloadName];

          if (saved) {
            payload = saved.payload;
            host = host || saved.host;
          } else if (PRESET_FILES[msg.payloadName]) {
            try {
              const url = chrome.runtime.getURL(PRESET_FILES[msg.payloadName]);
              const res = await fetch(url);
              payload = await res.json();
            } catch (err) {
              sendResponse({
                ok: false,
                error: `載入內建 preset「${msg.payloadName}」失敗：${err && err.message ? err.message : err}`,
              });
              return;
            }
          } else {
            sendResponse({
              ok: false,
              error: `找不到 payload：${msg.payloadName}`,
              availablePresets: Object.keys(PRESET_FILES),
              savedNames: Object.keys(all),
            });
            return;
          }
        }

        if (!payload) {
          sendResponse({ ok: false, error: '需要 payload 或 payloadName' });
          return;
        }

        const result = await postExport({ token: record.token, payload, host });

        if (!result.ok) {
          sendResponse({
            ok: false,
            status: result.status,
            host: result.host,
            error: result.error,
          });
          return;
        }

        // EXPORT_JSON：解析交給呼叫端（頁面已有 SheetJS CDN），
        // 這裡只回 base64，避免在 service worker 載 UMD 庫的相容問題。
        sendResponse({
          ok: true,
          status: result.status,
          host: result.host,
          bytes: result.bytes.length,
          xlsxBase64: toBase64(result.bytes),
          filename: msg.filename || 'export.xlsx',
        });
        break;
      }

      default:
        sendResponse({ ok: false, error: 'UNKNOWN_MESSAGE' });
    }
  })().catch((err) => {
    sendResponse({ ok: false, error: String(err && err.message ? err.message : err) });
  });

  // 非同步回覆
  return true;
});

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') {
    chrome.storage.local.set({ [STORE_HISTORY]: [] }).catch(() => {});
  }
});
