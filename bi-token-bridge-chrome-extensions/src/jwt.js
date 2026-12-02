/**
 * jwt.js — JWT 解碼共用模組。
 *
 * 只做「讀 claims」，完全唔驗簽名。呢個 extension 由頭到尾冇打算驗簽名：
 * token 由 Microsoft 發出，我們只想知道佢係邊個 tenant、幾時到期、
 * 係邊個 user，以及係唔係 Power BI resource。
 *
 * 被 background.js import，亦被 test/ 直接測試。
 */

/** base64url -> UTF-8 字串 */
export function b64urlDecode(str) {
  const normalised = String(str).replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalised + '='.repeat((4 - (normalised.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder('utf-8').decode(bytes);
}

/** 解出 payload；失敗回 null */
export function decodeJwt(token) {
  try {
    const parts = String(token).split('.');
    if (parts.length !== 3) return null;
    return JSON.parse(b64urlDecode(parts[1]));
  } catch {
    return null;
  }
}

/** Power BI 的 resource audience */
export const PBI_AUDIENCE_PATTERN = /analysis\.windows\.net\/powerbi|api\.powerbi\.com/i;

/** token 的 aud 指向 Power BI 嗎？ */
export function isPowerBiAudience(claims) {
  if (!claims) return false;
  const aud = Array.isArray(claims.aud) ? claims.aud.join(' ') : String(claims.aud || '');
  return PBI_AUDIENCE_PATTERN.test(aud);
}

/**
 * 把 token 整理成 Dashboard 用得着的摘要。
 * 注意：回傳值含原始 token，呼叫者要自己確保唔會外洩。
 */
export function describeToken(token) {
  const claims = decodeJwt(token);
  if (!claims) return { valid: false, reason: 'not-a-jwt', token };

  const expMs = typeof claims.exp === 'number' ? claims.exp * 1000 : null;

  return {
    valid: expMs == null ? true : expMs > Date.now(),
    token,
    audience: claims.aud || null,
    tenantId: claims.tid || null,
    userPrincipalName:
      claims.upn || claims.unique_name || claims.preferred_username || claims.email || null,
    name: claims.name || null,
    scopes: typeof claims.scp === 'string' ? claims.scp.split(' ') : null,
    roles: Array.isArray(claims.roles) ? claims.roles : null,
    issuedAtMs: typeof claims.iat === 'number' ? claims.iat * 1000 : null,
    expiresAtMs: expMs,
    isPowerBiAudience: isPowerBiAudience(claims),
    claims,
  };
}
