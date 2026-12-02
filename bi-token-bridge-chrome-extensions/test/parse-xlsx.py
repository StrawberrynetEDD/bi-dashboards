"""解析匯出的 xlsx。

重點：這個 xlsx 由 Power BI 生成，格式較特殊：
  - namespace 前綴是 x:（不是預設 namespace）
  - <row> 與 <c> 都沒有 r 屬性 → 欄位位置要靠出現順序
  - 全部用 inlineStr，沒有 sharedStrings.xml
  - sheet XML 可以上百 MB → 必須串流解析
"""
import json
import sys
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
Q = f"{{{NS}}}"


def cell_value(c):
    t = c.get("t")
    if t == "inlineStr":
        is_el = c.find(f"{Q}is")
        if is_el is not None:
            return "".join(x.text or "" for x in is_el.iter(f"{Q}t"))
        return None
    v = c.find(f"{Q}v")
    return v.text if v is not None else None


def stream_rows(path, limit=None):
    """串流讀取，只 yield 需要的行數。"""
    z = zipfile.ZipFile(path)
    sheet_name = next(n for n in z.namelist() if n.startswith("xl/worksheets/sheet") and n.endswith(".xml"))

    count = 0
    with z.open(sheet_name) as fh:
        row = None
        for event, el in ET.iterparse(fh, events=("start", "end")):
            tag = el.tag
            if tag == f"{Q}row" and event == "start":
                row = []
            elif tag == f"{Q}c" and event == "end" and row is not None:
                row.append(cell_value(el))
                el.clear()
            elif tag == f"{Q}row" and event == "end" and row is not None:
                yield row
                count += 1
                el.clear()
                if limit and count >= limit:
                    return


def count_rows(path):
    z = zipfile.ZipFile(path)
    sheet_name = next(n for n in z.namelist() if n.startswith("xl/worksheets/sheet") and n.endswith(".xml"))
    n = 0
    with z.open(sheet_name) as fh:
        for event, el in ET.iterparse(fh, events=("end",)):
            if el.tag == f"{Q}row":
                n += 1
                el.clear()
    return n


def main():
    path = Path(sys.argv[1])
    limit = int(sys.argv[2]) if len(sys.argv) > 2 else 3

    print(f"檔案: {path}  ({path.stat().st_size:,} bytes)\n")

    rows = list(stream_rows(path, limit=limit))
    if not rows:
        print("沒有資料")
        return

    header = rows[0]
    print(f"欄數: {len(header)}")

    print("\n=== 標題列（全部）===")
    for i, n in enumerate(header):
        print(f"  {i:3d}  {n}")

    for idx in range(1, len(rows)):
        print(f"\n=== 第 {idx} 筆資料（前 20 欄）===")
        r = rows[idx]
        for i in range(min(20, len(header))):
            v = r[i] if i < len(r) else None
            vs = str(v)[:55] if v is not None else "(空)"
            print(f"  {str(header[i]):38.38s} = {vs}")

    print("\n=== dashboard 關鍵欄位對照 ===")
    wanted = {
        "Product ID": ["Product ID", "ProdId"],
        "Product No.": ["Product No.", "ProdNum"],
        "Product Name": ["Product Name", "ProdName"],
        "品牌/Product Name (中文)": ["產品名稱"],
        "Brand": ["Brand", "品牌"],
        "庫存": ["庫存"],
        "Cost (HKD)": ["Cost (HKD)"],
        "Category": ["Category"],
        "Product Type": ["Product Type"],
    }
    for label, cands in wanted.items():
        hit = None
        for n in header:
            if not n:
                continue
            if any(c.lower() in str(n).lower() for c in cands):
                hit = n
                break
        print(f"  {'✓' if hit else '✗'} {label:28s} -> {hit}")

    print("\n=== 計算總行數（需時，串流）===")
    total = count_rows(path)
    print(f"  總行數: {total:,}（含標題列）→ 資料 {total - 1:,} 筆")

    out = Path("test") / "export-headers.json"
    out.write_text(json.dumps(header, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\n欄名已寫入: {out}")


if __name__ == "__main__":
    main()
