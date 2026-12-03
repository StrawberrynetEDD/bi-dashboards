/**
 * version.js — extension 版本號。
 *
 * 唯一來源係 manifest.json 嘅 "version"。
 * 由 `node scripts/sync-version.mjs` 自動生成，唔好手改。
 * 改版本流程：
 *   1. 改 manifest.json 嘅 "version"
 *   2. node scripts/sync-version.mjs    （會更新本檔同 dashboard 內嵌版本）
 */

export const EXTENSION_VERSION = '1.1.0';
