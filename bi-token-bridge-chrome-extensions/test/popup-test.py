"""測試 popup 的渲染與按鈕行為（截圖 + DOM 檢查）。"""
import base64
import json
import sys
import time
import urllib.request
from pathlib import Path

import websocket

PORT = sys.argv[1] if len(sys.argv) > 1 else "9226"
ROOT = Path(__file__).resolve().parent.parent


def targets():
    with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json", timeout=5) as r:
        return json.load(r)


def call(ws_url, method, params=None, timeout=25):
    ws = websocket.create_connection(ws_url, timeout=timeout)
    try:
        ws.send(json.dumps({"id": 1, "method": method, "params": params or {}}))
        while True:
            m = json.loads(ws.recv())
            if m.get("id") == 1:
                return m.get("result", m.get("error"))
    finally:
        ws.close()


def ev(ws_url, expr):
    r = call(ws_url, "Runtime.evaluate",
             {"expression": expr, "awaitPromise": True, "returnByValue": True})
    if r and "result" in r:
        return r["result"].get("value", r["result"])
    return r


all_t = targets()
sw = next((t for t in all_t if t.get("type") == "service_worker" and "src/background.js" in t.get("url", "")), None)
ext_id = sw["url"].split("/")[2]
print("Extension ID:", ext_id)

# 用 CDP 新開一個 popup 頁
popup_url = f"chrome-extension://{ext_id}/src/popup.html"
print("\n=== 建立 popup target ===")
res = call(sw["webSocketDebuggerUrl"], "Target.createTarget", {"url": popup_url})
print("createTarget:", res)
time.sleep(2.5)

all_t = targets()
popup = next((t for t in all_t if "popup.html" in t.get("url", "")), None)
if not popup:
    print("popup 沒開成，現有 targets：")
    for t in all_t:
        print(" ", t.get("type"), t.get("url", "")[:90])
    sys.exit(1)

ws_p = popup["webSocketDebuggerUrl"]
print("Popup:", popup["url"])

print("\n=== 1. 空狀態渲染 ===")
print(ev(ws_p, """({
  statusText: document.getElementById('statusText').textContent,
  dotClass: document.getElementById('dot').className,
  tokenPlaceholder: document.getElementById('token').placeholder,
  buttons: [...document.querySelectorAll('button')].map(b => b.id).filter(Boolean),
  size: { w: document.body.scrollWidth, h: document.body.scrollHeight }
})"""))

print("\n=== 2. 塞入有效 token 後重繪 ===")
b64 = lambda o: base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip("=")
now = int(time.time())
tok = (f"{b64({'alg':'RS256','typ':'JWT'})}."
       f"{b64({'aud':'https://analysis.windows.net/powerbi/api','tid':'15bd4ccf-7570-447b-9bb5-755c9d8a52ef','upn':'nouris@example.com','name':'Nouris','iat':now,'exp':now+3600,'jti':'x'*40})}."
       f"{'s'*342}")

print(ev(sw["webSocketDebuggerUrl"], f"""(async () => {{
  await chrome.storage.local.set({{ pbiToken: {{
    token: {json.dumps(tok)},
    info: {{ valid: true, tenantId: '15bd4ccf-7570-447b-9bb5-755c9d8a52ef',
             userPrincipalName: 'nouris@example.com', name: 'Nouris',
             expiresAtMs: {int(time.time()*1000)+3600000}, isPowerBiAudience: true }},
    verify: {{ ok: true, status: 200, workspaceCount: 3, checkedAt: Date.now() }},
    sourceUrl: 'test', capturedAt: Date.now()
  }} }});
  return 'stored';
}})()"""))
time.sleep(2.5)

print(ev(ws_p, """({
  statusText: document.getElementById('statusText').textContent,
  dotClass: document.getElementById('dot').className,
  who: document.getElementById('who').textContent,
  tid: document.getElementById('tid').textContent,
  exp: document.getElementById('exp').textContent,
  verify: document.getElementById('verify').textContent,
  tokenLen: document.getElementById('token').value.length
})"""))

print("\n=== 3. 截圖 ===")
shot = call(ws_p, "Page.captureScreenshot", {"format": "png"})
out = ROOT / "test" / "popup-screenshot.png"
if shot and "data" in shot:
    out.write_bytes(base64.b64decode(shot["data"]))
    print("已儲存:", out, f"({out.stat().st_size} bytes)")
else:
    print("截圖失敗:", shot)

print("\n=== 4. 清理 ===")
print(ev(sw["webSocketDebuggerUrl"], "chrome.storage.local.clear().then(()=>'cleared')"))
