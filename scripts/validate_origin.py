"""원천 자료 검증: 무결성, 후보 고유키 충돌, 음수·0원, 값 관계, 날짜를 넘는 취소 짝. 호출 없음.
사용: python scripts/validate_origin.py [날짜 ...]   (생략하면 저장된 모든 날)
충돌한 행은 지우지 않고 storage/validation/key_conflicts/ 에 따로 모은다. 요약은 storage/validation/origin/<날짜>.json"""
import collections, sys
from decimal import Decimal
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import origin_store as st
import normalize_origin as no
import cancel_links as cl

def check_day(day):
    m = st.manifest("origin", day); raw = [r for c in st.MARKETS for r in st.read_raw("origin", day, c)]
    bad_files = [c for c, v in m["markets"].items() if v.get("rows") and (not st.raw_path("origin", day, c).exists()
                 or st.sha(st.raw_path("origin", day, c).read_bytes()) != v["sha256"])]
    g = collections.defaultdict(list)
    for r in raw: g[st.trade_key(r)].append(r)
    dup = [v for v in g.values() if len(v) > 1]
    p = st.ROOT / "validation" / "key_conflicts" / f"{day}.jsonl.gz"
    if dup: st.write_bytes(p, st.encode([r for v in dup for r in v]))
    rows = no.load(day, links=False); fl = collections.Counter(f for x in rows for f in x["flags"]); cc = collections.Counter(k["state"] for k in cl.links(day))
    amt = lambda f: float(sum((x["amount"] for x in rows if f(x)), Decimal(0)))
    out = {"date": day, "state": st.day_state(m), "rows": len(raw), "manifest_rows": sum(v.get("rows", 0) for v in m["markets"].values()),
           "damaged_files": bad_files, "markets_with_rows": sum(bool(v.get("rows")) for v in m["markets"].values()),
           "key_conflict_groups": len(dup), "key_conflict_identical": sum(all(r == v[0] for r in v) for v in dup),
           "rows_without_doc": sum(not r.get("spm_no") for r in raw), "amount": amt(lambda x: True),
           "raw_amount_equal": sum((Decimal(r["totprc"]) for r in raw), Decimal(0)) == sum((x["amount"] for x in rows), Decimal(0)),
           "negative_amount": amt(lambda x: x["amount"] < 0), "flags": dict(fl), "cancel": dict(cc),
           "unknown_codes": {k: sorted({x[k] for x in rows} - set(no.master(ms)))[:20] for k, ms in
                             (("variety", "goods"), ("market", "wholesaleMarkets"), ("corp", "corps"), ("grade", "grades"), ("size", "sizes"), ("pack", "packagings"), ("unit", "units"))}}
    # 키 충돌은 자료 손상이 아니라 원천의 성질이라 통과 여부와 나눠 보고한다
    out["pass"] = not bad_files and len(raw) == out["manifest_rows"] == len(rows) and out["raw_amount_equal"]
    st.write_json(st.ROOT / "validation" / "origin" / f"{day}.json", out)
    return out, rows

def main(days):
    days = sorted(days or (p.stem for p in (st.ROOT / "metadata" / "origin").glob("*.json")))
    seen, loose, ok = {}, collections.Counter(), True
    for d in days:
        o, rows = check_day(d); ok &= o["pass"]
        print(d, "통과" if o["pass"] else "실패", st.STATES[o["state"]], f"행 {o['rows']:,}", f"키 충돌 {o['key_conflict_groups']}", o["flags"], o["cancel"],
              {k: v for k, v in o["unknown_codes"].items() if v})
        for x in rows:
            k = (x["market"], x["corp"], x["doc"], x["seq"], x["seq2"])
            if k in seen and seen[k] != d: loose[(seen[k], d)] += 1
            seen[k] = d
    print("날짜를 빼면 겹치는 키:", sum(loose.values()), dict(loose.most_common(5)))
    return 0 if ok else 1

if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main(sys.argv[1:]))
