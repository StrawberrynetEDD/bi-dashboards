/**
 * token-policy.test.mjs — 測試「該不該接受這個 token」的判斷邏輯。
 *
 * background.js 依賴 chrome.* API，不能在 Node 直接 import，
 * 所以這裡把政策邏輯單獨重現一次來鎖定行為。
 * 如果 background.js 的規則改了，這份測試要同步更新。
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { describeToken, isPowerBiAudience } from '../src/jwt.js';

function b64(obj) {
  return Buffer.from(JSON.stringify(obj))
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function makeToken({ aud = 'https://analysis.windows.net/powerbi/api', expOffset = 3600, jti = 'x' } = {}) {
  const now = Math.floor(Date.now() / 1000);
  return `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
    aud,
    tid: 'tid-1',
    upn: 'u@e.com',
    iat: now,
    exp: now + expOffset,
    jti: jti.repeat(40),
  })}.${'s'.repeat(342)}`;
}

/**
 * 把 background.js 的 saveTokenInner 前置判斷抽出來（不含真正的 API 驗證）。
 * 回傳 { accept, reason, candidate }。
 */
function decide(candidate, current, { force = false } = {}) {
  if (!candidate || typeof candidate !== 'string') return { accept: false, reason: 'empty' };

  const info = describeToken(candidate);
  if (info.reason === 'not-a-jwt') return { accept: false, reason: 'not-a-jwt' };
  if (!info.valid) return { accept: false, reason: 'expired', info };
  if (!isPowerBiAudience(info.claims)) return { accept: false, reason: 'not-pbi-audience', info };

  if (current && current.token === candidate) return { accept: false, reason: 'duplicate', info };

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
    return { accept: false, reason: 'existing-better', info };
  }

  return { accept: true, info };
}

const okVerify = { ok: true, status: 200 };

test('接受有效且屬於 Power BI 的 token', () => {
  const token = makeToken();
  const res = decide(token, null);
  assert.equal(res.accept, true);
  assert.equal(res.info.isPowerBiAudience, true);
});

test('拒絕 Graph 的 token（aud 不對）', () => {
  const res = decide(makeToken({ aud: 'https://graph.microsoft.com' }), null);
  assert.equal(res.accept, false);
  assert.equal(res.reason, 'not-pbi-audience');
});

test('拒絕已過期的 token', () => {
  const res = decide(makeToken({ expOffset: -600 }), null);
  assert.equal(res.accept, false);
  assert.equal(res.reason, 'expired');
});

test('拒絕垃圾字串與空值', () => {
  assert.equal(decide('', null).reason, 'empty');
  assert.equal(decide(null, null).reason, 'empty');
  assert.equal(decide('garbage', null).reason, 'not-a-jwt');
});

test('拒絕完全相同的 token（避免重複驗證）', () => {
  const token = makeToken();
  const current = { token, verify: okVerify, info: describeToken(token) };
  assert.equal(decide(token, current).reason, 'duplicate');
});

test('現有 token 可用且更長命時，拒絕較短命的新 token', () => {
  const shortLived = makeToken({ expOffset: 600, jti: 'a' });
  const longLived = makeToken({ expOffset: 7200, jti: 'b' });

  const current = {
    token: longLived,
    verify: okVerify,
    info: describeToken(longLived),
  };

  const res = decide(shortLived, current);
  assert.equal(res.accept, false);
  assert.equal(res.reason, 'existing-better');
});

test('新 token 更長命時，接受它', () => {
  const shortLived = makeToken({ expOffset: 600, jti: 'a' });
  const longLived = makeToken({ expOffset: 7200, jti: 'b' });

  const current = {
    token: shortLived,
    verify: okVerify,
    info: describeToken(shortLived),
  };

  assert.equal(decide(longLived, current).accept, true);
});

test('現有 token 實測失敗時，讓新的接手', () => {
  const oldTok = makeToken({ expOffset: 7200, jti: 'a' });
  const newTok = makeToken({ expOffset: 600, jti: 'b' });

  const current = {
    token: oldTok,
    verify: { ok: false, status: 401 },
    info: describeToken(oldTok),
  };

  assert.equal(decide(newTok, current).accept, true);
});

test('force 時即使現有更好也接受（使用者主動貼上）', () => {
  const oldTok = makeToken({ expOffset: 7200, jti: 'a' });
  const newTok = makeToken({ expOffset: 600, jti: 'b' });

  const current = {
    token: oldTok,
    verify: okVerify,
    info: describeToken(oldTok),
  };

  assert.equal(decide(newTok, current, { force: true }).accept, true);
});
