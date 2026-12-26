"""이 컴퓨터에 받아 둔 경매 원천에서 하루·한 법인·한 품목의 거래를 출하일지 대조용으로 꺼낸다. 127.0.0.1에서만 쓴다.
원표번호와 경매순번은 돌려주지 않고 이 컴퓨터에서만 뜻이 있는 임의 번호로 바꾼다. 공개 사이트에는 이 주소도 자료도 없다."""
import collections, functools, hashlib, os, re, secrets, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import origin_store as st, collect_realtime as rt

PAT = {"day": r"\d{4}-\d\d-\d\d", "market": r"\d{6}", "corp": r"\d{8}", "item": r"\d\d-\d\d"}
SHEET_OK = {"11000102"}                               # 원표 한 장이 출하자 한 묶음임을 실제 거래로 확인한 법인. 나머지는 확인 전이라고 알린다
clean = lambda v: "" if clean0(v) in ("", ".", "-") else clean0(v)
clean0 = lambda v: str(v or "").strip()
num = lambda v: (lambda x: int(x) if x == int(x) else x)(round(float(v or 0), 6))

def salt():
    p = st.ROOT / "metadata" / "match_salt.txt"
    if not p.exists(): st.write_bytes(p, secrets.token_hex(16).encode())
    return p.read_text("ascii")

def trades(day, market, corp, item):
    p = st.raw_path("origin", day, market)
    if not p.exists(): return {"state": "none", "trades": []}
    info = st.manifest("origin", day)["markets"].get(market, {}); f = rt.folder(day, market, corp, item)
    snaps = tuple(sorted(x.name for x in f.glob("*.jsonl.gz"))) if f.exists() else ()
    T = _load(day, market, corp, item, p.stat().st_mtime_ns, snaps)
    # 그날 시장 자료가 덜 들어왔으면 '맞는 거래 없음'이 아니라 '자료 대기'다
    state = "ok" if T and info.get("state", "ok") == "ok" else "partial" if not T else "check"
    return {"state": state, "first": bool(snaps), "sheet_ok": corp in SHEET_OK, "at": info.get("checked_at", ""), "trades": T}

@functools.lru_cache(maxsize=16)
def _load(day, market, corp, item, mtime, snaps):
    k = salt(); h = lambda *a: hashlib.sha256("|".join((k, day, market, corp) + a).encode()).hexdigest()[:16]; a, b = item.split("-")
    rows = [r for r in st.read_raw("origin", day, market) if clean0(r.get("corp_cd")) == corp and clean0(r.get("gds_lclsf_cd")) == a and clean0(r.get("gds_mclsf_cd")) == b]
    first = rt.first_prices(day, market, corp, item) if snaps else {}; n = collections.Counter(map(rt.rkey, rows)); seen = collections.Counter(); out = []
    for r in sorted(rows, key=lambda r: st.trade_key(r) + (str(r.get("scsbd_prc")), str(r.get("qty")))):
        q, p = num(r.get("qty")), num(r.get("scsbd_prc")); key = st.trade_key(r); seen[key] += 1
        if q <= 0 or p <= 0: continue
        wt = num(r.get("unit_qty")); unit = clean(r.get("unit_nm")).lower(); wt = wt if unit == "kg" else round(wt / 1000, 6) if unit == "g" else None
        out.append({"id": h("t", *key[3:], str(seen[key])), "sheet": h("s", key[3]), "variety": clean(r.get("gds_sclsf_nm")), "grade": clean(r.get("grd_nm")), "gradeCode": clean0(r.get("grd_cd")), "size": clean(r.get("sz_nm")), "sizeCode": clean0(r.get("sz_cd")), "pack": clean(r.get("pkg_nm")),
                    "wt": wt, "qty": q, "price": p, "first": num(first[rt.rkey(r)]) if n[rt.rkey(r)] == 1 and rt.rkey(r) in first else None, "trade": clean(r.get("trd_se")), "area": clean(r.get("plor_nm")), "ship": clean(r.get("spmt_se"))})
    return out

def answer(q):
    """주소의 값 {이름: [값]}. 모양이 다르면 None"""
    v = {k: (q.get(k) or [""])[0] for k in PAT}
    return trades(**v) if all(re.fullmatch(p, v[k]) for k, p in PAT.items()) else None
