/**
 * jwt.test.mjs — 用 Node 的內建 test runner 測 jwt.js。
 * 執行：node --test test/
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { b64urlDecode, decodeJwt, describeToken, isPowerBiAudience } from '../src/jwt.js';

// ------------------------------------------------------------------ helpers

/** 造一個假 JWT（簽名是假的，我們從不驗簽名） */
function makeJwt(payload) {
  const enc = (obj) =>
    Buffer.from(JSON.stringify(obj))
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  return `${enc({ alg: 'RS256', typ: 'JWT' })}.${enc(payload)}.fakesignature`;
}

const PBI_AUD = 'https://analysis.windows.net/powerbi/api';

// -------------------------------------------------------------------- tests

test('b64urlDecode 處理沒有 padding 的 base64url', () => {
  assert.equal(b64urlDecode('eyJhIjoxfQ'), '{"a":1}');
  assert.equal(b64urlDecode('eyJhIjoxfQ=='), '{"a":1}');
});

test('b64urlDecode 正確處理非 ASCII（中文）', () => {
  const payload = { name: '陳大文', dept: '供應鏈' };
  const token = makeJwt(payload);
  const claims = decodeJwt(token);
  assert.equal(claims.name, '陳大文');
  assert.equal(claims.dept, '供應鏈');
});

test('decodeJwt 對格式錯誤的輸入回 null，不拋錯', () => {
  assert.equal(decodeJwt(''), null);
  assert.equal(decodeJwt('not-a-jwt'), null);
  assert.equal(decodeJwt('a.b'), null);
  assert.equal(decodeJwt('a.b.c'), null);
  assert.equal(decodeJwt(null), null);
  assert.equal(decodeJwt(undefined), null);
  assert.equal(decodeJwt(12345), null);
});

test('isPowerBiAudience 認得 Power BI 的兩種 aud', () => {
  assert.equal(isPowerBiAudience({ aud: PBI_AUD }), true);
  assert.equal(isPowerBiAudience({ aud: 'https://api.powerbi.com' }), true);
  assert.equal(isPowerBiAudience({ aud: ['https://graph.microsoft.com', PBI_AUD] }), true);
  assert.equal(isPowerBiAudience({ aud: 'https://graph.microsoft.com' }), false);
  assert.equal(isPowerBiAudience({}), false);
  assert.equal(isPowerBiAudience(null), false);
});

test('describeToken 抽出 Dashboard 需要的欄位', () => {
  const future = Math.floor(Date.now() / 1000) + 3600;
  const token = makeJwt({
    aud: PBI_AUD,
    tid: '15bd4ccf-7570-447b-9bb5-755c9d8a52ef',
    upn: 'nouris@example.com',
    name: 'Nouris',
    scp: 'Dataset.Read.All Report.Read.All',
    iat: future - 3600,
    exp: future,
  });

  const info = describeToken(token);

  assert.equal(info.valid, true);
  assert.equal(info.tenantId, '15bd4ccf-7570-447b-9bb5-755c9d8a52ef');
  assert.equal(info.userPrincipalName, 'nouris@example.com');
  assert.equal(info.name, 'Nouris');
  assert.equal(info.isPowerBiAudience, true);
  assert.deepEqual(info.scopes, ['Dataset.Read.All', 'Report.Read.All']);
  assert.equal(info.expiresAtMs, future * 1000);
  assert.equal(info.token, token);
});

test('describeToken 標記已過期的 token', () => {
  const past = Math.floor(Date.now() / 1000) - 60;
  const info = describeToken(makeJwt({ aud: PBI_AUD, exp: past }));

  assert.equal(info.valid, false);
  assert.equal(info.expiresAtMs, past * 1000);
});

test('describeToken 在 upn 缺席時退而用其他 claim', () => {
  const future = Math.floor(Date.now() / 1000) + 600;
  assert.equal(
    describeToken(makeJwt({ preferred_username: 'a@b.com', exp: future })).userPrincipalName,
    'a@b.com'
  );
  assert.equal(
    describeToken(makeJwt({ unique_name: 'c@d.com', exp: future })).userPrincipalName,
    'c@d.com'
  );
  assert.equal(
    describeToken(makeJwt({ email: 'e@f.com', exp: future })).userPrincipalName,
    'e@f.com'
  );
});

test('describeToken 對沒有 exp 的 token 不當成過期', () => {
  const info = describeToken(makeJwt({ aud: PBI_AUD }));
  assert.equal(info.valid, true);
  assert.equal(info.expiresAtMs, null);
});

test('describeToken 對垃圾字串給出 reason', () => {
  const info = describeToken('garbage');
  assert.equal(info.valid, false);
  assert.equal(info.reason, 'not-a-jwt');
});
