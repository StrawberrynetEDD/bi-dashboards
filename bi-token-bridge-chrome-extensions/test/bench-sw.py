"""在 extension service worker 內量測 export 各階段耗時。"""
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
sw = next((t for t in all_t if t.get("type") == "service_worker" and "src/background.js" in t.get("url", "")), None)
if not sw:
    print("service worker 睡著了，先用頁面叫醒它")
    page = next((t for t in all_t if t.get("type") == "page" and "dashboard-live" in t.get("url", "")), None)
    ev(page["webSocketDebuggerUrl"], "window.PBITokenBridge && window.PBITokenBridge.getStatus()")
    time.sleep(2)
    all_t = targets()
    sw = next((t for t in all_t if t.get("type") == "service_worker" and "src/background.js" in t.get("url", "")), None)

if not sw:
    print("✗ 叫不醒 service worker")
    sys.exit(1)

ws_sw = sw["webSocketDebuggerUrl"]
print("sw:", sw["url"])

tok = get_real_token()
payload = json.loads(Path("test/payload-productlist.json").read_text(encoding="utf-8"))
print(f"payload: {len(json.dumps(payload))} chars, token: {len(tok)} chars")

print("\n=== 在 SW 內直接 fetch 並分段計時 ===")
t0 = time.time()
res = ev(ws_sw, f"""
(async () => {{
  const t0 = performance.now();
  const body = JSON.stringify({json.dumps(payload)});
  const t1 = performance.now();
  let res, buf;
  try {{
    res = await fetch('{HOST}/export/xlsx', {{
      method: 'POST',
      headers: {{
        'Authorization': 'Bearer {json.dumps(tok)}',
        'Content-Type': 'application/json;charset=UTF-8',
        'Accept': 'application/octet-stream',
        'Origin': 'https://app.powerbi.com'
      }},
      body
    }});
  }} catch (e) {{
    return {{ thrown: String(e.message || e), ms: Math.round(performance.now()-t0) }};
  }}
  const t2 = performance.now();
  buf = await res.arrayBuffer();
  const t3 = performance.now();
  const bytes = new Uint8Array(buf);
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  return {{
    status: res.status, ok: res.ok, bytes: buf.byteLength, isZip,
    ms_stringify: Math.round(t1-t0),
    ms_fetch_headers: Math.round(t2-t1),
    ms_arrayBuffer: Math.round(t3-t2),
    ms_total: Math.round(t3-t0),
    err: res.ok ? null : new TextDecoder().decode(bytes.slice(0,250))
  }};
}})()
""", timeout=300)
print(f"wall: {time.time()-t0:.1f}s")
print(json.dumps(res, ensure_ascii=False, indent=2))

print("\n=== 量測 base64 編碼耗時 ===")
t0 = time.time()
res2 = ev(ws_sw, """
(async () => {
  const t0 = performance.now();
  // 造一個 14MB 的假 buffer 測編碼速度
  const bytes = new Uint8Array(14 * 1024 * 1024);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  const t1 = performance.now();
  const b64 = btoa(binary);
  const t2 = performance.now();
  return { ms_binaryString: Math.round(t1-t0), ms_btoa: Math.round(t2-t1),
           ms_total: Math.round(t2-t0), b64len: b64.length };
})()
""", timeout=120)
print(f"wall: {time.time()-t0:.1f}s")
print(json.dumps(res2, ensure_ascii=False, indent=2))
