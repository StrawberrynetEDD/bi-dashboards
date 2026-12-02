"""量測 export 各階段耗時，找出瓶頸。"""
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
HOST = "https://wabi-east-asia-a-primary-redirect.analysis.windows.net"


def targets():
    with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json", timeout=8) as r:
        return json.load(r)


def ev(ws_url, expr, timeout=300):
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
ws_p = page["webSocketDebuggerUrl"]

tok = get_real_token()
if not tok:
    print("✗ 無 token")
    sys.exit(1)

payload = json.loads(Path("test/payload-productlist.json").read_text(encoding="utf-8"))

print("=== A. 直接在頁面 fetch（不經 extension）計時 ===")
# 先把 token 放進頁面
ev(ws_p, f"window.__TEST_TOKEN = {json.dumps(tok)}; 'ok'")

t0 = time.time()
res = ev(ws_p, f"""
(async () => {{
  const t0 = performance.now();
  const body = JSON.stringify({json.dumps(payload)});
  const t1 = performance.now();
  try {{
    const res = await fetch('{HOST}/export/xlsx', {{
      method: 'POST',
      headers: {{
        'Authorization': 'Bearer ' + window.__TEST_TOKEN,
        'Content-Type': 'application/json;charset=UTF-8',
        'Accept': 'application/octet-stream',
        'Origin': 'https://app.powerbi.com'
      }},
      body
    }});
    const t2 = performance.now();
    const buf = await res.arrayBuffer();
    const t3 = performance.now();
    return {{
      status: res.status, ok: res.ok,
      bytes: buf.byteLength,
      ms_stringify: Math.round(t1-t0),
      ms_fetch: Math.round(t2-t1),
      ms_arrayBuffer: Math.round(t3-t2),
      ms_total: Math.round(t3-t0),
      err: res.ok ? null : new TextDecoder().decode(buf.slice(0,300))
    }};
  }} catch (e) {{
    return {{ thrown: String(e.message || e), ms: Math.round(performance.now()-t0) }};
  }}
}})()
""", timeout=300)
print(f"wall: {time.time()-t0:.1f}s")
print(json.dumps(res, ensure_ascii=False, indent=2))
