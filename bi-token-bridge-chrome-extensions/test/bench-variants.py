"""在 SW 內試多種請求變體，找出 Power BI 接受的組合。"""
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
    best = None
    for tok in re.findall(r"eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}", text):
        try:
            p = tok.split(".")[1]
            p += "=" * ((4 - len(p) % 4) % 4)
            c = json.loads(base64.urlsafe_b64decode(p))
        except Exception:
            continue
        if "powerbi" in str(c.get("aud", "")) and c.get("exp", 0) > time.time():
            if not best or c.get("exp", 0) > best[1]:
                best = (tok, c.get("exp", 0))
    return best[0] if best else None


all_t = targets()
sw = next((t for t in all_t if t.get("type") == "service_worker" and "src/background.js" in t.get("url", "")), None)
if not sw:
    page = next((t for t in all_t if t.get("type") == "page" and "dashboard-live" in t.get("url", "")), None)
    ev(page["webSocketDebuggerUrl"], "window.PBITokenBridge && window.PBITokenBridge.getStatus()")
    time.sleep(2)
    all_t = targets()
    sw = next((t for t in all_t if t.get("type") == "service_worker" and "src/background.js" in t.get("url", "")), None)

ws_sw = sw["webSocketDebuggerUrl"]
tok = get_real_token()
payload = json.loads(Path("test/payload-productlist.json").read_text(encoding="utf-8"))
print(f"token exp: {time.strftime('%H:%M:%S', time.localtime(int(base64.urlsafe_b64decode(tok.split('.')[1] + '==' * 2).decode() and json.loads(base64.urlsafe_b64decode(tok.split('.')[1] + '==' * 2))['exp'])))}")

print("\n=== 先確認 token 仍然有效（打 groups API）===")
print(ev(ws_sw, f"""
(async () => {{
  try {{
    const r = await fetch('https://api.powerbi.com/v1.0/myorg/groups',
      {{ headers: {{ Authorization: 'Bearer {tok}' }} }});
    return {{ status: r.status, ok: r.ok }};
  }} catch (e) {{ return {{ thrown: String(e.message||e) }}; }}
}})()
""", timeout=30))

body_json = json.dumps(payload)

variants = {
    "1_minimal_headers": """
      headers: { 'Authorization': 'Bearer TOK', 'Content-Type': 'application/json;charset=UTF-8' }
    """,
    "2_with_accept": """
      headers: { 'Authorization': 'Bearer TOK', 'Content-Type': 'application/json;charset=UTF-8',
                 'Accept': 'application/octet-stream' }
    """,
    "3_plus_xhr_header": """
      headers: { 'Authorization': 'Bearer TOK', 'Content-Type': 'application/json;charset=UTF-8',
                 'Accept': 'application/octet-stream', 'X-PowerBI-ResourceKey': '' }
    """,
    "4_credentials_include": """
      headers: { 'Authorization': 'Bearer TOK', 'Content-Type': 'application/json;charset=UTF-8' },
      credentials: 'include'
    """,
    "5_mode_cors_no_credentials": """
      headers: { 'Authorization': 'Bearer TOK', 'Content-Type': 'application/json;charset=UTF-8' },
      mode: 'cors', credentials: 'omit'
    """,
}

for name, tmpl in variants.items():
    hdr = tmpl.replace("TOK", tok)
    print(f"\n--- {name} ---")
    r = ev(ws_sw, f"""
    (async () => {{
      const t0 = performance.now();
      try {{
        const res = await fetch('{HOST}/export/xlsx', {{
          method: 'POST',
          {hdr},
          body: {json.dumps(body_json)}
        }});
        const t1 = performance.now();
        if (!res.ok) {{
          const t = await res.text();
          return {{ status: res.status, ms: Math.round(t1-t0), err: t.slice(0,200) }};
        }}
        const buf = await res.arrayBuffer();
        return {{ status: res.status, ok: true, bytes: buf.byteLength, ms: Math.round(performance.now()-t0) }};
      }} catch (e) {{
        return {{ thrown: String(e.message||e), ms: Math.round(performance.now()-t0) }};
      }}
    }})()
    """, timeout=300)
    print(json.dumps(r, ensure_ascii=False))
    time.sleep(1)
