"""用真實 dashboard 跑完整流程：注入 token → 按自動載入按鈕 → 驗證 dashboard 收到資料。"""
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

PORT = sys.argv[1] if len(sys.argv) > 1 else "9250"


def targets():
    with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json", timeout=8) as r:
        return json.load(r)


def ev(ws_url, expr, timeout=240):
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
                if "value" in r:
                    return r["value"]
                return {k: v for k, v in r.items() if k in ("type", "subtype", "description", "className")} or r
    finally:
        ws.close()


def get_real_token():
    src = Path.home() / ("AppData/Local/Google/Chrome/User Data/Default/Local Extension Settings/"
                         "bgoedaonniojkidpelkkciokpmggfnaf/000003.log")
    if not src.exists():
        return None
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
page = next((t for t in all_t if t.get("type") == "page" and "dashboard-live" in t.get("url", "")), None)
sw = next((t for t in all_t if t.get("type") == "service_worker" and "src/background.js" in t.get("url", "")), None)
ws_p, ws_sw = page["webSocketDebuggerUrl"], sw["webSocketDebuggerUrl"]
print("page:", page["url"], "\n")

print("=== 1. 環境檢查 ===")
print(json.dumps(ev(ws_p, """({
  bridge: typeof window.PBITokenBridge,
  autoLoad: typeof window.autoLoadProductList,
  getPbiToken: typeof window.getPbiToken,
  sheetjs: typeof XLSX,
  autoBtn: !!document.getElementById('pbi-auto-btn'),
  fileInputs: document.querySelectorAll('input[type=file]').length,
  dropZones: document.querySelectorAll('.drop-zone').length
})"""), ensure_ascii=False, indent=2))

tok = get_real_token()
if not tok:
    print("\n✗ 找不到真實 token")
    sys.exit(1)

print(f"\n=== 2. 注入真實 token（{len(tok)} 字元）===")
print(ev(ws_sw, f"""(async () => {{
  await chrome.storage.local.set({{ pbiToken: {{
    token: {json.dumps(tok)},
    info: {{ valid: true, expiresAtMs: {int(time.time()*1000)+3600000},
             userPrincipalName: 'nouris@strawberrynet.com',
             tenantId: '15bd4ccf-7570-447b-9bb5-755c9d8a52ef',
             isPowerBiAudience: true }},
    verify: {{ok:true,status:200}}, sourceUrl: 'test', capturedAt: Date.now()
  }} }});
  return 'stored';
}})()"""))

print("\n=== 3. 按「自動從 Power BI 載入產品庫存」===")
t0 = time.time()
res = ev(ws_p, """
(async () => {
  const log = [];
  const btn = document.getElementById('pbi-auto-btn');
  try {
    const r = await window.autoLoadProductList({
      onProgress: s => log.push(s.stage + (s.rows ? ':' + s.rows : ''))
    });
    return { ok: true, result: r, stages: log };
  } catch (e) {
    return { ok: false, error: String(e.message || e), stages: log };
  }
})()
""")
print(f"耗時 {time.time()-t0:.1f}s")
print(json.dumps(res, ensure_ascii=False, indent=2))

print("\n=== 4. dashboard 是否真的收到資料 ===")
time.sleep(3)
state = ev(ws_p, """(() => {
  const inp = document.querySelectorAll('input[type=file]');
  return {
    invFileHasName: inp[1] ? (inp[1].files[0] ? inp[1].files[0].name : null) : 'no-input',
    invFileSize: inp[1] && inp[1].files[0] ? inp[1].files[0].size : 0,
    fileLabel: [...document.querySelectorAll('div')].map(d => d.textContent.trim())
                 .filter(t => /Product List\\.xlsx/.test(t)).slice(0,2),
    bodyHasLoaded: document.body.innerText.includes('Product List.xlsx')
  };
})()""")
print(json.dumps(state, ensure_ascii=False, indent=2))

print("\n=== 5. 清理 ===")
print(ev(ws_sw, "chrome.storage.local.clear().then(()=>'cleared')"))
