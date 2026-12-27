"""원본 한 행 → 정리된 거래 레코드. 원본은 그대로 두고 storage/normalized/ 에 따로 쓴다.

  python scripts/normalize_origin.py --refresh-master     표준코드 8종을 storage/metadata/master/ 에 저장 (호출 8~11회)
  python scripts/normalize_origin.py 2026-12-23 ...       그날을 정규화해 csv.gz로 저장

가공해서 만든 칸은 DERIVED에 모아 둔다. 나머지는 API 값 그대로다(이름만 짧게)."""
import collections, csv, datetime, functools, gzip, io, json, re, sys
from decimal import Decimal
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import origin_store as st
import build_catalog as bc

# 정규화 칸 : API 칸
RAW = {"date": "trd_clcln_ymd", "market": "whsl_mrkt_cd", "corp": "corp_cd", "corp_name": "corp_nm",
       "l": "gds_lclsf_cd", "m": "gds_mclsf_cd", "s": "gds_sclsf_cd", "item_name": "gds_mclsf_nm", "variety_name": "gds_sclsf_nm",
       "corp_item_code": "corp_gds_cd", "corp_item_name": "corp_gds_item_nm", "corp_variety_name": "corp_gds_vrty_nm",
       "origin": "plor_cd", "origin_name": "plor_nm", "grade": "grd_cd", "grade_name": "grd_nm", "size": "sz_cd", "size_name": "sz_nm",
       "pack": "pkg_cd", "pack_name": "pkg_nm", "unit": "unit_cd", "unit_name": "unit_nm", "unit_qty": "unit_qty",
       "qty": "qty", "price": "scsbd_prc", "amount": "totprc", "total_qty": "unit_tot_qty",
       "trade_type": "trd_se", "ship_type": "spmt_se", "doc": "spm_no", "seq": "auctn_seq", "seq2": "auctn_seq2",
       "sold_at": "scsbd_dt", "modified_at": "mdfcn_dt"}
DERIVED = ["item", "variety", "sido", "sigungu", "origin_kind", "pack_kg", "weight_kg", "flags"]
NUM = {"unit_qty", "qty", "price", "amount", "total_qty", "pack_kg", "weight_kg"}
MASTERS = ["goods", "placeOrigins", "corps", "grades", "sizes", "packagings", "units", "wholesaleMarkets"]
# 국제단위 환산만 쓴다. ml·L·"."(표시 없음)은 kg으로 바꿀 근거가 없어 비워 둔다
KG = {"g": Decimal("0.001"), "kg": Decimal(1), "ton(M/T)": Decimal(1000)}


def master_path(kind):
    return st.ROOT / "metadata" / "master" / f"{kind}.json"

def refresh_masters():
    for kind in MASTERS:
        rows = bc.fetch_codes(kind); ks = list(rows[0])
        cds = [k for k in ks if k.endswith("_cd")]; nms = [k for k in ks if k.endswith("_nm")]
        new = {"|".join(x[k].strip() for k in cds): [" ".join((x[k] or "").split()) for k in nms] for x in rows}
        old = st.read_json(master_path(kind), {})
        st.write_json(master_path(kind), {"source": "katCode/" + kind, "codes": bc.merge_master(old.get("codes", {}), new, st.now().date().isoformat())})
        print(kind, len(new))

@functools.cache
def master(kind):
    return {k: v["n"] for k, v in (st.read_json(master_path(kind)) or {"codes": {}})["codes"].items()}

@functools.cache
def aliases():
    """산지 별칭은 화면과 같은 regions.js 하나만 쓴다"""
    text = (Path(__file__).resolve().parent.parent / "regions.js").read_text(encoding="utf-8")
    block = re.search(r"aliases: \{(.*?)\n  \}", text, re.S).group(1)
    return dict(re.findall(r'^\s*([가-힣]+): "([가-힣]+)"', block, re.M))

@functools.cache
def place(code, name):
    """(시도, 시군구, 구분). 코드는 옛 우편번호라 앞자리로 추정하지 않고 표준코드 이름을 나눠 쓴다."""
    code = (code or "").strip()
    full = " ".join((name or "").split()) or " ".join(master("placeOrigins").get(code, [""]))
    if not full or full == ".":
        return "", "", "미상"
    if code.startswith("801"): return "", "", "원양"
    if code in ("800KOR", "800KR"): return "", "", "국내(지역 미상)"
    if code.startswith("800"): return full, "", "수입"
    w = full.split(); al = aliases(); sido = al.get(w[0], w[0])
    if sido not in al.values():
        return full, "", "확인 필요"
    rest = w[1:]
    if len(rest) > 1 and al.get(rest[0]) == sido: rest = rest[1:]        # "서울특별시 서울 중구", "전남광주통합특별시 광주 북구"
    gu = rest[0] if rest and re.fullmatch(r"[가-힣]+[시군구]", rest[0]) else ""
    return sido, gu, "국내"

# 품종 바로잡기. 표준 품종 코드를 틀리게 붙여 보내는 법인이 있어(설향에 장희 코드, 금실에 일반 코드) 법인이 적은 이름을 먼저 믿는다. 원본과 normalized/는 그대로 두고 읽을 때만 바꾼다.
# blank: 품종을 알려 주지 않는 코드. same: 같은 품종의 다른 표기. more: 표준코드에 없는 품종(코드는 우리가 붙인 것이라 바꾸지 않는다).
# 처음 보는 이름은 사람 이름일 수도 있어 저절로 공개하지 않고 '품종 미구분'에 둔다. 확인한 뒤 more에 더한다. 거래가 적다고 다른 품종에 합치지 않는다
UNSORTED = ("00", "품종 미구분")
SORT = {"08-04": {"blank": ["00", "99"], "same": {"산타": "싼타"}, "more": {"x1": "골드베리", "x2": "신데렐라", "x3": "백리향", "x4": "핑크캔디", "x5": "설희", "x6": "백설", "x7": "설화향"}}}
SORT_KEY = json.dumps([1, UNSORTED, SORT], ensure_ascii=False)      # 규칙이 바뀌면 공개 자료를 모두 다시 만든다. 아래 함수의 방식을 바꾸면 앞의 수를 올린다

def sort_variety(item, code, name, text, names):
    """(품종 코드, 이름). text=법인이 적은 품종 이름, names={표준 코드: 이름}. 이름이 하나로 정해질 때만 바꾸고, 애매하면 코드를 믿는다"""
    rule = SORT.get(item)
    if not rule: return code, name
    known = {n: c for c, n in {**names, **rule["more"]}.items() if c not in rule["blank"]}; hit = set()
    for w in re.split(r"[()\[\]\s]+", text or ""):
        hit |= {n for x in (w, w.removeprefix("딸기"), w.removesuffix("딸기")) if (n := rule["same"].get(x, x)) in known}
    if len(hit) == 1: n = hit.pop(); return (code, name) if known[n] == code else (known[n], n)
    return UNSORTED if code in rule["blank"] else (code, name)

def sort_rows(rows):
    """moved: 법인이 적은 이름을 따라 다른 품종으로 옮긴 줄"""
    names = collections.defaultdict(dict)
    for k, n in master("goods").items(): l, m, s = k.split("|"); names[f"{l}-{m}"][s] = n[-1]
    for x in rows:
        if x["item"] not in SORT: continue
        s, x["variety_name"] = sort_variety(x["item"], x["s"], x["variety_name"], x["corp_variety_name"], names[x["item"]])
        x["moved"] = s != x["s"] and s != UNSORTED[0]; x["s"] = s; x["variety"] = f'{x["l"]}|{x["m"]}|{s}'

def normalize(r):
    x = {k: r.get(v) for k, v in RAW.items()}
    for k in ("unit_qty", "qty", "price", "amount", "total_qty"):
        x[k] = None if x[k] in (None, "") else Decimal(str(x[k]))
    x["item"] = f'{x["l"]}-{x["m"]}'; x["variety"] = f'{x["l"]}|{x["m"]}|{x["s"]}'
    x["sido"], x["sigungu"], x["origin_kind"] = place(x["origin"], x["origin_name"])
    f = KG.get(x["unit_name"]); flags = []
    x["pack_kg"] = x["unit_qty"] * f if f and x["unit_qty"] else None
    x["weight_kg"] = x["pack_kg"] * x["qty"] if x["pack_kg"] is not None and x["qty"] is not None else None
    if x["weight_kg"] is None: flags.append("kg환산불가")
    elif x["total_qty"] is not None and abs(x["weight_kg"] - x["total_qty"]) > Decimal("0.01"): flags.append("총물량불일치")
    if None not in (x["qty"], x["price"], x["amount"]) and abs(x["qty"] * x["price"] - x["amount"]) > 1: flags.append("금액불일치")
    if (x["qty"] or 0) < 0: flags.append("음수")
    if not x["qty"]: flags.append("수량0")
    if not x["price"]: flags.append("0원")
    x["flags"] = flags
    return x

COLS = list(RAW) + DERIVED
def norm_path(day): return st.ROOT / "normalized" / "origin" / day[:4] / day[5:7] / f"{day}.csv.gz"

def build(day):
    rows = [normalize(r) for m in st.MARKETS for r in st.read_raw("origin", day, m)]
    if not rows: return 0
    out = io.StringIO(newline=""); w = csv.writer(out, lineterminator="\n"); w.writerow(COLS)
    for x in rows:
        w.writerow(["|".join(x[c]) if c == "flags" else "" if x[c] is None else x[c] for c in COLS])
    data = gzip.compress(out.getvalue().encode("utf-8"), 9, mtime=0)
    p = norm_path(day)
    st.write_bytes(p, data)
    return len(rows)

def load(day, item=None, links=True):
    """정규화된 하루. 없거나 원본보다 오래됐거나 칸이 달라졌으면 먼저 만든다. links=False면 원본 그대로: 취소 추정(cancel·presumed)을 붙이지 않고 품종도 바로잡지 않는다."""
    p, mp = norm_path(day), st.manifest_path("origin", day)
    def fresh():
        if not p.exists() or (mp.exists() and mp.stat().st_mtime > p.stat().st_mtime): return False
        with gzip.open(p, "rt", encoding="utf-8", newline="") as f: return next(csv.reader(f)) == COLS
    if not fresh(): build(day)
    if not p.exists(): return []
    with gzip.open(p, "rt", encoding="utf-8", newline="") as f:
        out = list(csv.DictReader(f))
    for x in out:
        for k in NUM: x[k] = Decimal(x[k]) if x[k] else None
        x["flags"] = x["flags"].split("|") if x["flags"] else []
    if links:
        import cancel_links                        # 서로 불러 쓰므로 여기서 부른다
        cancel_links.apply(day, out); sort_rows(out)      # 취소 짝은 보낸 코드 그대로 찾고 나서 품종을 바로잡는다
    return [x for x in out if x["item"] == item] if item else out

if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    if "--refresh-master" in sys.argv: refresh_masters()
    for d in (a for a in sys.argv[1:] if a[0] != "-"): print(d, f"{build(d):,}행")
