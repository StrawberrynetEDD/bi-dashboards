"""精確量測：從頁面呼叫 exportXlsx 到拿回 base64 的完整耗時分解。"""
import json
import sys
import time
import urllib.request

import websocket

PORT = sys.argv[1] if len(sys.argv) > 1 else "9251"


def targets():
    with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json", timeout=8) as r:
        return json.load(r)


def ev(ws_url, expr, timeout=400):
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


all_t = targets()
page = next((t for t in all_t if t.get("type") == "page" and "dashboard-live" in t.get("url", "")), None)
ws_p = page["webSocketDebuggerUrl"]

print("=== 完整 exportXlsx 往返計時（含訊息通道）===")
t0 = time.time()
res = ev(ws_p, """
(async () => {
  const t0 = performance.now();
  const trace = [];
  const mark = (n) => trace.push({ n, ms: Math.round(performance.now() - t0) });

  mark('start');
  const res = await window.PBITokenBridge.exportXlsx(null, {
    payloadName: 'product-list',
    host: 'https://wabi-east-asia-a-primary-redirect.analysis.windows.net'
  });
  mark('got_response');

  if (!res || !res.ok) {
    return { ok: false, error: res && (res.error || res.status), trace };
  }

  mark('before_atob');
  const bytes = Uint8Array.from(atob(res.xlsxBase64), c => c.charCodeAt(0));
  mark('after_atob');

  return {
    ok: true,
    bytes: bytes.length,
    b64len: res.xlsxBase64.length,
    trace,
    totalMs: Math.round(performance.now() - t0)
  };
})()
""", timeout=400)
print(f"wall: {time.time()-t0:.1f}s")
print(json.dumps(res, ensure_ascii=False, indent=2))
