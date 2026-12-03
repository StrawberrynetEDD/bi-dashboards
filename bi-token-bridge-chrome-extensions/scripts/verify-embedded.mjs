/**
 * verify-embedded.mjs — 檢查嵌入到 HTML 嘅 bridge script 語法同版本標記。
 * 用法：node scripts/verify-embedded.mjs
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const extRoot = resolve(here, '..');
const repoRoot = resolve(extRoot, '..');
const manifest = JSON.parse(readFileSync(join(extRoot, 'manifest.json'), 'utf8'));

const START = '<!-- PBI_TOKEN_BRIDGE_START -->';
const END = '<!-- PBI_TOKEN_BRIDGE_END -->';

let failures = 0;
const fail = (msg) => {
  console.error(`  ✗ ${msg}`);
  failures++;
};
const pass = (msg) => console.log(`  ✓ ${msg}`);

for (const name of ['sales_performance_dashboard.html', 'supply_demand_dashboard.html']) {
  console.log(`\n${name}`);
  const html = readFileSync(join(repoRoot, name), 'utf8');

  const si = html.indexOf(START);
  const ei = html.indexOf(END);
  if (si < 0 || ei < 0) {
    fail('找不到 PBI_TOKEN_BRIDGE 標記');
    continue;
  }

  // 抽出 <script> ... </script> 逐段做語法檢查
  const block = html.slice(si, ei);
  const scripts = [...block.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  if (scripts.length === 0) fail('區塊內沒有 script');
  scripts.forEach((code, i) => {
    try {
      new vm.Script(code);
      pass(`script #${i + 1} 語法正確 (${code.split('\n').length} 行)`);
    } catch (err) {
      fail(`script #${i + 1} 語法錯誤：${err.message}`);
    }
  });

  // 版本標記
  const vm2 = html.match(/<!-- EXT_VERSION_START -->([^<]*)<!-- EXT_VERSION_END -->/);
  if (!vm2) {
    fail('找不到 EXT_VERSION 標記');
  } else if (vm2[1].trim() !== manifest.version) {
    fail(`頁面版本 ${vm2[1].trim()} ≠ manifest ${manifest.version}（請執行 scripts/sync-version.mjs）`);
  } else {
    pass(`版本標記 = ${manifest.version}`);
  }

  if (!html.includes('id="ext-version"')) fail('缺少 #ext-version 顯示位置');
  else pass('有 #ext-version 顯示位置');
}

// 檢查同步來源檔案版本一致
console.log('\n版本一致性');
const versionJs = readFileSync(join(extRoot, 'src', 'version.js'), 'utf8');
const vjs = versionJs.match(/EXTENSION_VERSION = '([^']*)'/);
if (!vjs) fail('src/version.js 缺少 EXTENSION_VERSION');
else if (vjs[1] !== manifest.version) fail(`src/version.js ${vjs[1]} ≠ manifest ${manifest.version}`);
else pass(`src/version.js = ${manifest.version}`);

const dashMain = readFileSync(join(extRoot, 'src', 'dashboard-main.js'), 'utf8');
const dm = dashMain.match(/window\.PBITokenBridge = \{\s*version: '([^']*)'/);
if (!dm) fail('dashboard-main.js 缺少 version');
else if (dm[1] !== manifest.version) fail(`dashboard-main.js ${dm[1]} ≠ manifest ${manifest.version}`);
else pass(`dashboard-main.js = ${manifest.version}`);

console.log(failures === 0 ? '\n全部通過' : `\n${failures} 項失敗`);
process.exit(failures === 0 ? 0 : 1);
