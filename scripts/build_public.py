"""정밀 조회 화면(precise/)이 읽는 공개 자료를 만든다. API를 부르지 않는다.

  python scripts/build_public.py            바뀐 날만 다시 만든다
  python scripts/build_public.py --all      전부 다시 만든다

- precise/data/d/<품목코드>/<날짜>.json  조건(시장·법인·품종·등급·크기·포장·단위·산지·거래방식)과 단가가 모두 같은 거래를 한 줄로 합친 것.
  단가를 묶음의 조건에 넣었기 때문에 평균·중앙·백분위·분포를 원본과 똑같이 다시 계산할 수 있다. 원본 행으로 되돌릴 수는 없다.
- precise/data/home.json                  첫 화면용 순위·시장별 요약 (build_home.py)
- precise/data/index.json                 날짜별 상태, 품목·품종 이름, 품목별 거래일
- 원표번호·경매순번·낙찰시각·법인 자체 품목명·읍면동 단위 산지코드는 넣지 않는다 (FORBIDDEN을 시험이 확인)."""
import os, collections, datetime, json, shutil, sys
from decimal import Decimal
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import origin_store as st, normalize_origin as no, aggregate_origin as ag, cancel_links as cl, quality as ql

OUT = Path(os.environ.get("NONGSAN_PUBLIC") or Path(__file__).resolve().parent.parent / "precise" / "data")      # 시험 실행은 임시 폴더로 바꾼다
FORMAT = 1
# 공개할 날. 저장소에는 과거 1년치 원천도 함께 쌓이므로 정해 둔 날만 내보낸다. 넓히면 공개 용량이 하루 약 1MB씩 늘고 index.json도 커진다
SINCE, ALSO = "2026-12-08", ("2025-12-23", "2026-07-15", "2026-10-27")
KEEP_DAYS = 100      # 가장 새 날부터 이만큼만 공개한다. 손보지 않고 몇 달을 돌려도 index.json이 끝없이 커지지 않게 한다. 원천은 지우지 않는다
# 화면 조건 : (코드 칸, 이름 칸)
COLS = {"market": ("market", None), "corp": ("corp", "corp_name"), "variety": ("s", "variety_name"), "grade": ("grade", "grade_name"), "size": ("size", "size_name"), "pack": ("pack", "pack_name"),
        "unit": ("unit", "unit_name"), "uq": ("unit_qty", None), "sido": ("sido", None), "gu": ("sigungu", None), "kind": ("origin_kind", None), "trade": ("trade_type", None), "ship": ("ship_type", None)}
FORBIDDEN = ("spm_no", "doc", "auctn_seq", "seq", "seq2", "sold_at", "scsbd_dt", "corp_item_name", "corp_variety_name", "corp_gds", "modified_at")
VALID, PRESUMED, NEGATIVE, UNRESOLVED, ZERO = range(5)      # 유효 / 취소로 추정해 뺀 원거래 / 짝을 찾은 음수 / 짝을 못 찾은 음수 / 수량·단가 0

def kind(x):
    if (x["qty"] or 0) < 0: return UNRESOLVED if x["cancel"] in cl.UNRESOLVED else NEGATIVE
    if not x["qty"] or not x["price"]: return ZERO
    return PRESUMED if x["presumed"] else VALID

def num(v):
    if v is None: return None
    f = float(v); return int(f) if f == int(f) else f

def pack(rows):
    """한 품목 하루의 행 → 칸별로 {값 목록 + 번호}"""
    g = collections.defaultdict(lambda: [0, Decimal(0), Decimal(0), 0])
    for x in rows:
        k = tuple(x[c] if x[c] is not None else "" for c, _ in COLS.values()) + (x["price"], kind(x))
        t = g[k]; t[0] += 1; t[1] += x["qty"] or 0; t[2] += x["amount"] or 0; t[3] += any(f in x["flags"] for f in ("금액불일치", "총물량불일치"))
    keys = sorted(g, key=lambda k: tuple(map(str, k[:13])) + (k[14], k[13] or 0)); names = {c: {} for c in COLS}
    for x in rows:
        for c, (code, name) in COLS.items(): names[c]["" if x[code] is None else x[code]] = (x[name] or "").strip() if name else None
    out = {"v": FORMAT, "rows": len(rows), "c": {}}
    for i, c in enumerate(COLS):
        vals = sorted({k[i] for k in keys}, key=str); at = {v: j for j, v in enumerate(vals)}
        out["c"][c] = [[num(v) if c == "uq" and v != "" else v for v in vals], [names[c][v] for v in vals] if COLS[c][1] else 0, [at[k[i]] for k in keys] if len(vals) > 1 else 0]
    out["p"] = [num(k[13]) for k in keys]; out["k"] = [k[14] for k in keys]; out["n"] = [g[k][0] for k in keys]; out["q"] = [num(g[k][1]) for k in keys]
    # 금액이 단가×수량과 다른 줄만 따로 적는다. 나머지는 화면이 곱해서 쓴다
    out["a"] = {str(i): num(g[k][2]) for i, k in enumerate(keys) if abs(g[k][2] - (k[13] or 0) * g[k][1]) > Decimal("0.001")}
    out["bad"] = {str(i): g[k][3] for i, k in enumerate(keys) if g[k][3]}
    return out

def dump(o): return json.dumps(o, ensure_ascii=False, separators=(",", ":")).encode("utf-8")

def day_files(day):
    by = collections.defaultdict(list)
    for x in no.load(day): by[x["item"]].append(x)
    return {i: pack(r) for i, r in by.items()}, by

def summary(rows):
    """검색 목록·인기 품목에 쓰는 하루 요약: 유효 거래의 금액, kg, kg당 평균"""
    v = ql.valid(rows); w = [x for x in v if x["weight_kg"]]; a = sum((x["amount"] for x in v), Decimal(0)); kg = sum((x["weight_kg"] for x in w), Decimal(0))
    return [round(float(a)), len(v), round(float(kg), 1), round(float(sum((x["amount"] for x in w), Decimal(0)) / kg), 2) if kg else None]

def day_meta(d, m):
    """그날 자료의 상태"""
    sig = st.sha((cl.signature(d) + no.SORT_KEY).encode())[:16]; t = ag.trust(d)
    return {"sig": sig, "state": st.day_state(st.manifest("origin", d)), "trust": t["national"], "trust_text": t["text"], "baseline": t["baseline"], "baseline_days": t["baseline_days"], "absent": t["absent"],
            "markets": {c: v for c, v in t["markets"].items() if v["state"] not in ("OK", "PENDING")}, "closed": [c for c in st.MARKETS if m[c].get("state") in ("empty", "closed")],
            "missing": [c for c in st.MARKETS if m[c].get("state") not in ("ok", "empty", "closed")], "collected": max(v["checked_at"] for v in m.values())[:16], "changed": max((v.get("changed_at") or v.get("last_at") or v["checked_at"]) for v in m.values())[:16],
            "settled": all(st.settled(d, v["checked_at"]) for v in m.values())}

def main(argv=None):
    argv = sys.argv[1:] if argv is None else argv
    days = [p.stem for p in sorted((st.ROOT / "metadata" / "origin").glob("*.json"))]; since = max(SINCE, cl.back(days[-1], KEEP_DAYS)) if days else SINCE; days = [d for d in days if d >= since or d in ALSO]
    old = {} if "--all" in argv else (st.read_json(OUT / "index.json") or {})
    old = old if old.get("format") == FORMAT else {}
    prev, items, meta, built, waiting = old.get("days", {}), {}, {}, [], []
    catalog = {"-".join(k.split("|")[:2]): n for k, n in no.master("goods").items()}
    for d in days:
        m = st.manifest("origin", d)["markets"]
        if len(m) < len(st.MARKETS): print(d, "아직 다 받지 않은 날이라 내보내지 않음"); waiting.append(d); continue
        meta[d] = day_meta(d, m); sig = meta[d]["sig"]
        same = prev.get(d, {}).get("sig") == sig
        if same: found = {i: v for i, v in ((i, old["items"][i]) for i in old["items"]) if d in v["days"]}
        if same and prev[d].get("moved"): meta[d]["moved"] = prev[d]["moved"]
        if same and all((OUT / "d" / i / f"{d}.json").exists() for i in found):
            for i, v in found.items():
                t = items.setdefault(i, {"days": {}, "vars": {}}); t["days"][d] = v["days"][d]
                if v.get("auc"): t["auc"] = 1
                for c, n in v["vars"].items(): t["vars"].setdefault(c, n)
            continue
        packed, rows = day_files(d); built.append(d); files = {f"d/{i}/{d}.json": dump(p) for i, p in packed.items()}
        files.update({p.relative_to(OUT).as_posix(): None for p in (OUT / "d").glob(f"*/{d}.json") if p.parent.name not in packed}); st.commit_files(OUT, files)
        if moved := {i: n for i, r in rows.items() if (n := sum(1 for x in ql.valid(r) if x.get("moved")))}: meta[d]["moved"] = moved      # 품종을 바로잡은 유효 거래 수
        for i, r in rows.items():
            t = items.setdefault(i, {"days": {}, "vars": {}}); t["days"][d] = summary(r); t["raw"] = next((x["item_name"].strip() for x in r if (x.get("item_name") or "").strip()), t.get("raw", ""))
            for x in r: t["vars"][x["s"]] = x["variety_name"]
            if any(x["trade_type"] == "경매" for x in ql.valid(r)): t["auc"] = 1       # 화면의 기본 거래 방식을 정할 때 쓴다
    import build_history as bh          # 1년 넘는 흐름: 새로 만든 날만 더한다
    if built: bh.merge(OUT, {d: {i: bh.cells(OUT / "d" / i / f"{d}.json") for i, v in items.items() if d in v["days"]} for d in built})
    for i, v in list(items.items()):                # 이름을 코드표에서도 원자료에서도 찾지 못한 품목은 무엇인지 알 수 없어 내보내지 않는다
        n, raw = catalog.get(i), v.pop("raw", "") or old.get("items", {}).get(i, {}).get("name", ""); v["name"], v["cat"] = (n[1], n[0]) if n and n[1] else (raw if raw != i else "", "")
        if not v["name"]: print("이름 없는 품목이라 내보내지 않음", i, sorted(v["days"])); del items[i]
    for p in (OUT / "d").glob("*/*.json"):
        if p.stem not in meta or p.parent.name not in items or p.stem not in items[p.parent.name]["days"]: p.unlink()      # 다시 만들 수 있는 파생 자료만 지운다
    at = st.now().isoformat(timespec="minutes")[:16] if built or not old else old["built"]
    st.write_bytes(OUT / "index.json", dump(bh.stamp(OUT, {"format": FORMAT, "built": at, "source": "한국농수산식품유통공사 전국 공영도매시장 경매원천정보(katOrigin)", "settle_days": st.SETTLE_DAYS, "market_names": st.MARKETS, "waiting": waiting, "days": meta, "items": items})))
    if len(meta): import build_home; build_home.build(OUT)            # 첫 화면 순위와 검색용 법인 목록
    size = sum(p.stat().st_size for p in OUT.rglob("*.json"))
    print(f"화면 자료: {len(meta)}일, {len(items)}품목, 새로 만든 날 {built}, {size / 1e6:.1f}MB"); return 0

if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8"); sys.exit(main())
