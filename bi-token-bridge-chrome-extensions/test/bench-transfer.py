"""量測 19MB base64 在 SW → content script → page 的傳遞耗時。"""
import json
import sys
import time
import urllib.request

import websocket

PORT = sys.argv[1] if len(sys.argv) > 1 else "9251"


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


all_t = targets()
sw = next((t for t in all_t if t.get("type") == "service_worker" and "src/background.js" in t.get("url", "")), None)
page = next((t for t in all_t if t.get("type") == "page" and "dashboard-live" in t.get("url", "")), None)
if not sw:
    print("SW 睡著，叫醒它")
    ev(page["webSocketDebuggerUrl"], "window.PBITokenBridge && window.PBITokenBridge.getStatus()")
    time.sleep(2)
    all_t = targets()
    sw = next((t for t in all_t if t.get("type") == "service_worker" and "src/background.js" in t.get("url", "")), None)

print("=== 1. SW 內 sendResponse 傳 19MB base64 的耗時 ===")
print(ev(sw["webSocketDebuggerUrl"], """
(async () => {
  // 造假資料 19MB
  const b64 = 'A'.repeat(19 * 1024 * 1024);
  const t0 = performance.now();
  // 模擬 JSON 序列化（sendResponse 內部會做）
  const s = JSON.stringify({ ok: true, xlsxBase64: b64 });
  const t1 = performance.now();
  const parsed = JSON.parse(s);
  const t2 = performance.now();
  return {
    ms_stringify: Math.round(t1 - t0),
    ms_parse: Math.round(t2 - t1),
    size: Math.round(s.length / 1024 / 1024) + 'MB',
    sameLen: parsed.xlsxBase64.length === b64.length
  };
})()
""", timeout=120))

print("\n=== 2. 頁面內 atob + XLSX.read 14MB 的耗時 ===")
print(ev(page["webSocketDebuggerUrl"], """
(async () => {
  // 造 14MB 假 buffer → base64 → 模擬完整解析路徑
  const bytes = new Uint8Array(14 * 1024 * 1024);
  for (let i = 0; i < bytes.length; i++) bytes[i] = i % 256;
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  const b64 = btoa(binary);

  const t0 = performance.now();
  const back = atob(b64);
  const t1 = performance.now();
  const arr = new Uint8Array(back.length);
  for (let i = 0; i < back.length; i++) arr[i] = back.charCodeAt(i);
  const t2 = performance.now();
  return {
    ms_atob: Math.round(t1 - t0),
    ms_charcode: Math.round(t2 - t1),
    ms_total: Math.round(t2 - t0),
    mb: Math.round(b64.length / 1024 / 1024)
  };
})()
""", timeout=180))
