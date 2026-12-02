/**
 * inject-main.js — 在 app.powerbi.com 的「頁面世界」(MAIN world) 執行。
 *
 * 目的：Power BI 嘅 SPA 每次呼叫 api.powerbi.com / wabi-*.analysis.windows.net
 * 都會喺 Authorization header 帶住 access token。我哋喺 document_start 之前
 * 換掉 fetch / XMLHttpRequest，就可以被動咁「睇到」佢自己用緊嗰個 token。
 *
 * 注意：Chrome 由 Manifest V3 起，唔會將 Authorization header 交給 webRequest
 * 監聽器（連 extraHeaders 都唔得），所以一定要用呢種喺頁面內 patch 嘅方法。
 */
(() => {
  const TAG = 'pbi-token-bridge';
  const MARKER = '__pbiTokenBridgeInstalled';

  if (window[MARKER]) return;
  window[MARKER] = true;

  /** 已經回報過的 token，避免同一個 token 重複 postMessage */
  const seen = new Set();
  const SEEN_LIMIT = 200;

  function postToken(token, sourceUrl, force) {
    if (typeof token !== 'string') return;
    const t = token.trim();
    // JWT 一定有 3 段，長度遠超 100；太短的一定唔係 access token
    if (t.length < 100 || t.split('.').length !== 3) return;
    // force = 使用者主動要求重掃（例如清除了 token 之後），要繞過去重標記
    if (!force && seen.has(t)) return;

    seen.add(t);
    if (seen.size > SEEN_LIMIT) seen.delete(seen.values().next().value);

    window.postMessage(
      {
        source: TAG,
        type: 'PBI_TOKEN',
        token: t,
        sourceUrl: String(sourceUrl || ''),
        href: location.href,
        capturedAt: Date.now(),
      },
      '*'
    );
  }

  /** 由 "Bearer eyJ..." 抽出 token */
  function extractBearer(value) {
    if (value == null) return null;
    const str = typeof value === 'string' ? value : String(value);
    const m = /^\s*Bearer\s+([A-Za-z0-9\-._~+/]+=*)\s*$/i.exec(str);
    if (m) return m[1];
    // 有些實作會直接放裸 token
    if (str.split('.').length === 3 && str.length > 100) return str.trim();
    return null;
  }

  /** headers 可能是 Headers / Array / plain object，統一抽 Authorization */
  function readAuth(headers) {
    if (!headers) return null;

    try {
      if (typeof Headers !== 'undefined' && headers instanceof Headers) {
        return extractBearer(headers.get('authorization'));
      }
      if (Array.isArray(headers)) {
        for (const pair of headers) {
          if (Array.isArray(pair) && /^authorization$/i.test(pair[0])) {
            return extractBearer(pair[1]);
          }
        }
        return null;
      }
      if (typeof headers === 'object') {
        for (const key of Object.keys(headers)) {
          if (/^authorization$/i.test(key)) return extractBearer(headers[key]);
        }
      }
    } catch {
      /* 忽略：任何 header 解析失敗都唔應該影響原請求 */
    }
    return null;
  }

  function urlOf(input) {
    try {
      if (typeof input === 'string') return input;
      if (input && typeof input.url === 'string') return input.url;
      if (input && typeof input.href === 'string') return input.href;
    } catch {
      /* noop */
    }
    return '';
  }

  // ---------------------------------------------------------------- fetch
  const nativeFetch = window.fetch;
  if (typeof nativeFetch === 'function') {
    window.fetch = function patchedFetch(input, init) {
      try {
        let token = init ? readAuth(init.headers) : null;
        if (!token && input && typeof input === 'object' && input.headers) {
          token = readAuth(input.headers);
        }
        if (token) postToken(token, urlOf(input));
      } catch {
        /* noop */
      }
      return nativeFetch.apply(this, arguments);
    };
  }

  // ------------------------------------------------------------------ XHR
  const XHR = window.XMLHttpRequest;
  if (XHR && XHR.prototype) {
    const nativeOpen = XHR.prototype.open;
    const nativeSetHeader = XHR.prototype.setRequestHeader;

    XHR.prototype.open = function patchedOpen(method, url) {
      try {
        this.__pbiTokenBridgeUrl = String(url || '');
      } catch {
        /* noop */
      }
      return nativeOpen.apply(this, arguments);
    };

    XHR.prototype.setRequestHeader = function patchedSetRequestHeader(name, value) {
      try {
        if (/^authorization$/i.test(String(name))) {
          const token = extractBearer(value);
          if (token) postToken(token, this.__pbiTokenBridgeUrl || location.href);
        }
      } catch {
        /* noop */
      }
      return nativeSetHeader.apply(this, arguments);
    };
  }

  // 告訴 background：這個 Power BI frame 已經裝好 hook。
  // 隔離世界的 listener 可能比我們晚一點註冊，所以重覆宣告幾次（idempotent）。
  const announce = () =>
    window.postMessage({ source: TAG, type: 'PBI_HOOK_READY', href: location.href }, '*');
  announce();
  [50, 500, 2000].forEach((ms) => setTimeout(announce, ms));

  // ------------------------------------------------------- 備援：掃描儲存

  /**
   * Power BI 的 SPA 有時會把 access token 放在 localStorage / sessionStorage
   * （MSAL 的 token cache）。攔 fetch 未必次次中（例如 token 由 service worker
   * 或 worker 發出），所以再補一條主動掃描的路。
   *
   * 只收集 aud 指向 Power BI API 的 JWT，其餘一律不理。
   */
  const PBI_AUD = /analysis\.windows\.net\/powerbi|api\.powerbi\.com/i;

  function decodePayload(jwt) {
    try {
      const part = jwt.split('.')[1];
      if (!part) return null;
      const pad = part.replace(/-/g, '+').replace(/_/g, '/');
      const padded = pad + '='.repeat((4 - (pad.length % 4)) % 4);
      const bytes = Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
      return JSON.parse(new TextDecoder('utf-8').decode(bytes));
    } catch {
      return null;
    }
  }

  /** 從任意字串中挑出 JWT */
  function extractJwts(text) {
    if (!text) return [];
    const out = [];
    const re = /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g;
    let m;
    while ((m = re.exec(text)) !== null) {
      out.push(m[0]);
      if (out.length >= 20) break;
    }
    return out;
  }

  function isPowerBiToken(jwt) {
    const claims = decodePayload(jwt);
    if (!claims) return false;
    const aud = Array.isArray(claims.aud) ? claims.aud.join(' ') : String(claims.aud || '');
    if (!PBI_AUD.test(aud)) return false;
    // 已過期的就不用回報
    if (typeof claims.exp === 'number' && claims.exp * 1000 <= Date.now()) return false;
    return true;
  }

  function scanStore(store) {
    const hits = [];
    if (!store) return hits;
    let keys;
    try {
      keys = Object.keys(store);
    } catch {
      return hits;
    }

    for (const key of keys) {
      let value;
      try {
        value = store.getItem(key);
      } catch {
        continue;
      }
      if (!value || value.length < 100 || value.length > 512 * 1024) continue;

      for (const jwt of extractJwts(value)) {
        if (isPowerBiToken(jwt)) hits.push({ jwt, key });
      }
      if (hits.length >= 5) break;
    }
    return hits;
  }

  function harvest(force) {
    const found = [];
    try {
      found.push(...scanStore(window.localStorage));
    } catch {
      /* noop */
    }
    try {
      found.push(...scanStore(window.sessionStorage));
    } catch {
      /* noop */
    }

    // 同一頁面可能載入多個 token，全部回報，由 background 逐個實測
    const unique = new Map();
    for (const hit of found) {
      if (!unique.has(hit.jwt)) unique.set(hit.jwt, hit);
    }

    for (const [jwt, hit] of unique) {
      postToken(jwt, `storage:${hit.key}`, force);
    }

    // IndexedDB 是非同步的，交給另一條路徑慢慢掃
    harvestIndexedDb(force);

    return unique.size;
  }

  // --------------------------------------------------- 備援：IndexedDB

  /**
   * 部分版本的 Power BI 會把 MSAL token cache 放在 IndexedDB。
   * 這裡只做唯讀掃描：開 db → 讀 object store → 用 regular expression 抽 JWT。
   * 任何一步失敗都靜靜跳過，絕不影響 Power BI 本身運作。
   */
  let idbScanInFlight = false;

  async function harvestIndexedDb(force) {
    if (idbScanInFlight) return;
    if (!window.indexedDB) return;
    idbScanInFlight = true;

    try {
      const dbs =
        typeof indexedDB.databases === 'function'
          ? await indexedDB.databases().catch(() => [])
          : [];

      for (const meta of dbs) {
        if (!meta || !meta.name) continue;
        try {
          await scanOneDb(meta.name, force);
        } catch {
          /* 單一 db 失敗不影響其他 */
        }
      }
    } catch {
      /* noop */
    } finally {
      idbScanInFlight = false;
    }
  }

  function scanOneDb(name, force) {
    return new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };

      // 別讓一個卡住的 db 拖死整個流程
      const guard = setTimeout(done, 2500);

      let req;
      try {
        req = indexedDB.open(name);
      } catch {
        clearTimeout(guard);
        done();
        return;
      }

      req.onerror = () => {
        clearTimeout(guard);
        done();
      };

      req.onsuccess = async () => {
        const db = req.result;
        try {
          const storeNames = Array.from(db.objectStoreNames || []);
          if (storeNames.length === 0) {
            db.close();
            return;
          }

          const tx = db.transaction(storeNames, 'readonly');
          for (const storeName of storeNames) {
            const store = tx.objectStore(storeName);
            const allReq = store.getAll();
            allReq.onsuccess = () => {
              try {
                const rows = allReq.result || [];
                for (const row of rows) {
                  if (row == null) continue;
                  let text;
                  try {
                    text = typeof row === 'string' ? row : JSON.stringify(row);
                  } catch {
                    continue;
                  }
                  if (!text || text.length < 100 || text.length > 1024 * 1024) continue;

                  for (const jwt of extractJwts(text)) {
                    if (isPowerBiToken(jwt)) postToken(jwt, `idb:${name}/${storeName}`, force);
                  }
                }
              } catch {
                /* noop */
              }
            };
            allReq.onerror = () => {
              /* noop */
            };
          }

          tx.oncomplete = () => {
            try {
              db.close();
            } catch {
              /* noop */
            }
            clearTimeout(guard);
            done();
          };
          tx.onerror = () => {
            clearTimeout(guard);
            done();
          };
          tx.onabort = () => {
            clearTimeout(guard);
            done();
          };
        } catch {
          clearTimeout(guard);
          try {
            db.close();
          } catch {
            /* noop */
          }
          done();
        }
      };
    });
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.source !== TAG) return;
    if (data.type !== 'PBI_HARVEST_REQUEST') return;

    // 只有使用者主動按「重抓」才用 force；自動觸發（例如 Dashboard 開頁）
    // 用正常模式，避免同一批 token 被重複回報、重複打 API 驗證。
    const force = data.force === true;

    let count = 0;
    try {
      count = harvest(force);
    } catch {
      /* noop */
    }
    window.postMessage(
      { source: TAG, type: 'PBI_HARVEST_RESULT', count, href: location.href },
      '*'
    );
  });

  // 登入流程需要幾秒才有 token，頭 30 秒內多掃幾次
  let ticks = 0;
  const timer = setInterval(() => {
    ticks += 1;
    try {
      harvest();
    } catch {
      /* noop */
    }
    if (ticks >= 10) clearInterval(timer);
  }, 3000);

  // 若 Power BI 在 iframe 內換頁，重新掃一次
  window.addEventListener('load', () => {
    try {
      harvest();
    } catch {
      /* noop */
    }
  });
})();

