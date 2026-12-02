"""在真實 file:// 頁面執行 CORS 可行性測試。"""
import json
import sys
import urllib.request

import websocket

PORT = sys.argv[1] if len(sys.argv) > 1 else "9280"


def targets():
    with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json", timeout=8) as r:
        return json.load(r)


def ev(ws_url, expr, timeout=120):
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


page = next((t for t in targets() if t.get("type") == "page" and "cors-feasibility" in t.get("url", "")), None)
ws = page["webSocketDebuggerUrl"]
print("page:", page["url"], "\n")

print("=== 環境 ===")
print(ev(ws, "document.getElementById('env').textContent"))

print("\n=== 測試 1: api.powerbi.com ===")
ev(ws, "testApi()")
print(ev(ws, "document.getElementById('r1').textContent"))

print("\n=== 測試 2: export/xlsx ===")
ev(ws, "testExport()")
print(ev(ws, "document.getElementById('r2').textContent"))

print("\n=== 測試 3: AAD token 端點 ===")
ev(ws, "testAad()")
print(ev(ws, "document.getElementById('r3').textContent"))
