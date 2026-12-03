/**
 * token-flow.test.mjs — 測試「token 到手後關閉 Power BI 分頁並切返 Dashboard」嘅決策邏輯。
 * 執行：node --test test/token-flow.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  isTokenFlowUrl,
  normalisePendingEntries,
  pickReturnTarget,
} from '../src/token-flow.js';

// ------------------------------------------------------------ isTokenFlowUrl

test('Power BI 同 Microsoft 登入網域都算 token 流程', () => {
  assert.equal(isTokenFlowUrl('https://app.powerbi.com/home'), true);
  assert.equal(isTokenFlowUrl('https://login.microsoftonline.com/common/oauth2'), true);
  assert.equal(isTokenFlowUrl('https://login.live.com/oauth20_authorize'), true);
  assert.equal(isTokenFlowUrl('https://wabi-east-asia-a-primary-redirect.analysis.windows.net/'), false);
});

test('其他網站唔算 token 流程（唔應該被自動關閉）', () => {
  assert.equal(isTokenFlowUrl('https://github.com/'), false);
  assert.equal(isTokenFlowUrl('https://s42.strawberrynet.com/BiDashboards/pages/x.html'), false);
  assert.equal(isTokenFlowUrl('chrome://newtab/'), false);
});

test('空值或非字串安全回 false', () => {
  assert.equal(isTokenFlowUrl(null), false);
  assert.equal(isTokenFlowUrl(undefined), false);
  assert.equal(isTokenFlowUrl(''), false);
  assert.equal(isTokenFlowUrl(123), false);
});

test('唔會被相似域名騙到', () => {
  assert.equal(isTokenFlowUrl('https://evil-powerbi.com/'), false);
  assert.equal(isTokenFlowUrl('https://powerbi.com.evil.com/'), false);
});

// ---------------------------------------------------- normalisePendingEntries

test('舊格式（純 tabId number）會轉成物件', () => {
  assert.deepEqual(normalisePendingEntries([5, 7]), [{ tabId: 5 }, { tabId: 7 }]);
});

test('新舊格式混合都處理到', () => {
  const out = normalisePendingEntries([3, { tabId: 9, returnTabId: 1 }]);
  assert.deepEqual(out, [{ tabId: 3 }, { tabId: 9, returnTabId: 1 }]);
});

test('無效記錄被濾走', () => {
  assert.deepEqual(normalisePendingEntries([null, undefined, {}, { tabId: null }, { tabId: 2 }]), [
    { tabId: 2 },
  ]);
});

test('非陣列回空陣列', () => {
  assert.deepEqual(normalisePendingEntries(undefined), []);
  assert.deepEqual(normalisePendingEntries({ tabId: 1 }), []);
  assert.deepEqual(normalisePendingEntries('abc'), []);
});

// --------------------------------------------------------- pickReturnTarget

test('揀有 returnTabId 嘅記錄做返回目標', () => {
  const entries = [
    { tabId: 10, returnTabId: 1, returnWindowId: 100 },
    { tabId: 11, returnTabId: 1, returnWindowId: 100 },
  ];
  assert.deepEqual(pickReturnTarget(entries, [10, 11]), entries[0]);
});

test('returnTabId 等於自己（即係 Dashboard 就係被關嘅分頁）會被忽略', () => {
  const entries = [{ tabId: 10, returnTabId: 10 }];
  assert.equal(pickReturnTarget(entries, [10]), null);
});

test('returnTabId 已經被關咗就唔揀佢', () => {
  const entries = [
    { tabId: 10, returnTabId: 5 },
    { tabId: 11, returnTabId: 6 },
  ];
  assert.deepEqual(pickReturnTarget(entries, [10, 5]), { tabId: 11, returnTabId: 6 });
});

test('冇任何可返回目標時回 null（唔會亂切分頁）', () => {
  assert.equal(pickReturnTarget([{ tabId: 3 }], [3]), null);
  assert.equal(pickReturnTarget([], []), null);
  assert.equal(pickReturnTarget(undefined, undefined), null);
});
