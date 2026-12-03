/**
 * release.mjs — 一次過完成改版要做嘅事。
 *
 * 用法：
 *   node scripts/release.mjs 1.1.1           改版本 + 同步 + 驗證
 *   node scripts/release.mjs 1.1.1 --bump    （同上）
 *
 * 做嘅事：
 *   1. 更新 manifest.json 版本
 *   2. 同步 src/version.js、src/dashboard-main.js、兩個 dashboard 嘅版本標記
 *   3. 驗證嵌入嘅 script 語法同版本一致性
 */

import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const node = process.execPath;

const version = process.argv[2];
if (!version || !/^\d+\.\d+\.\d+$/.test(version)) {
  console.error('用法：node scripts/release.mjs <x.y.z>');
  process.exit(1);
}

const run = (script, args = []) =>
  execFileSync(node, [join(here, script), ...args], { stdio: 'inherit' });

console.log(`\n=== 1/2 同步版本 → ${version} ===`);
run('sync-version.mjs', [version]);

console.log('\n=== 2/2 驗證 ===');
run('verify-embedded.mjs');

console.log(`\n完成。記得去 chrome://extensions 重新載入 extension，然後 F5 dashboard。`);
