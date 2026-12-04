/**
 * sync-version.mjs — 由 manifest.json 同步版本號到所有需要顯示版本嘅地方。
 *
 * 用法：node scripts/sync-version.mjs
 *       node scripts/sync-version.mjs 1.2.0   （同時改埋 manifest 版本）
 *
 * 會更新：
 *   - src/version.js                      （extension 內部常數）
 *   - 各 HTML 內嘅 <!-- EXT_VERSION_START --> ... <!-- EXT_VERSION_END --> 區塊
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const extRoot = resolve(here, '..');
const repoRoot = resolve(extRoot, '..');

const manifestPath = join(extRoot, 'manifest.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

const requested = process.argv[2];
if (requested) {
  if (!/^\d+\.\d+\.\d+$/.test(requested)) {
    console.error(`版本格式要係 x.y.z，收到：${requested}`);
    process.exit(1);
  }
  // 只改版本號一行，保留 manifest 原本嘅排版（避免產生無關 diff）
  const raw = readFileSync(manifestPath, 'utf8');
  const nextRaw = raw.replace(/("version"\s*:\s*")[^"]*(")/, `$1${requested}$2`);
  if (nextRaw === raw) {
    console.error('manifest.json 找不到 version 欄位');
    process.exit(1);
  }
  writeFileSync(manifestPath, nextRaw, 'utf8');
  manifest.version = requested;
  console.log(`manifest.json → ${requested}`);
}

const version = manifest.version;

// 1) src/version.js
const versionJsPath = join(extRoot, 'src', 'version.js');
const versionJs = readFileSync(versionJsPath, 'utf8');
const nextVersionJs = versionJs.replace(
  /export const EXTENSION_VERSION = '[^']*';/,
  `export const EXTENSION_VERSION = '${version}';`
);
if (nextVersionJs !== versionJs) {
  writeFileSync(versionJsPath, nextVersionJs, 'utf8');
  console.log(`src/version.js → ${version}`);
}

// 2) src/dashboard-main.js（content script 唔支援 import，只能寫死版本）
const dashMainPath = join(extRoot, 'src', 'dashboard-main.js');
const dashMain = readFileSync(dashMainPath, 'utf8');
const nextDashMain = dashMain.replace(
  /(window\.PBITokenBridge = \{\s*version: ')[^']*(')/,
  `$1${version}$2`
);
if (nextDashMain !== dashMain) {
  writeFileSync(dashMainPath, nextDashMain, 'utf8');
  console.log(`src/dashboard-main.js → ${version}`);
}

// 3) HTML 內嘅版本標記區塊
const START = '<!-- EXT_VERSION_START -->';
const END = '<!-- EXT_VERSION_END -->';
const targets = [
  join(repoRoot, 'sales_performance_dashboard.html'),
  join(repoRoot, 'supply_demand_dashboard.html'),
];

let touched = 0;
for (const file of targets) {
  let html;
  try {
    html = readFileSync(file, 'utf8');
  } catch {
    continue;
  }
  const si = html.indexOf(START);
  const ei = html.indexOf(END);
  if (si < 0 || ei < 0 || ei <= si) continue;

  const block = `${START}${version}${END}`;
  const next = html.slice(0, si) + block + html.slice(ei + END.length);
  if (next !== html) {
    writeFileSync(file, next, 'utf8');
    console.log(`${file.split(/[\\/]/).pop()} → ${version}`);
    touched++;
  }
}

// 4) 供頁面檢查有沒有新版本。舊頁面會 no-store 讀這個檔。
if (touched === 0) console.log('（HTML 版本標記已是最新，或未加入標記）');

const versionJsonPath = join(repoRoot, 'version.json');
writeFileSync(versionJsonPath, JSON.stringify({ version: version }, null, 2) + '\n', 'utf8');
console.log(`version.json → ${version}`);

console.log(`\n目前版本：${version}`);
