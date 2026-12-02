"""端到端測試：驗證 bridge 的錯誤處理與 API 代理鏈路。"""
import json
import sys
import time
import urllib.request

import websocket

PORT = sys.argv[1] if len(sys.argv) > 1 else "9225"


def targets():
    with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json", timeout=5) as r:
        return json.load(r)


def ev(ws_url, expr, timeout=15):
    ws = websocket.create_connection(ws_url, timeout=timeout)
    try:
        ws.send(json.dumps({
            "id": 1, "method": "Runtime.evaluate",
            "params": {"expression": expr, "awaitPromise": True,
                       "returnByValue": True, "userGesture": True},
        }))
        while True:
            m = json.loads(ws.recv())
            if m.get("id") == 1:
                if "error" in m:
                    return {"CDP_ERR": m["error"]}
                r = m.get("result", {}).get("result", {})
                return r.get("value", r)
    finally:
        ws.close()


page = next((t for t in targets() if t.get("type") == "page"), None)
ws = page["webSocketDebuggerUrl"]
print("Target:", page["url"], "\n")

print("=== 1. 無 token 時 GET_TOKEN ===")
print(ev(ws, "window.PBITokenBridge.getToken().then(r=>r).catch(e=>'ERR: '+e.message)"))

print("\n=== 2. 無 token 時 apiFetch（應回 NO_TOKEN，不應拋 CORS）===")
print(ev(ws, "window.PBITokenBridge.apiFetch('/v1.0/myorg/groups').then(r=>r).catch(e=>'ERR: '+e.message)"))

print("\n=== 3. getStatus 結構 ===")
print(json.dumps(ev(ws, "window.PBITokenBridge.getStatus().then(r=>r)"), ensure_ascii=False, indent=2))

print("\n=== 4. openPowerBI（會真的開分頁）===")
print(ev(ws, "window.PBITokenBridge.openPowerBI('https://app.powerbi.com/home').then(r=>r).catch(e=>'ERR: '+e.message)"))

time.sleep(3)
print("\n=== 5. 開完之後的 targets ===")
for t in targets():
    print(" ", t.get("type"), "|", t.get("url", "")[:80])
