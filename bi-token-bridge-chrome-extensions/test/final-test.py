"""最終驗證：按真實按鈕，確認 dashboard 收到並解析 Product List。"""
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

PORT = sys.argv[1] if len(sys.argv) > 1 else "9260"


def targets():
    with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json", timeout=8) as r:
        return json.load(r)


def ev(ws_url, expr, timeout=400):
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


def get_token():
    src = Path.home() / ("AppData/Local/Google/Chrome/User Data/Default/Local Extension Settings/"
                         "bgoedaonniojkidpelkkciokpmggfnaf/000003.log")
    tmp = Path(tempfile.mkdtemp()) / "s.log"
    shutil.copy2(src, tmp)
    text = tmp.read_bytes().decode("utf-8", errors="ignore")
    best = None
    for tok in re.findall(r"eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}", text):
        try:
            p = tok.split(".")[1]
            p += "=" * ((4 - len(p) % 4) % 4)
            c = json.loads(base64.urlsafe_b64decode(p))
        except Exception:
            continue
        if "powerbi" in str(c.get("aud", "")) and c.get("exp", 0) > time.time():
            if not best or c["exp"] > best[1]:
                best = (tok, c["exp"])
    return best[0] if best else None


all_t = targets()
page = next((t for t in all_t if t.get("type") == "page" and "dashboard-live" in t.get("url", "")), None)
sw = next((t for t in all_t if t.get("type") == "service_worker" and "src/background.js" in t.get("url", "")), None)
ws_p = page["webSocketDebuggerUrl"]

print("=== 1. 環境 + 按鈕 ===")
print(json.dumps(ev(ws_p, """({
  bridge: typeof window.PBITokenBridge,
  autoLoad: typeof window.autoLoadProductList,
  sheetjs: typeof XLSX,
  btnExists: !!document.getElementById('pbi-auto-load-btn'),
  btnText: (document.getElementById('pbi-auto-load-btn')||{}).textContent,
  dropZones: document.querySelectorAll('.drop-zone').length
})"""), ensure_ascii=False, indent=2))

tok = get_token()
if not tok:
    print("✗ 無有效 token")
    sys.exit(1)
print(f"\n=== 2. 注入 token（{len(tok)} 字元）===")
if not sw:
    ev(ws_p, "window.PBITokenBridge.getStatus()")
    time.sleep(2)
    all_t = targets()
    sw = next((t for t in all_t if t.get("type") == "service_worker" and "src/background.js" in t.get("url", "")), None)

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
print("token 已注入")

print("\n=== 3. 按真實按鈕（模擬使用者點擊）===")
t0 = time.time()
res = ev(ws_p, """
(async () => {
  const btn = document.getElementById('pbi-auto-load-btn');
  if (!btn) return { error: 'button not found' };
  const states = [];
  const orig = btn.textContent;
  btn.click();
  // 監察狀態變化
  const timer = setInterval(() => {
    const t = btn.textContent;
    if (states[states.length-1] !== t) states.push(t);
  }, 400);
  // 等完成或超時
  const done = await new Promise((resolve) => {
    const check = setInterval(() => {
      const t = btn.textContent;
      if (t.startsWith('✓') || t.startsWith('✗')) {
        clearInterval(check); clearInterval(timer); resolve(t);
      }
    }, 500);
    setTimeout(() => { clearInterval(check); clearInterval(timer); resolve('TIMEOUT: ' + btn.textContent); }, 240000);
  });
  return { finalState: done, states };
})()
""", timeout=400)
print(f"耗時 {time.time()-t0:.1f}s")
print(json.dumps(res, ensure_ascii=False, indent=2))

print("\n=== 4. 驗證 dashboard 內部狀態 ===")
time.sleep(4)
print(json.dumps(ev(ws_p, """(() => {
  const root = document.querySelector('#app');
  const inst = root && root.__vue_app__ && root.__vue_app__._instance;
  const ctx = inst ? (inst.setupState || inst.ctx || {}) : {};
  const txt = document.body.innerText;
  return {
    invFileName: ctx.invFile && ctx.invFile.name ? ctx.invFile.name : null,
    isDataLoaded: ctx.isDataLoaded && ctx.isDataLoaded.value !== undefined
                    ? ctx.isDataLoaded.value : ctx.isDataLoaded,
    invFileShownInUI: /Product List\\.xlsx/.test(txt),
    hasResetButton: /重設/.test(txt),
  };
})()"""), ensure_ascii=False, indent=2))
