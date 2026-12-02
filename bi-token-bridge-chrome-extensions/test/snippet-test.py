"""測試 Dashboard 端（snippet）的持久化與恢復行為。

驗證：
  1. snippet 載入後 getPbiToken() / pbiApi() / PBI_TOKEN 存在
  2. extension 有 token 時，getPbiToken() 能拿到並寫入 localStorage
  3. 重開頁面後，即使 extension 沒有回應，也能從 localStorage 恢復
"""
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


def ev(ws_url, expr, timeout=25):
    ws = websocket.create_connection(ws_url, timeout=timeout)
    try:
        ws.send(json.dumps({"id": 1, "method": "Runtime.evaluate",
                            "params": {"expression": expr, "awaitPromise": True,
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


def b64(obj):
    import base64
    return base64.urlsafe_b64encode(json.dumps(obj).encode()).decode().rstrip("=")


def make_token(jti="t", exp_offset=3600):
    now = int(time.time())
    return (f"{b64({'alg': 'RS256', 'typ': 'JWT'})}."
            f"{b64({'aud': 'https://analysis.windows.net/powerbi/api', 'tid': 'tid-1', 'upn': 'u@e.com', 'iat': now, 'exp': now + exp_offset, 'jti': jti * 40})}."
            f"{'s' * 342}")


all_t = targets()
page = next((t for t in all_t if t.get("type") == "page" and "8899" in t.get("url", "")), None)
sw = next((t for t in all_t if t.get("type") == "service_worker" and "src/background.js" in t.get("url", "")), None)
ws_page = page["webSocketDebuggerUrl"]
ws_sw = sw["webSocketDebuggerUrl"]

snippet = (ROOT / "snippet" / "pbi-bridge-snippet.js").read_text(encoding="utf-8")

print("=== 1. 先清空 storage，確認沒有 token ===")
print(ev(ws_sw, "chrome.storage.local.clear().then(()=>'cleared')"))
print("snippet 前，localStorage:", ev(ws_page, "localStorage.getItem('pbi_access_token') ? 'has' : 'none'"))

print("\n=== 2. 載入 snippet ===")
print(ev(ws_page, f"(() => {{ try {{ {snippet} ; return 'loaded'; }} catch(e) {{ return 'ERR: '+e.message; }} }})()"))

print("\n=== 3. snippet 對外 API 是否存在 ===")
print(ev(ws_page, "({ getPbiToken: typeof window.getPbiToken, pbiApi: typeof window.pbiApi, PBI_TOKEN: typeof window.PBI_TOKEN })"))

print("\n=== 4. extension 無 token 時 getPbiToken() 應回 null ===")
print(ev(ws_page, "window.getPbiToken().then(t => t === null ? 'null (正確)' : 'UNEXPECTED: '+String(t).slice(0,20))"))

print("\n=== 5. 塞一個有效 token 入 extension storage ===")
tok = make_token("a")
print(ev(ws_sw, f"""(async () => {{
  await chrome.storage.local.set({{ pbiToken: {{
    token: {json.dumps(tok)},
    info: {{ valid: true, tenantId: 'tid-1', userPrincipalName: 'u@e.com',
             expiresAtMs: {int(time.time()*1000)+3600000}, isPowerBiAudience: true }},
    verify: null, sourceUrl: 'test', capturedAt: Date.now()
  }} }});
  return 'stored';
}})()"""))

print("\n=== 6. getPbiToken() 應拿到並且寫入 localStorage ===")
print(ev(ws_page, "window.getPbiToken().then(t => ({ got: !!t, len: t?t.length:0, persisted: localStorage.getItem('pbi_access_token')===t, meta: localStorage.getItem('pbi_access_token_meta') }))"))

print("\n=== 7. 模擬「extension 消失」後，從 localStorage 恢復 ===")
print(ev(ws_page, "(async () => { const real = window.PBITokenBridge; window.PBITokenBridge = undefined; try { const t = await window.getPbiToken(); return { recovered: !!t, len: t?t.length:0 }; } finally { window.PBITokenBridge = real; } })()"))

print("\n=== 8. 過期 token 應被 getPbiToken 拒絕（除非 allowExpired）===")
exp_tok = make_token("e", exp_offset=-120)
print(ev(ws_page, f"""(async () => {{
  localStorage.setItem('pbi_access_token', {json.dumps(exp_tok)});
  localStorage.setItem('pbi_access_token_meta', JSON.stringify({{ expiresAtMs: Date.now() - 60000 }}));
  const real = window.PBITokenBridge; window.PBITokenBridge = undefined;
  try {{
    const normal = await window.getPbiToken();
    const forced = await window.getPbiToken({{ allowExpired: true }});
    return {{ normalIsNull: normal === null, forcedGotIt: !!forced }};
  }} finally {{ window.PBITokenBridge = real; }}
}})()"""))

print("\n=== 9. 清理 ===")
print(ev(ws_sw, "chrome.storage.local.clear().then(()=>'cleared')"))
print(ev(ws_page, "localStorage.clear(); window.PBI_TOKEN = undefined; 'page cleared'"))
