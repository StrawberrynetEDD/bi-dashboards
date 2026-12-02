"""直接測試 /export/xlsx：餵入 payload 檔，看能否拿到真 xlsx。

用法：
  python test/export-probe.py <payload.json> [host] [token]

token 省略時會自動從 Chrome 的 extension storage 抽最新一個。
"""
import base64
import json
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

DEFAULT_HOST = "https://wabi-east-asia-a-primary-redirect.analysis.windows.net"
CHROME_LOG = Path.home() / (
    "AppData/Local/Google/Chrome/User Data/Default/Local Extension Settings/"
    "bgoedaonniojkidpelkkciokpmggfnaf/000003.log"
)


def extract_token():
    """從 Chrome extension storage 抽最新的 Power BI token。"""
    import shutil
    import tempfile

    if not CHROME_LOG.exists():
        return None
    tmp = Path(tempfile.mkdtemp()) / "snapshot.log"
    try:
        shutil.copy2(CHROME_LOG, tmp)
    except Exception:
        return None

    text = tmp.read_bytes().decode("utf-8", errors="ignore")
    jwts = re.findall(r"eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}", text)
    for tok in jwts:
        try:
            part = tok.split(".")[1]
            part += "=" * ((4 - len(part) % 4) % 4)
            claims = json.loads(base64.urlsafe_b64decode(part))
        except Exception:
            continue
        if "powerbi" in str(claims.get("aud", "")):
            if claims.get("exp", 0) > time.time():
                return tok
    return jwts[0] if jwts else None


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        print("缺少 payload 檔路徑")
        return 1

    payload_path = Path(sys.argv[1])
    host = sys.argv[2] if len(sys.argv) > 2 else DEFAULT_HOST
    token = sys.argv[3] if len(sys.argv) > 3 else extract_token()

    if not token:
        print("找不到 token，請先登入 Power BI 讓 extension 抓一次")
        return 1

    if not payload_path.exists():
        print(f"payload 檔不存在：{payload_path}")
        return 1

    raw = payload_path.read_text(encoding="utf-8").strip()
    try:
        body = json.dumps(json.loads(raw), separators=(",", ":")).encode()
        print(f"payload: {len(body)} bytes（已壓縮）")
    except json.JSONDecodeError as e:
        print(f"payload 不是合法 JSON：{e}")
        return 1

    url = f"{host.rstrip('/')}/export/xlsx"
    print(f"POST {url}")
    print(f"token: {token[:20]}…（{len(token)} 字元）\n")

    req = urllib.request.Request(
        url,
        data=body,
        method="POST",
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json;charset=UTF-8",
            "Accept": "application/octet-stream",
            "Origin": "https://app.powerbi.com",
            "Referer": "https://app.powerbi.com/",
        },
    )

    try:
        with urllib.request.urlopen(req, timeout=120) as res:
            data = res.read()
            status = res.status
            ctype = res.headers.get("content-type", "")
    except urllib.error.HTTPError as e:
        print(f"HTTP {e.code} {e.reason}")
        body_txt = e.read().decode("utf-8", errors="replace")
        print("\n--- 錯誤內容 ---")
        print(body_txt[:3000])
        return 1
    except Exception as e:
        print(f"請求失敗：{type(e).__name__}: {e}")
        return 1

    print(f"HTTP {status}  content-type: {ctype}")
    print(f"回應大小: {len(data)} bytes")

    head = data[:4]
    if head == b"PK\x03\x04":
        out = Path("test") / "export-result.xlsx"
        out.write_bytes(data)
        print(f"\n✓ 拿到真正的 xlsx：{out}  ({len(data)} bytes)")
        return 0

    print(f"\n✗ 不是 xlsx（前 4 bytes: {head.hex(' ')}）")
    print("\n--- 內容前 3000 字 ---")
    print(data.decode("utf-8", errors="replace")[:3000])
    return 1


if __name__ == "__main__":
    sys.exit(main())
