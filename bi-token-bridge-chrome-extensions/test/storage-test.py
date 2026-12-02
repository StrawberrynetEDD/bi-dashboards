"""在 extension 的 service worker context 裡直接測試 token 儲存與 API 代理。"""
import json
import sys
import time
import urllib.request

import websocket

PORT = sys.argv[1] if len(sys.argv) > 1 else "9225"


def targets():
    with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json", timeout=5) as r:
        return json.load(r)


def ev(ws_url, expr, timeout=25):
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


def b64(obj):
    import base64
    return base64.urlsafe_b64encode(json.dumps(obj).encode()).decode().rstrip("=")


def make_token(exp_offset=3600, aud="https://analysis.windows.net/powerbi/api"):
    now = int(time.time())
    header = b64({"alg": "RS256", "typ": "JWT"})
    payload = b64({
        "aud": aud, "tid": "15bd4ccf-7570-447b-9bb5-755c9d8a52ef",
        "upn": "test@example.com", "name": "Test User",
        "scp": "Dataset.Read.All Report.Read.All",
        "iat": now, "exp": now + exp_offset, "jti": "x" * 40,
    })
    return f"{header}.{payload}.{'s' * 342}"


all_t = targets()

# 找 extension service worker
sw = next((t for t in all_t if t.get("type") == "service_worker"
           and "src/background.js" in t.get("url", "")), None)
if not sw:
    print("找不到 extension service worker")
    for t in all_t:
        print(" ", t.get("type"), t.get("url", ""))
    sys.exit(1)

print("Service worker:", sw["url"])
ws = sw["webSocketDebuggerUrl"]

print("\n=== A. background 的 message listener 已註冊 ===")
print(ev(ws, "chrome.runtime.onMessage.hasListeners() ? 'listener-ok' : 'NO LISTENER'"))

print("\n=== B. 透過 chrome.storage 塞一個假 token，測 GET_TOKEN 路徑 ===")
fake = make_token()
res = ev(ws, f"""(async () => {{
  const t = {json.dumps(fake)};
  await chrome.storage.local.set({{ pbiToken: {{
    token: t,
    info: {{
      valid: true,
      tenantId: '15bd4ccf-7570-447b-9bb5-755c9d8a52ef',
      userPrincipalName: 'test@example.com',
      name: 'Test User',
      expiresAtMs: {int(time.time() * 1000) + 3600000},
      isPowerBiAudience: true,
    }},
    verify: null, sourceUrl: 'test', capturedAt: Date.now()
  }} }});
  const got = await chrome.storage.local.get('pbiToken');
  return {{ stored: !!got.pbiToken, len: got.pbiToken ? got.pbiToken.token.length : 0 }};
}})()""")
print(res)

print("\n=== C. 從頁面確認 GET_TOKEN 拿到剛塞的 token ===")
page = next((t for t in targets() if t.get("type") == "page"
             and "8899" in t.get("url", "")), None)
print(ev(page["webSocketDebuggerUrl"],
         "window.PBITokenBridge.getToken().then(r=>({ok:r.ok, len:r.token?r.token.length:0, user:r.info&&r.info.userPrincipalName, expired:r.expired}))"))

print("\n=== D. 用這個假 token 打真實 API（預期 401/403，證明代理真的出去了，而不是被 CORS 攔）===")
print(ev(page["webSocketDebuggerUrl"],
         "window.PBITokenBridge.apiFetch('/v1.0/myorg/groups').then(r=>({ok:r.ok,status:r.status})).catch(e=>'ERR: '+e.message)", timeout=30))

print("\n=== E. 清理 ===")
print(ev(ws, "chrome.storage.local.clear().then(()=>'cleared')"))
