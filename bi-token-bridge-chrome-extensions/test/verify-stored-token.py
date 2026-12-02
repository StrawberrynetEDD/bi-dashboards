"""從 leveldb log 抽出 extension 儲存的 pbiToken 記錄並解碼，確認是否真的可用。"""
import base64
import json
import re
import sys
import time
from pathlib import Path

log_path = Path(sys.argv[1])


def b64url(s):
    s = s.replace("-", "+").replace("_", "/")
    s += "=" * ((4 - len(s) % 4) % 4)
    return base64.b64decode(s)


def decode_jwt(tok):
    try:
        return json.loads(b64url(tok.split(".")[1]))
    except Exception as e:
        return {"_error": str(e)}


raw = log_path.read_bytes()
text = raw.decode("utf-8", errors="ignore")

# 找 pbiToken 記錄裡面的 token 與 info
tokens = re.findall(r"eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}", text)
print(f"找到 {len(tokens)} 個 JWT\n")

seen = set()
for i, tok in enumerate(tokens):
    if tok in seen:
        continue
    seen.add(tok)
    claims = decode_jwt(tok)
    exp = claims.get("exp")
    now = int(time.time())
    remaining = (exp - now) if isinstance(exp, int) else None

    print(f"--- JWT #{len(seen)} ---")
    print(f"  aud        : {claims.get('aud')}")
    print(f"  tid        : {claims.get('tid')}")
    print(f"  upn / user : {claims.get('upn') or claims.get('unique_name') or claims.get('preferred_username')}")
    print(f"  name       : {claims.get('name')}")
    print(f"  scp        : {claims.get('scp')}")
    print(f"  roles      : {claims.get('roles')}")
    if isinstance(exp, int):
        print(f"  exp        : {time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(exp))}")
        if remaining is not None:
            status = "已過期" if remaining <= 0 else f"仍有效，剩 {remaining//60} 分鐘"
            print(f"  status     : {status}")
    print()

# 找 info 區塊（extension 自己存的摘要）
# 注意：leveldb log 裡的大數字可能寫成 1.796120999e+12 這種科學記數法，
# 所以要一併支援，否則會抓到 "1" 這種假值。
NUM = r"([0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)"

m = re.search(r'"userPrincipalName":"([^"]+)"', text)
if m:
    print(f"extension 記錄的 userPrincipalName: {m.group(1)}")

m = re.search(r'"expiresAtMs":' + NUM, text)
if m:
    ms = int(float(m.group(1)))
    print(f"extension 記錄的 expiresAtMs      : {ms} ({time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(ms/1000))})")

m = re.search(r'"verify":\{"ok":(true|false),"status":(\d+)', text) or re.search(r'"ok":(true|false),"status":(\d+)', text)
if m:
    print(f"extension 的 API 實測結果         : ok={m.group(1)}, status={m.group(2)}")

m = re.search(r'"workspaceCount":(\d+|null)', text)
if m:
    print(f"可見 workspace 數                 : {m.group(1)}")

m = re.search(r'"capturedAt":' + NUM, text)
if m:
    ms = int(float(m.group(1)))
    print(f"擷取時間                          : {time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(ms/1000))}")

m = re.search(r'"sourceUrl":"([^"]+)"', text)
if m:
    print(f"擷取來源                          : {m.group(1)}")
