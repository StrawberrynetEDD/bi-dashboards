"""驗證真實 file:// dashboard 的完整流程。"""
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

PORT = sys.argv[1] if len(sys.argv) > 1 else "9270"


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
                if "value" in r:
                    return r["value"]
                return {k: v for k, v in r.items() if k in ("type", "description")}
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
page = next((t for t in all_t if t.get("type") == "page" and "Supply_Demand" in t.get("url", "")), None)
sw = next((t for t in all_t if t.get("type") == "service_worker" and "src/background.js" in t.get("url", "")), None)

if not page:
    print("✗ 找不到 dashboard")
    for t in all_t:
        print(" ", t.get("type"), t.get("url", "")[:90])
    sys.exit(1)

ws_p = page["webSocketDebuggerUrl"]
print("page:", page["url"])
print("protocol:", "file://" if page["url"].startswith("file:") else "http")

print("\n=== 1. file:// 環境下的注入狀態 ===")
s = ev(ws_p, """({
  bridge: typeof window.PBITokenBridge,
  autoLoad: typeof window.autoLoadProductList,
  getPbiToken: typeof window.getPbiToken,
  sheetjs: typeof XLSX,
  autoBtn: !!document.getElementById('pbi-auto-load-btn'),
  cookieWorks: (function(){ try { document.cookie='t=1'; return document.cookie.indexOf('t=1')>-1; } catch(e){ return 'throw'; } })(),
  localStorageWorks: (function(){ try { localStorage.setItem('__t','1'); var v=localStorage.getItem('__t'); localStorage.removeItem('__t'); return v==='1'; } catch(e){ return 'throw'; } })()
})""")
print(json.dumps(s, ensure_ascii=False, indent=2))

if s.get("bridge") != "object":
    print("\n⚠ bridge 未注入 — file:// 需要「允許存取檔案網址」權限")
    print("   這是 Chrome 的設計，必須在 chrome://extensions 手動開啟")
    sys.exit(2)

tok = get_token()
if not tok:
    print("✗ 無有效 token")
    sys.exit(1)
print(f"\n=== 2. 注入 token ===")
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
print("done")

print("\n=== 3. 按按鈕（真實 file:// 環境）===")
t0 = time.time()
res = ev(ws_p, """
(async () => {
  const btn = document.getElementById('pbi-auto-load-btn');
  if (!btn) return { error: 'button not found' };
  const states = [btn.textContent];
  btn.click();
  const timer = setInterval(() => {
    if (states[states.length-1] !== btn.textContent) states.push(btn.textContent);
  }, 400);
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

print("\n=== 4. dashboard 內部狀態 ===")
time.sleep(4)
print(json.dumps(ev(ws_p, """(() => {
  const root = document.querySelector('#app');
  const inst = root && root.__vue_app__ && root.__vue_app__._instance;
  const ctx = inst ? (inst.setupState || inst.ctx || {}) : {};
  return {
    invFileName: ctx.invFile && ctx.invFile.name ? ctx.invFile.name : null,
    isDataLoaded: ctx.isDataLoaded && ctx.isDataLoaded.value !== undefined
                    ? ctx.isDataLoaded.value : ctx.isDataLoaded,
  };
})()"""), ensure_ascii=False, indent=2))
