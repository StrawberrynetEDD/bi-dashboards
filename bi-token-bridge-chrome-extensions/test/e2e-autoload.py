"""端到端測試：從 token → /export/xlsx → 自動填入 input。"""
import base64
import json
import sys
import time
import urllib.request
from pathlib import Path

import websocket

PORT = sys.argv[1] if len(sys.argv) > 1 else "9240"
ROOT = Path(__file__).resolve().parent.parent


def targets():
    with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json", timeout=5) as r:
        return json.load(r)


def ev(ws_url, expr, timeout=180):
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
                return r.get("value", r)
    finally:
        ws.close()


def get_real_token():
    """從 Chrome extension storage 抽真實 token。"""
    import re, shutil, tempfile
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
page = next((t for t in all_t if t.get("type") == "page" and "8899" in t.get("url", "")), None)
sw = next((t for t in all_t if t.get("type") == "service_worker" and "src/background.js" in t.get("url", "")), None)
print("page:", page["url"])
print("sw  :", sw["url"])

print("\n=== 0. snippet 是否載入 ===")
print(ev(page["webSocketDebuggerUrl"],
         "({bridge: typeof window.PBITokenBridge, autoLoad: typeof window.autoLoadProductList, sheetjs: typeof XLSX})"))

tok = get_real_token()
if not tok:
    print("✗ 找不到真實 token")
    sys.exit(1)
print(f"\n=== 1. 注入真實 token（{len(tok)} 字元）===")
print(ev(sw["webSocketDebuggerUrl"], f"""(async () => {{
  const info = {{ valid: true, expiresAtMs: {int(time.time()*1000)+3600000},
                  userPrincipalName: 'nouris@strawberrynet.com',
                  tenantId: '15bd4ccf-7570-447b-9bb5-755c9d8a52ef',
                  isPowerBiAudience: true }};
  await chrome.storage.local.set({{ pbiToken: {{
    token: {json.dumps(tok)}, info, verify: {{ok:true,status:200}},
    sourceUrl: 'test-capture', capturedAt: Date.now()
  }} }});
  return 'stored';
}})()"""))

print("\n=== 2. 頁面 getPbiToken() ===")
print(ev(page["webSocketDebuggerUrl"],
         "window.getPbiToken().then(t => ({ok: !!t, len: t?t.length:0}))"))

print("\n=== 3. autoLoadProductList() 完整流程（可能需 30-60 秒）===")
t0 = time.time()
res = ev(page["webSocketDebuggerUrl"], """
window.autoLoadProductList({ onProgress: p => console.log('stage:', p.stage) })
  .then(r => r).catch(e => ({ error: String(e.message || e) }))
""")
print(f"耗時 {time.time()-t0:.1f}s")
print(json.dumps(res, ensure_ascii=False, indent=2))

print("\n=== 4. 確認 input 真的收到檔案 ===")
time.sleep(2)
print(json.dumps(ev(page["webSocketDebuggerUrl"],
    "({ loaded: window.__loadedFiles, result: document.getElementById('result').textContent })"),
    ensure_ascii=False, indent=2))

print("\n=== 5. 清理 ===")
print(ev(sw["webSocketDebuggerUrl"], "chrome.storage.local.clear().then(()=>'cleared')"))
