# 版本記錄

版本號唯一來源：`bi-token-bridge-chrome-extensions/manifest.json` 的 `version`。

## 改版流程

```bash
cd bi-token-bridge-chrome-extensions
node scripts/release.mjs 1.1.1
```

呢個腳本會自動做：
1. 更新 `manifest.json` 版本
2. 同步 `src/version.js`、`src/dashboard-main.js`、兩個 dashboard 的版本標記
3. 驗證嵌入的 script 語法同版本一致性

之後：
1. 去 `chrome://extensions` 按 **EDD BI Token Bridge** 的 ⟳ 重新載入
2. F5 兩個 dashboard
3. Commit

> dashboard 頁面底部會顯示「頁面 vX.Y.Z ・ 擴充功能 vA.B.C」。
> 兩個數字不一致就代表 extension 未 reload，或者 HTML 未重新部署。

## 版本歷史

### 1.1.0 — 2026-12-03
- 修正重新取得 token 後 Power BI 分頁不關閉、以及不返回原 dashboard 分頁
  - drain 必須 await 完才回應（MV3 service worker 會在回應後休眠）
  - 分頁跳轉中（URL 未定）不再被誤判為「使用者已離開」而放棄關閉
  - 記錄並返回發起請求的 dashboard 分頁與視窗
  - 新增 `FLUSH_PENDING_CLOSE`：dashboard 取得 token 後主動要求收尾，內部重試
  - 新增 `CANCEL_PENDING_CLOSE`：等待超時就取消，不會之後突然關掉使用者正在用的分頁
  - 5 分鐘過期保護、支援舊格式 pending 記錄
- 新增版本號機制：popup 與 dashboard 均顯示版本
- 新增 `FETCH_JSON` 代理與 affiliate 多選篩選（見 sales dashboard）

### 1.0.0
- 初版：Power BI token 擷取、注入 dashboard、匯出 xlsx
