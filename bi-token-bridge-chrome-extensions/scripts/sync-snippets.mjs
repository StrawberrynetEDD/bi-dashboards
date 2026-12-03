/**
 * sync-snippets.mjs — 將 snippet/*.js 重新嵌入到各 dashboard HTML 的
 * <!-- PBI_TOKEN_BRIDGE_START --> ... <!-- PBI_TOKEN_BRIDGE_END --> 區塊。
 *
 * 用法：node scripts/sync-snippets.mjs
 *
 * 規則：
 *   - 每個 snippet 以 <script> ... </script> 包住，順序同 SNIPPETS 定義一致。
 *   - 用 LF 換行 + UTF-8（無 BOM）寫返，避免 Windows CRLF / BOM 問題。
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const extRoot = resolve(here, '..');
const repoRoot = resolve(extRoot, '..');

const START = '<!-- PBI_TOKEN_BRIDGE_START -->';
const END = '<!-- PBI_TOKEN_BRIDGE_END -->';

// 每個頁面要嵌入嘅 snippet（順序重要：bridge → loading → 功能）
const TARGETS = [
  {
    file: join(repoRoot, 'sales_performance_dashboard.html'),
    snippets: [
      'pbi-bridge-snippet.js',
      'pbi-loading.js',
      'pbi-dashboard-dock.js',       // 右側切換列 + 共用篩選
      'pbi-affiliate-filter.js',     // 日期 + Affiliate（同一套，唔好再喺 autoload 綁一次）
      'pbi-sales-performance-autoload.js',
    ],
  },
  {
    file: join(repoRoot, 'supply_demand_dashboard.html'),
    snippets: [
      'pbi-bridge-snippet.js',
      'pbi-loading.js',
      'pbi-sales-scope.js',        // 銷售表 payload patch（年份／Affiliate／逐行過濾）
      'pbi-dashboard-dock.js',     // 右側切換列 + 共用篩選
      'pbi-affiliate-filter.js',   // 日期 + Affiliate 篩選
      'pbi-auto-load.js',          // 一鍵載入三表
    ],
  },
];

function readSnippet(name) {
  return readFileSync(join(extRoot, 'snippet', name), 'utf8').replace(/\r\n/g, '\n');
}

function buildBlock(snippets) {
  const parts = [START];
  for (const name of snippets) {
    parts.push('<script>');
    parts.push(readSnippet(name).trimEnd());
    parts.push('</scr' + 'ipt>');
  }
  parts.push(END);
  return parts.join('\n');
}

let touched = 0;
for (const t of TARGETS) {
  let html;
  try {
    html = readFileSync(t.file, 'utf8').replace(/\r\n/g, '\n');
  } catch (err) {
    console.error(`✗ 讀唔到 ${t.file}: ${err.message}`);
    process.exit(1);
  }
  const si = html.indexOf(START);
  const ei = html.indexOf(END);
  if (si < 0 || ei < 0 || ei <= si) {
    console.error(`✗ ${t.file} 搵唔到 PBI_TOKEN_BRIDGE 標記`);
    process.exit(1);
  }
  const block = buildBlock(t.snippets);
  const next = html.slice(0, si) + block + html.slice(ei + END.length);
  if (next !== html) {
    writeFileSync(t.file, next, 'utf8');
    console.log(`✓ ${t.file.split(/[\\/]/).pop()} 已同步（${t.snippets.join(', ')}）`);
    touched++;
  } else {
    console.log(`· ${t.file.split(/[\\/]/).pop()} 已是最新`);
  }
}

console.log(touched ? `\n已更新 ${touched} 個檔案` : '\n所有檔案已是最新');
