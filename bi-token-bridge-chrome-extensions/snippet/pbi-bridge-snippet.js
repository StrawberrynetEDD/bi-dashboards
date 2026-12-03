/**
 * pbi-bridge-snippet.js — 貼入 Dashboard 用。
 *
 * 用法：把整段複製，貼在你 Supply_Demand_Dashboard_V65.html 的 </body> 之前。
 *
 * 提供的函數：
 *   await getPbiToken()                    // 取 token
 *   await pbiApi('/v1.0/myorg/groups')     // 打 Power BI REST API
 *   await fetchProductList()               // ★ 自動匯出 Product List（24k 筆）
 *   await fetchSalesRecords()              // ★ EDD 銷售明細
 *   await fetchPreset('product-list')      // 用其他 preset
 *
 * 注意：file:// 頁面在 Chrome 完全不能用 cookie（opaque origin，寫入會被靜默忽略），
 *       所以 token 存在 localStorage。
 */
(() => {
  const PBI_TOKEN_KEY = 'pbi_access_token';
  const PBI_TOKEN_META_KEY = 'pbi_access_token_meta';

  /** 把 token 寫入 localStorage，順便記住到期時間 */
  function persist(payload) {
    try {
      if (!payload || !payload.token) return;
      localStorage.setItem(PBI_TOKEN_KEY, payload.token);
      localStorage.setItem(
        PBI_TOKEN_META_KEY,
        JSON.stringify({
          expiresAtMs: (payload.info && payload.info.expiresAtMs) || null,
          user: (payload.info && payload.info.userPrincipalName) || null,
          tenantId: (payload.info && payload.info.tenantId) || null,
          savedAt: Date.now(),
        })
      );
      window.PBI_TOKEN = payload.token;
      window.dispatchEvent(new CustomEvent('pbi-token-updated', { detail: payload.info }));
    } catch (err) {
      console.warn('[pbi-bridge] 無法寫入 localStorage：', err);
    }
  }

  /** 從 localStorage 讀回（頁面重開後仍然有效） */
  function readPersisted() {
    try {
      const token = localStorage.getItem(PBI_TOKEN_KEY);
      if (!token) return null;
      const meta = JSON.parse(localStorage.getItem(PBI_TOKEN_META_KEY) || '{}');
      return { token, ...meta };
    } catch {
      return null;
    }
  }

  /**
   * 取得 token：先問 extension（最新），失敗就退回 localStorage。
   * 回傳 string | null。
   */
  window.getPbiToken = async function getPbiToken({ allowExpired = false } = {}) {
    if (window.PBITokenBridge) {
      try {
        const res = await window.PBITokenBridge.getToken();
        if (res && res.ok && res.token) {
          if (!res.expired || allowExpired) {
            persist(res);
            return res.token;
          }
        }
      } catch {
        /* extension 不可用，退回 localStorage */
      }
    }

    const cached = readPersisted();
    if (!cached) return null;
    if (!allowExpired && cached.expiresAtMs && cached.expiresAtMs <= Date.now()) return null;

    window.PBI_TOKEN = cached.token;
    return cached.token;
  };

  /**
   * 只問 extension 儲存。匯出一定用呢個 token；
   * localStorage 舊 token 唔算數，否則會跳過開 Power BI，匯出先爆 NO_TOKEN。
   */
  async function getExtensionToken() {
    if (!window.PBITokenBridge || typeof window.PBITokenBridge.getToken !== 'function') return null;
    try {
      const res = await window.PBITokenBridge.getToken();
      if (res && res.ok && res.token && !res.expired) {
        persist(res);
        return res.token;
      }
    } catch {
      /* extension 未注入 */
    }
    return null;
  }

  /**
   * 已攞到 token：叫 extension 即刻收尾（關閉 Power BI 分頁並切返 Dashboard）。
   * 唔會 throw，舊版 extension 冇呢個 API 就靜靜跳過。
   */
  function flushPendingClose() {
    if (!window.PBITokenBridge || typeof window.PBITokenBridge.flushPendingClose !== 'function') {
      return;
    }
    Promise.resolve()
      .then(() => window.PBITokenBridge.flushPendingClose())
      .catch(() => {
        /* 收尾失敗唔影響匯出 */
      });
  }

  /**
   * 確保 extension 有可用 token。冇就開 Power BI，等捕捉到先返回。
   * 回傳 string | null（超時都冇 → 多數係未登入）。
   */
  window.ensurePbiToken = async function ensurePbiToken({
    onProgress,
    timeoutMs = 75000,
    /** true = 彈到前景開 Power BI（首次／冇 token 時建議用） */
    foreground = false,
    /** true = 攞到新 token 後自動關閉「新開」嘅 Power BI 分頁 */
    closeOnCapture = false,
  } = {}) {
    let token = await getExtensionToken();
    if (token) return token;

    if (!window.PBITokenBridge || typeof window.PBITokenBridge.openPowerBI !== 'function') {
      return null;
    }

    if (typeof onProgress === 'function') {
      try {
        onProgress({ stage: 'opening-powerbi' });
      } catch {
        /* noop */
      }
    }

    try {
      await window.PBITokenBridge.openPowerBI({
        background: !foreground,
        closeOnCapture,
      });
    } catch (err) {
      console.warn('[pbi-bridge] 開 Power BI 失敗：', err);
    }

    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 2000));
      token = await getExtensionToken();
      if (token) {
        // 攞到 token 就交返 extension 收尾：關閉 Power BI 分頁並切返 Dashboard。
        // 唔 await（唔想拖慢匯出），但一定要發，否則跳轉中嘅分頁會冇人處理。
        if (closeOnCapture) flushPendingClose();
        return token;
      }
      if (typeof onProgress === 'function') {
        try {
          onProgress({ stage: 'waiting-powerbi' });
        } catch {
          /* noop */
        }
      }
    }

    // 放棄等 token：取消「攞到就關」嘅登記，免得之後突然關掉
    // 使用者已經開始使用嘅 Power BI 分頁。
    if (closeOnCapture) {
      try {
        await window.PBITokenBridge.cancelPendingClose();
      } catch {
        /* 舊版 bridge 冇呢個 API，忽略 */
      }
    }
    return null;
  };

  /** 舊版 bridge 冇 exportXlsx —— 畀個可以行動的錯誤訊息 */
  function assertBridgeSupportsExport() {
    if (typeof window.PBITokenBridge.exportXlsx !== 'function') {
      throw new Error(
        'Bridge 版本太舊：請到 chrome://extensions 按「EDD BI Token Bridge」嘅 ⟳ 重新載入，再按 F5 重新整理本頁'
      );
    }
  }

  /** 直接呼叫 Power BI REST API（經 extension 代理，繞過 file:// 的 CORS） */
  window.pbiApi = async function pbiApi(pathOrUrl, init) {
    if (!window.PBITokenBridge) {
      throw new Error('EDD BI Token Bridge 未載入：請確認 extension 已啟用並允許檔案網址存取');
    }
    const res = await window.PBITokenBridge.apiFetch(pathOrUrl, init);
    if (!res || !res.ok) {
      const msg = res && res.data && (res.data.error || res.data.message);
      throw new Error(`Power BI API ${res ? res.status : '?'}：${msg || '請求失敗'}`);
    }
    return res.data;
  };

  /**
   * 取指定 preset 的原始 xlsx，在頁面解析成 JSON 列。
   * （解析用頁面的 SheetJS CDN，避免 service worker 載 UMD 庫。）
   */
  window.fetchPreset = async function fetchPreset(name, opts) {
    if (!window.PBITokenBridge) throw new Error('EDD BI Token Bridge 未載入');
    if (typeof XLSX === 'undefined') throw new Error('頁面缺少 SheetJS（XLSX）');
    assertBridgeSupportsExport();

    const token = await ensurePbiToken();
    if (!token) {
      throw new Error('背景開咗 Power BI 都攞唔到 token：請喺 Power BI 分頁確認已登入，再試一次');
    }

    const res = await window.PBITokenBridge.exportXlsx(null, {
      payloadName: name,
      host: opts && opts.host,
    });

    if (!res || !res.ok) {
      const detail = res && (res.error || `HTTP ${res.status}`);
      const hint =
        res && res.status === 401
          ? '（token 可能已過期，回 Power BI 動一下再試）'
          : res && res.status === 403
            ? '（cluster 不對或帳號無權限）'
            : '';
      throw new Error(`匯出「${name}」失敗：${detail}${hint}`);
    }

    const wb = XLSX.read(res.xlsxBase64, { type: 'base64' });
    const first = wb.SheetNames[0];
    return XLSX.utils.sheet_to_json(wb.Sheets[first], { defval: null, raw: true });
  };

  /** 匯出 Product List（庫存 + 成本 + 品牌，dashboard 的「產品庫存」輸入） */
  window.fetchProductList = () => window.fetchPreset('product-list');

  /** 匯出 EDD Cosmetify 銷售明細（dashboard 的「載入銷售記錄」） */
  window.fetchSalesRecords = () => window.fetchPreset('sales-records');

  /** 匯出 PQ 在途明細（dashboard 的「載入採購在途 PQ」） */
  window.fetchPqReport = () => window.fetchPreset('pq-report');

  // -------------------------------------------------- 自動載入到 dashboard

  /** 由 Vue app 找出對應的隱藏 <input type="file"> */
  function findFileInput(target) {
    const input = document.querySelector(`input[data-pbi-target="${target}"]`);
    if (input) return input;

    // 退回：按 Vue refs 找
    const root = document.querySelector('#app');
    const inst = root && root.__vue_app__ && root.__vue_app__._instance;
    const refName = { sales: 'salesInputRef', inventory: 'invInputRef', pq: 'pqInputRef' }[target];
    if (inst && refName && inst.refs && inst.refs[refName]) {
      const r = inst.refs[refName];
      if (r instanceof HTMLInputElement) return r;
      if (r && r.$el instanceof HTMLInputElement) return r.$el;
    }

    // 最尾：按順序（sales, inventory, pq 就是三個 input 的順序）
    const all = document.querySelectorAll('input[type=file][accept*="xlsx"]');
    const idx = { sales: 0, inventory: 1, pq: 2 }[target];
    return all[idx] || null;
  }

  const PBI_EXPORT_HOST = 'https://wabi-east-asia-a-primary-redirect.analysis.windows.net';

  /**
   * 一鍵：從 Power BI API 拿 Excel，自動填入 dashboard 的載入欄位。
   * 把 xlsx bytes 包成 File，塞進隱藏的 <input type="file">，再 dispatch change。
   */
  window.autoLoadPreset = async function autoLoadPreset({
    payloadName,
    target,
    filename,
    host = PBI_EXPORT_HOST,
    onProgress,
    /** 若父流程已攞過 token，設 false 免重複開 BI */
    ensureToken = true,
    foregroundToken = false,
    closeTokenTabOnCapture = false,
    /** (presetPayload) => patchedPayload：匯出前改 preset（例如套用全域日期/Affiliate） */
    patchPayload = null,
    /** (rows) => rows：解析後過濾/改寫資料列（會重新打包 xlsx 先注入） */
    transformRows = null,
  } = {}) {
    if (!payloadName) throw new Error('autoLoadPreset 需要 payloadName');
    if (!target) throw new Error('autoLoadPreset 需要 target（sales / inventory / pq）');

    const report = (stage, detail) => {
      if (typeof onProgress === 'function') {
        try {
          onProgress({ stage, ...detail });
        } catch {
          /* noop */
        }
      }
    };

    if (typeof XLSX === 'undefined') {
      throw new Error('找不到 SheetJS：dashboard 應該已從 CDN 載入 XLSX');
    }
    if (!window.PBITokenBridge) {
      throw new Error('EDD BI Token Bridge 未載入：請確認 extension 已啟用並允許 file:// 存取');
    }
    assertBridgeSupportsExport();

    if (ensureToken) {
      report('token', {});
      const token = await ensurePbiToken({
        onProgress: report,
        foreground: foregroundToken,
        closeOnCapture: closeTokenTabOnCapture,
      });
      if (!token) {
        throw new Error('開咗 Power BI 都攞唔到 token：請喺分頁確認已登入，再試一次');
      }
    }

    const outName = filename || `${payloadName}.xlsx`;

    // 有 patchPayload 就先攞 preset 改完先匯出（例如套用全域篩選嘅日期/Affiliate）；
    // 冇就照舊俾 null，extension 用原裝 preset。
    let body = null;
    if (typeof patchPayload === 'function') {
      if (typeof window.PBITokenBridge.getPresetJson !== 'function') {
        throw new Error('extension 版本太舊：唔支援 getPresetJson（請更新 EDD BI Token Bridge）');
      }
      const presetRes = await window.PBITokenBridge.getPresetJson(payloadName);
      if (!presetRes || !presetRes.ok || !presetRes.payload) {
        throw new Error(`無法載入 preset「${payloadName}」做篩選套用`);
      }
      body = patchPayload(presetRes.payload);
    }

    report('exporting', { target, filename: outName, payloadName });
    const res = await window.PBITokenBridge.exportXlsx(body, body ? { host } : { payloadName, host });

    if (!res || !res.ok) {
      throw new Error(`匯出失敗：${(res && (res.error || `HTTP ${res.status}`)) || '未知錯誤'}`);
    }

    report('parsing', { bytes: res.bytes });
    const wb = XLSX.read(res.xlsxBase64, { type: 'base64' });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    let rows = XLSX.utils.sheet_to_json(sheet, { defval: null, raw: true });

    report('injecting', { rows: rows.length });
    const input = findFileInput(target);
    if (!input) throw new Error('找不到 dashboard 的檔案輸入框');

    let injectBytes = Uint8Array.from(atob(res.xlsxBase64), (c) => c.charCodeAt(0));
    if (typeof transformRows === 'function') {
      rows = transformRows(rows);
      const outWb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(outWb, XLSX.utils.json_to_sheet(rows), 'Data');
      injectBytes = XLSX.write(outWb, { bookType: 'xlsx', type: 'array' });
    }
    const file = new File([injectBytes], outName, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });

    const dt = new DataTransfer();
    dt.items.add(file);
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));

    report('done', { rows: rows.length, bytes: injectBytes.length, filename: outName, target, payloadName });

    return { ok: true, rows: rows.length, bytes: injectBytes.length, filename: outName, target, payloadName };
  };

  /** 填「2. 載入產品庫存」 */
  window.autoLoadProductList = (opts) =>
    window.autoLoadPreset({
      payloadName: 'product-list',
      target: 'inventory',
      filename: 'Product List.xlsx',
      ...opts,
    });

  /** 填「1. 載入銷售記錄」（EDD / Cosmetify / Year 2026 — 與 preset 篩選一致） */
  window.autoLoadSalesRecords = (opts) =>
    window.autoLoadPreset({
      payloadName: 'sales-records',
      target: 'sales',
      filename: 'TableDetail.xlsx',
      ...opts,
    });

  /** 填「3. PQ」（需 presets/pq-report.json；冇 preset 會失敗） */
  window.autoLoadPqReport = (opts) =>
    window.autoLoadPreset({
      payloadName: 'pq-report',
      target: 'pq',
      filename: 'PQ_report.xlsx',
      ...opts,
    });

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  function findProcessDataButton() {
    return Array.from(document.querySelectorAll('button')).find((b) =>
      (b.textContent || '').includes('立即開始運算分析')
    );
  }

  async function waitForProcessButton(maxMs = 30000) {
    const deadline = Date.now() + maxMs;
    while (Date.now() < deadline) {
      const btn = findProcessDataButton();
      if (btn) return btn;
      await sleep(200);
    }
    throw new Error('銷售與庫存已載入，但找不到「立即開始運算分析」按鈕');
  }

  async function waitForAnalysisDone(maxMs = 180000) {
    const deadline = Date.now() + maxMs;
    while (Date.now() < deadline) {
      if (!document.querySelector('.drop-zone')) return true;
      await sleep(400);
    }
    throw new Error('分析運算逾時（超過 ' + Math.round(maxMs / 1000) + ' 秒）');
  }

  async function presetAvailable(name) {
    if (!window.PBITokenBridge || typeof window.PBITokenBridge.listExportPayloads !== 'function') {
      return name === 'product-list' || name === 'sales-records' || name === 'pq-report';
    }
    try {
      const res = await window.PBITokenBridge.listExportPayloads();
      const presets = (res && res.presets) || [];
      const saved = (res && res.names) || [];
      return presets.includes(name) || saved.includes(name);
    } catch {
      return false;
    }
  }

  /**
   * 一鍵載入三表（銷售 → 庫存 → PQ 選填），然後自動撳「立即開始運算分析」。
   */
  window.autoLoadAllDatasets = async function autoLoadAllDatasets({
    includePq = true,
    autoAnalyze = true,
    foregroundToken = false,
    closeTokenTabOnCapture = false,
    onProgress,
    /** 銷售記錄表專用：匯出前改 preset（例如套用全域篩選） */
    patchSalesPayload = null,
    /** 銷售記錄表專用：解析後過濾資料列 */
    filterSalesRows = null,
  } = {}) {
    const report = (stage, detail) => {
      if (typeof onProgress === 'function') {
        try {
          onProgress({ stage, ...(detail || {}) });
        } catch {
          /* noop */
        }
      }
    };

    report('token', { message: '檢查 Power BI token…' });
    const token = await ensurePbiToken({
      onProgress: report,
      foreground: foregroundToken,
      closeOnCapture: closeTokenTabOnCapture,
    });
    if (!token) {
      throw new Error('開咗 Power BI 都攞唔到 token：請喺分頁確認已登入');
    }

    const steps = [
      {
        payloadName: 'sales-records',
        target: 'sales',
        filename: 'TableDetail.xlsx',
        label: '銷售記錄',
        required: true,
      },
      {
        payloadName: 'product-list',
        target: 'inventory',
        filename: 'Product List.xlsx',
        label: '產品庫存',
        required: true,
      },
    ];

    if (includePq) {
      steps.push({
        payloadName: 'pq-report',
        target: 'pq',
        filename: 'PQ_report.xlsx',
        label: 'PQ 在途',
        required: false,
      });
    }

    const results = [];
    for (const step of steps) {
      if (!step.required) {
        const has = await presetAvailable(step.payloadName);
        if (!has) {
          results.push({ ...step, ok: false, skipped: true, reason: '未有 pq-report preset' });
          report('dataset-skipped', { label: step.label, reason: '未設定 PQ export payload' });
          continue;
        }
      }

      report('dataset', { label: step.label, payloadName: step.payloadName });
      try {
        const r = await autoLoadPreset({
          payloadName: step.payloadName,
          target: step.target,
          filename: step.filename,
          ensureToken: false,
          patchPayload: step.target === 'sales' ? patchSalesPayload : null,
          transformRows: step.target === 'sales' ? filterSalesRows : null,
          onProgress: (ev) => report(ev.stage, { ...ev, parent: step.label }),
        });
        results.push({ ...step, ok: true, rows: r.rows });
        report('dataset-done', { label: step.label, rows: r.rows });
      } catch (err) {
        if (!step.required) {
          results.push({ ...step, ok: false, skipped: true, error: String(err.message || err) });
          report('dataset-skipped', { label: step.label, error: String(err.message || err) });
          continue;
        }
        throw err;
      }
    }

    if (autoAnalyze) {
      report('analyzing', { message: '觸發運算分析…' });
      await sleep(300);
      const btn = await waitForProcessButton();
      btn.click();
      report('analyzing-running', { message: '解析 Excel 並關聯運算…' });
      await waitForAnalysisDone();
      report('done', { message: '分析完成' });
    }

    return { ok: true, results };
  };

  // 被動接收 extension 推送的新 token，即時寫入 localStorage
  if (window.PBITokenBridge && typeof window.PBITokenBridge.onToken === 'function') {
    window.PBITokenBridge.onToken(persist);
  }
  window.addEventListener('message', (ev) => {
    if (ev.source !== window) return;
    const d = ev.data;
    if (d && d.source === 'pbi-token-bridge' && d.type === 'PBI_BRIDGE_PUSH' && d.event === 'token') {
      persist(d.payload);
    }
  });

  // 開頁時若已有快取，直接掛上
  const cached = readPersisted();
  if (cached && (!cached.expiresAtMs || cached.expiresAtMs > Date.now())) {
    window.PBI_TOKEN = cached.token;
  }

  /**
   * 把 extension 版本顯示喺頁面（#ext-version）。
   * 方便一眼睇到「頁面有冇配到最新 extension」—— 呢個係最常見嘅排查盲點。
   */
  window.showBridgeVersion = async function showBridgeVersion(selector = '#ext-version') {
    const el = document.querySelector(selector);
    if (!el) return null;
    if (!window.PBITokenBridge || typeof window.PBITokenBridge.getStatus !== 'function') {
      el.textContent = '未安裝';
      el.classList.add('text-red-500');
      return null;
    }
    try {
      const status = await window.PBITokenBridge.getStatus();
      const v = (status && status.version) || '?';
      el.textContent = 'v' + v;
      el.classList.remove('text-red-500');
      return v;
    } catch {
      el.textContent = '未連線';
      el.classList.add('text-red-500');
      return null;
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => window.showBridgeVersion());
  } else {
    window.showBridgeVersion();
  }

  console.info(
    '%c EDD BI Token Bridge ',
    'background:#106ebe;color:#fff;border-radius:3px',
    `已載入。autoLoadAllDatasets() 一鍵三表｜ extension ${
      window.PBITokenBridge ? '在線' : '未偵測到'
    }`
  );
})();
