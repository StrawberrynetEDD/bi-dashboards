/**
 * version.test.mjs — 版本號一致性守門測試。
 * 執行：node --test test/version.test.mjs
 *
 * 呢個測試嘅目的：如果有人改咗 manifest 版本但唔記得跑
 * scripts/sync-version.mjs，CI / 本地測試會即刻失敗提醒。
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { EXTENSION_VERSION } from '../src/version.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const manifest = JSON.parse(read('../manifest.json'));

test('manifest 版本符合 x.y.z 格式', () => {
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
});

test('src/version.js 與 manifest 一致', () => {
  assert.equal(EXTENSION_VERSION, manifest.version);
});

test('dashboard-main.js 的 version 與 manifest 一致（content script 只能寫死）', () => {
  const src = read('../src/dashboard-main.js');
  const m = src.match(/window\.PBITokenBridge = \{\s*version: '([^']*)'/);
  assert.ok(m, 'dashboard-main.js 找不到 version 欄位');
  assert.equal(m[1], manifest.version);
});

test('popup.html 不再寫死版本號（應由 manifest 讀取）', () => {
  const html = read('../src/popup.html');
  const m = html.match(/<span class="ver" id="ver">([^<]*)<\/span>/);
  assert.ok(m, 'popup.html 缺少 #ver 元素');
  assert.equal(m[1].trim(), '—', 'popup.html 不應寫死版本號，應由 popup.js 填入');
});
