"""用 CDP 在測試頁的 context 評估 JS，驗證 bridge 是否可用。"""
import json
import sys
import time
import urllib.request

import websocket


def cdp_targets(port=9222):
    with urllib.request.urlopen(f"http://127.0.0.1:{port}/json", timeout=5) as r:
        return json.load(r)


def evaluate(ws_url, expression, timeout=10):
    ws = websocket.create_connection(ws_url, timeout=timeout)
    try:
        ws.send(json.dumps({
            "id": 1,
            "method": "Runtime.evaluate",
            "params": {
                "expression": expression,
                "awaitPromise": True,
                "returnByValue": True,
                "userGesture": True,
            },
        }))
        while True:
            msg = json.loads(ws.recv())
            if msg.get("id") == 1:
                if "error" in msg:
                    return {"cdpError": msg["error"]}
                return msg.get("result", {}).get("result", {})
    finally:
        ws.close()


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 9222
    targets = cdp_targets(port)

    page = next((t for t in targets if t.get("type") == "page" and "test-page" in t.get("url", "")), None)
    if not page:
        print("找不到測試頁")
        for t in targets:
            print(" -", t.get("type"), t.get("url", "")[:100])
        return 1

    print("Target:", page["url"])

    checks = {
        "bridge_present": "typeof window.PBITokenBridge",
        "bridge_version": "window.PBITokenBridge && window.PBITokenBridge.version",
        "bridge_methods": "window.PBITokenBridge ? Object.keys(window.PBITokenBridge) : []",
        "file_protocol": "location.protocol",
        "localStorage_works": (
            "(function(){try{localStorage.setItem('__t','1');"
            "var v=localStorage.getItem('__t');localStorage.removeItem('__t');"
            "return v==='1';}catch(e){return 'throw:'+e.name}})()"
        ),
        "cookie_works": (
            "(function(){try{document.cookie='__ct=1;path=/';"
            "return document.cookie.indexOf('__ct=1')>-1;}catch(e){return 'throw:'+e.name}})()"
        ),
    }

    for name, expr in checks.items():
        res = evaluate(page["webSocketDebuggerUrl"], expr)
        if "cdpError" in res:
            print(f"{name}: CDP ERROR {res['cdpError']}")
        else:
            print(f"{name}: {res.get('value')!r}")
        time.sleep(0.15)

    print("\n--- GET_STATUS via bridge ---")
    res = evaluate(
        page["webSocketDebuggerUrl"],
        "window.PBITokenBridge ? window.PBITokenBridge.getStatus().then(r=>r).catch(e=>'ERR: '+e.message) : 'no bridge'",
    )
    print(json.dumps(res.get("value"), ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
