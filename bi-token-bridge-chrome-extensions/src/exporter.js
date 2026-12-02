/**
 * exporter.js — Power BI 的 /export/xlsx 匯出邏輯。
 *
 * 這是 Power BI 網頁介面「⋯ → Export → Data」背後用的內部端點，
 * 不是官方 REST API。官方 REST 的 ExportTo 對普通 report 只支援 PDF/PPTX/PNG，
 * 只有 paginated report 才給 XLSX；所以想拿 Excel 就得走這條。
 *
 * 端點：
 *   POST https://{cluster}/export/xlsx
 *   Authorization: Bearer {pbi token}
 *   Content-Type: application/json
 *   Origin: https://app.powerbi.com
 *
 * 回傳是二進位 xlsx，由 SheetJS 解成 JSON 列。
 *
 * payload 結構是 undocumented 的，所以設計成「使用者提供 / 錄一次重用」，
 * 不在程式裡猜。
 */

/** 從 @odata.context 或既有記錄推出 cluster base URL */
export function normaliseHost(host) {
  if (!host || typeof host !== 'string') return null;
  let h = host.trim();
  if (!/^https?:\/\//i.test(h)) h = `https://${h}`;
  return h.replace(/\/+$/, '');
}

/**
 * 候選 cluster。使用者的 payload 綁定特定 cluster，所以先試指定的，
 * 再退回常見的幾個。
 */
export const DEFAULT_CLUSTER_HOSTS = [
  'https://wabi-east-asia-a-primary-redirect.analysis.windows.net',
  'https://wabi-taiwan-north-a-primary-redirect.analysis.windows.net',
];

/**
 * 把 payload 正規化成可送出的 JSON 字串。
 * 支援：
 *   - 已經是 object → 直接 stringify
 *   - 是字串 → 先試 parse，能 parse 就重新 stringify（去掉多餘空白）；
 *     不能 parse 就當原始 body 送出
 */
export function serialisePayload(payload) {
  if (payload == null) throw new Error('payload 是空的');
  if (typeof payload === 'string') {
    const trimmed = payload.trim();
    if (!trimmed) throw new Error('payload 是空字串');
    try {
      return JSON.stringify(JSON.parse(trimmed));
    } catch {
      return trimmed;
    }
  }
  if (typeof payload === 'object') {
    // 有些人會直接貼 {"json": "{...}"} 這種雙層包裝，展開它
    const keys = Object.keys(payload);
    if (keys.length === 1 && keys[0] === 'json' && typeof payload.json === 'string') {
      try {
        return JSON.stringify(JSON.parse(payload.json));
      } catch {
        /* 展開失敗就用原樣 */
      }
    }
    return JSON.stringify(payload);
  }
  throw new Error(`不支援的 payload 型別：${typeof payload}`);
}

/**
 * 送出匯出請求。
 * 回傳 { ok, status, bytes, contentType, error }
 */
export async function postExport({ token, payload, host, hosts }) {
  const body = serialisePayload(payload);
  const candidates = [];
  if (host) candidates.push(normaliseHost(host));
  for (const h of hosts || DEFAULT_CLUSTER_HOSTS) {
    const n = normaliseHost(h);
    if (n && !candidates.includes(n)) candidates.push(n);
  }

  let last = null;

  for (const base of candidates) {
    const url = `${base}/export/xlsx`;
    let res;
    try {
      res = await fetch(url, {
        method: 'POST',
        // 注意：Origin / Referer 是 fetch 的受保護 header，瀏覽器會靜默剝掉，
        // 寫了也沒用（實測證明不寫一樣回 200）。真正必要的是 token 與 content-type。
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json;charset=UTF-8',
          Accept: 'application/octet-stream',
        },
        body,
        credentials: 'omit',
      });
    } catch (err) {
      last = {
        ok: false,
        status: 0,
        host: base,
        error: `連線失敗：${err && err.message ? err.message : err}`,
      };
      continue;
    }

    if (!res.ok) {
      // 讀錯誤內容，對診斷非常有幫助
      let detail = '';
      try {
        const txt = await res.text();
        detail = txt.slice(0, 800);
      } catch {
        /* noop */
      }
      last = { ok: false, status: res.status, host: base, error: detail || `HTTP ${res.status}` };

      // token 問題 → 試其他 host 也沒用，直接回報，省下幾十秒
      if (res.status === 401) return last;

      // 「Tenant not authorized for cluster」= 這個 host 不屬於你的 tenant，
      // 換下一個 host 是有意義的；但其他 403 就未必，仍然試一次。
      continue;
    }

    const buf = await res.arrayBuffer();
    const bytes = new Uint8Array(buf);

    // xlsx 是 zip，開頭一定是 PK\x03\x04。不是的話多半回了錯誤 JSON。
    const isZip = bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
    if (!isZip) {
      let detail = '';
      try {
        detail = new TextDecoder('utf-8').decode(bytes.slice(0, 800));
      } catch {
        /* noop */
      }
      last = {
        ok: false,
        status: res.status,
        host: base,
        error: `回應不是 xlsx（前 4 bytes: ${Array.from(bytes.slice(0, 4))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join(' ')}）：${detail}`,
      };
      continue;
    }

    return {
      ok: true,
      status: res.status,
      host: base,
      bytes,
      contentType: res.headers.get('content-type') || 'application/octet-stream',
    };
  }

  return last || { ok: false, status: 0, error: '沒有任何可用的 host' };
}

/** Uint8Array → base64 */
export function toBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}
