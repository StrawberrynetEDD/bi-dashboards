"""驗證 dashboard 內部是否真的解析到 Product List 資料。"""
import base64
import json
import re
import shutil
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

import websocket

PORT = sys.argv[1] if len(sys.argv) > 1 else "9251"


def targets():
    with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json", timeout=8) as r:
        return json.load(r)


def ev(ws_url, expr, timeout=240):
    ws = websocket.create_connection(ws_url, timeout=timeout)
    try:
        ws.send(json.dumps({"id": 1, "method": "Runtime.evaluate", "params": {
            "expression": expr, "awaitPromise": True,
            "returnByValue": True, "userGesture": True}}))
        while True:
            m = json.loads(ws.recv())
            if m.get("id") == 1:
                if "error" in m:
                    return {"CDP_ERR": m["error"]}
                r = m.get("result", {}).get("result", {})
                return r.get("value", {k: v for k, v in r.items() if k in ("type", "description")})
    finally:
        ws.close()


def get_real_token():
    src = Path.home() / ("AppData/Local/Google/Chrome/User Data/Default/Local Extension Settings/"
                         "bgoedaonniojkidpelkkciokpmggfnaf/000003.log")
    if not src.exists():
        return None
    tmp = Path(tempfile.mkdtemp()) / "s.log"
    shutil.copy2(src, tmp)
    text = tmp.read_bytes().decode("utf-8", errors="ignore")
    for tok in re.findall(r"eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}", text):
        try:
            p = tok.split(".")[1]
            p += "=" * ((4 - len(p) % 4) % 4)
            c = json.loads(base64.urlsafe_b64decode(p))
        except Exception:
            continue
        if "powerbi" in str(c.get("aud", "")) and c.get("exp", 0) > time.time():
            return tok
    return None


all_t = targets()
page = next((t for t in all_t if t.get("type") == "page" and "dashboard-live" in t.get("url", "")), None)
sw = next((t for t in all_t if t.get("type") == "service_worker" and "src/background.js" in t.get("url", "")), None)

if not page:
    print("✗ 找不到 dashboard 頁面")
    for t in all_t:
        print(" ", t.get("type"), t.get("url", "")[:80])
    sys.exit(1)

ws_p = page["webSocketDebuggerUrl"]
print("page:", page["url"])
print("sw  :", sw["url"] if sw else "（休眠中，改用頁面 bridge 注入 token）")

print("=== 檢查現有狀態（是否已載入）===")
print(json.dumps(ev(ws_p, """(() => {
  const txt = document.body.innerText;
  return {
    hasInvFile: /Product List\.xlsx/.test(txt),
    hasSalesFile: /TableDetail|Table Detail/.test(txt),
    loadingPromptVisible: txt.includes('立即開始運算分析'),
    tabsVisible: /總覽與警示/.test(txt),
  };
})()"""), ensure_ascii=False, indent=2))

tok = get_real_token()
if not tok:
    print("✗ 無 token")
    sys.exit(1)

print("\n=== 注入 token 並重新自動載入 ===")
if sw:
    ev(sw["webSocketDebuggerUrl"], f"""(async () => {{
      await chrome.storage.local.set({{ pbiToken: {{
        token: {json.dumps(tok)},
        info: {{ valid: true, expiresAtMs: {int(time.time()*1000)+3600000},
                 userPrincipalName: 'nouris@strawberrynet.com',
                 tenantId: '15bd4ccf-7570-447b-9bb5-755c9d8a52ef', isPowerBiAudience: true }},
        verify: {{ok:true,status:200}}, sourceUrl: 'test', capturedAt: Date.now()
      }} }});
      return 'stored';
    }})()""")
    print("token 已寫入 chrome.storage")
else:
    # service worker 休眠時，直接寫頁面的 localStorage 快取
    ev(ws_p, f"""(() => {{
      localStorage.setItem('pbi_access_token', {json.dumps(tok)});
      localStorage.setItem('pbi_access_token_meta', JSON.stringify({{
        expiresAtMs: {int(time.time()*1000)+3600000},
        user: 'nouris@strawberrynet.com'
      }}));
      window.PBI_TOKEN = {json.dumps(tok)};
      return 'page-cached';
    }})()""")
    print("token 已寫入頁面 localStorage")

t0 = time.time()
res = ev(ws_p, """
(async () => {
  const log = [];
  try {
    const r = await window.autoLoadProductList({ onProgress: s => log.push(s.stage) });
    return { ok: true, r, log };
  } catch (e) { return { ok: false, error: String(e.message || e), log }; }
})()
""")
print(f"耗時 {time.time()-t0:.1f}s")
print(json.dumps(res, ensure_ascii=False, indent=2))

print("\n=== 等 dashboard 完成解析 ===")
time.sleep(8)

print(json.dumps(ev(ws_p, """(() => {
  const txt = document.body.innerText;
  return {
    invFileShown: /Product List\\.xlsx/.test(txt),
    tabsVisible: /總覽與警示/.test(txt),
    hasKpiText: /缺貨產品總數/.test(txt),
    hasComputeBtn: /立即開始運算分析/.test(txt),
    totalTextLen: txt.length,
  };
})()"""), ensure_ascii=False, indent=2))

print("\n=== 嘗試讀 Vue 內部 state（invFile 名稱）===")
print(json.dumps(ev(ws_p, """(() => {
  const root = document.querySelector('#app');
  const inst = root && root.__vue_app__ && root.__vue_app__._instance;
  if (!inst) return { error: 'no vue instance' };
  const ctx = inst.setupState || inst.ctx || {};
  return {
    invFileName: ctx.invFile && ctx.invFile.name ? ctx.invFile.name : null,
    isDataLoaded: ctx.isDataLoaded && ctx.isDataLoaded.value !== undefined
                    ? ctx.isDataLoaded.value : ctx.isDataLoaded,
  };
})()"""), ensure_ascii=False, indent=2))
