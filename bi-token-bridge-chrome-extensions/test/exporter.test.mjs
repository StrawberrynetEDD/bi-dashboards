/**
 * exporter.test.mjs — 測試 payload 正規化與 host 處理。
 * 執行：node --test test/exporter.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { normaliseHost, serialisePayload, DEFAULT_CLUSTER_HOSTS } from '../src/exporter.js';

// ------------------------------------------------------------ normaliseHost

test('normaliseHost 補上 https', () => {
  assert.equal(
    normaliseHost('wabi-east-asia-a-primary-redirect.analysis.windows.net'),
    'https://wabi-east-asia-a-primary-redirect.analysis.windows.net'
  );
});

test('normaliseHost 保留已有的 https', () => {
  assert.equal(
    normaliseHost('https://wabi-east-asia-a-primary-redirect.analysis.windows.net'),
    'https://wabi-east-asia-a-primary-redirect.analysis.windows.net'
  );
});

test('normaliseHost 去掉結尾斜線', () => {
  assert.equal(normaliseHost('https://example.com///'), 'https://example.com');
});

test('normaliseHost 對空值回 null', () => {
  assert.equal(normaliseHost(''), null);
  assert.equal(normaliseHost(null), null);
  assert.equal(normaliseHost(undefined), null);
});

test('DEFAULT_CLUSTER_HOSTS 有預設值且以 https 開頭', () => {
  assert.ok(DEFAULT_CLUSTER_HOSTS.length > 0);
  for (const h of DEFAULT_CLUSTER_HOSTS) {
    assert.match(h, /^https:\/\//);
  }
});

// -------------------------------------------------------- serialisePayload

test('serialisePayload 對 object 直接 stringify', () => {
  const out = serialisePayload({ a: 1, b: 'x' });
  assert.equal(out, '{"a":1,"b":"x"}');
});

test('serialisePayload 對 JSON 字串重新壓縮', () => {
  const out = serialisePayload('{ "a" : 1 ,\n "b" : "x" }');
  assert.equal(out, '{"a":1,"b":"x"}');
});

test('serialisePayload 對非 JSON 字串原樣保留', () => {
  assert.equal(serialisePayload('not json at all'), 'not json at all');
});

test('serialisePayload 展開 {"json": "..."} 雙層包裝', () => {
  const inner = JSON.stringify({ queries: [{ name: 'q1' }] });
  const out = serialisePayload({ json: inner });
  assert.equal(out, '{"queries":[{"name":"q1"}]}');
});

test('serialisePayload 對 json 欄位不是合法 JSON 時保留原樣', () => {
  const out = serialisePayload({ json: 'garbage' });
  assert.equal(out, '{"json":"garbage"}');
});

test('serialisePayload 對空值拋錯', () => {
  assert.throws(() => serialisePayload(null), /空的/);
  assert.throws(() => serialisePayload(''), /空字串/);
  assert.throws(() => serialisePayload('   '), /空字串/);
});

test('serialisePayload 對不支援的型別拋錯', () => {
  assert.throws(() => serialisePayload(123), /不支援/);
  assert.throws(() => serialisePayload(true), /不支援/);
});

test('serialisePayload 保留中文與嵌套結構', () => {
  const payload = {
    filters: [{ column: '品牌', value: '陳大文' }],
    nested: { deep: [1, 2, { x: null }] },
  };
  const out = serialisePayload(payload);
  assert.deepEqual(JSON.parse(out), payload);
});
