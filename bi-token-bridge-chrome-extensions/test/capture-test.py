"""測試 inject-main.js 的 fetch/XHR 攔截與 storage 掃描邏輯。

做法：把 inject-main.js 的原始碼注入測試頁（用 CDP addScriptToEvaluateOnNewDocument
模擬 content script 的 document_start 時機），然後：
  1. 發一個帶 Authorization 的 fetch
  2. 發一個帶 Authorization 的 XHR
  3. 在 localStorage 放一個 Power BI JWT，觸發 harvest
再看 window.message 上是否有 PBI_TOKEN 事件。
"""
import json
import sys
import time
import urllib.request
from pathlib import Path

import websocket

PORT = sys.argv[1] if len(sys.argv) > 1 else "9225"
ROOT = Path(__file__).resolve().parent.parent


def targets():
    with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json", timeout=5) as r:
        return json.load(r)


def b64(obj):
    import base64
    return base64.urlsafe_b64encode(json.dumps(obj).encode()).decode().rstrip("=")


def make_token(exp_offset=3600, aud="https://analysis.windows.net/powerbi/api", jti="a"):
    now = int(time.time())
    return (f"{b64({'alg': 'RS256', 'typ': 'JWT'})}."
            f"{b64({'aud': aud, 'tid': 'tid-1', 'upn': 'u@e.com', 'iat': now, 'exp': now + exp_offset, 'jti': jti * 40})}."
            f"{'s' * 342}")


def ev(ws_url, expr, timeout=20):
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


page = next((t for t in targets() if t.get("type") == "page" and "8899" in t.get("url", "")), None)
ws = page["webSocketDebuggerUrl"]
print("Target:", page["url"])

source = (ROOT / "src" / "inject-main.js").read_text(encoding="utf-8")

# 1) 安裝 message 收集器，再把 inject-main.js 的 IIFE 直接執行
setup = """
window.__captured = [];
window.addEventListener('message', (ev) => {
  if (ev.source !== window) return;
  const d = ev.data;
  if (d && d.source === 'pbi-token-bridge' && d.type === 'PBI_TOKEN') {
    window.__captured.push({ url: d.sourceUrl, len: d.token.length, at: d.capturedAt });
  }
});
'collector-installed';
"""
print("\n=== 安裝收集器 ===")
print(ev(ws, setup))

print("\n=== 執行 inject-main.js ===")
# 用 Function 包起來避免與頁面既有變數衝突
wrapped = "(() => { try { " + source + " ; return 'installed'; } catch (e) { return 'ERR: ' + e.message; } })()"
print(ev(ws, wrapped))

print("\n=== 1. fetch 帶 Authorization ===")
tok1 = make_token(jti="f")
print(ev(ws, f"""
(async () => {{
  try {{
    await fetch('https://api.powerbi.com/v1.0/myorg/groups', {{
      headers: {{ Authorization: 'Bearer {tok1}' }}
    }});
  }} catch (e) {{ /* 網絡/CORS 失敗不緊要，我們只測攔截 */ }}
  await new Promise(r => setTimeout(r, 300));
  return window.__captured.length;
}})()
"""))

print("\n=== 2. XHR 帶 Authorization ===")
tok2 = make_token(jti="x")
print(ev(ws, f"""
(() => {{
  try {{
    const x = new XMLHttpRequest();
    x.open('GET', 'https://api.powerbi.com/v1.0/myorg/datasets');
    x.setRequestHeader('Authorization', 'Bearer {tok2}');
    x.send();
  }} catch (e) {{ /* ignore */ }}
  return 'xhr-sent';
}})()
"""))
time.sleep(0.5)

print("\n=== 3. localStorage 掃描（放一個 Power BI JWT）===")
tok3 = make_token(jti="s")
print(ev(ws, f"""
(() => {{
  localStorage.setItem('msal.token.keys', JSON.stringify({{ accessToken: '{tok3}' }}));
  window.postMessage({{ source: 'pbi-token-bridge', type: 'PBI_HARVEST_REQUEST' }}, '*');
  return 'harvest-requested';
}})()
"""))
time.sleep(1.2)

print("\n=== 4. 放一個非 Power BI 的 JWT，應被忽略 ===")
graph = make_token(aud="https://graph.microsoft.com", jti="g")
print(ev(ws, f"""
(() => {{
  const before = window.__captured.length;
  localStorage.setItem('graph.token', '{graph}');
  window.postMessage({{ source: 'pbi-token-bridge', type: 'PBI_HARVEST_REQUEST' }}, '*');
  return {{ before }};
}})()
"""))
time.sleep(1.2)

print("\n=== 最終擷取結果 ===")
result = ev(ws, "({ count: window.__captured.length, items: window.__captured })")
print(json.dumps(result, ensure_ascii=False, indent=2))

n = result.get("count", 0) if isinstance(result, dict) else 0
print(f"\n{'✓ PASS' if n >= 3 else '✗ FAIL'} — 捕捉到 {n} 個 token（預期 3：fetch / xhr / storage）")
