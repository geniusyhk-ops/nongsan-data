"""같은 날의 네 자료를 나란히 놓고 차이가 어디서 생기는지 가린다.
  A 사이트 저장본(정산 집계)  B 새로 받은 정산 원본  C 이미 가진 원천 원본  D 새로 받은 원천 원본

  python scripts/reconcile_sources.py --fetch 2026-12-17 2026-12-19 2026-12-23   B와 D를 받는다. 한도에 걸리면 같은 명령을 다시
  python scripts/reconcile_sources.py 2026-12-17 2026-12-19 2026-12-23           비교만 한다 (호출 없음)

B와 D는 storage/snapshots/<자료>/<날짜>/<이름>/ 에 따로 둔다. 기존 원본(C)과 사이트 저장본(A)은 건드리지 않는다.
결과: storage/validation/reconcile/<날짜>.json 과 <날짜>.csv
판정은 B가 있을 때만 한다. B가 없으면 '정산 API에 없다'고 말할 수 없으므로 미확인으로 남긴다."""
import argparse, collections, csv, io, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import origin_store as st, collect_origin as co, collect, compare_sources as cs

f = collect.f
def snap_dir(source, day, label): return st.ROOT / "snapshots" / source / day / label

def fetch(days, label, max_calls, fetcher=st.http_page, sleep=co.time.sleep):
    """시장 하나를 다 받을 때마다 저장하므로 멈춰도 이어서 받는다. 한 자료가 한도에 걸려도 다른 자료는 계속 받는다."""
    code = 0
    for source in ("sale", "origin"):
        b = co.Budget(source, max_calls, 3600, 5)
        try:
            for day in days:
                base = snap_dir(source, day, label); man = st.read_json(base / "manifest.json") or {}
                for mk in st.MARKETS:
                    if man.get(mk, {}).get("state") == "ok": continue
                    try: rows = co.fetch_market(source, day, mk, b, fetch=fetcher, sleep=sleep)
                    except st.ApiError as e:
                        man[mk] = {"state": "api_error", "note": str(e), "at": st.now().isoformat(timespec="seconds")}; code = max(code, 1)
                    else:
                        data = st.encode(rows); st.write_bytes(base / f"{mk}.jsonl.gz", data)
                        man[mk] = {"state": "ok", "rows": len(rows), "sha256": st.sha(data), "at": st.now().isoformat(timespec="seconds")}
                    st.write_json(base / "manifest.json", man)
                print(source, day, "받은 시장", sum(v["state"] == "ok" for v in man.values()), "행", sum(v.get("rows", 0) for v in man.values()), "호출", b.calls, flush=True)
        except (st.RateLimited, st.Stop, st.Fatal) as e:
            print(f"{source} 멈춤: {e}. 한도가 풀린 뒤 같은 명령을 다시 실행하세요."); code = 3
    return code

def snapshot(source, day, label):
    """모든 시장을 다 받은 것만 비교에 쓴다"""
    base = snap_dir(source, day, label); man = st.read_json(base / "manifest.json") or {}
    if any(man.get(m, {}).get("state") != "ok" for m in st.MARKETS): return None, man
    out = []
    for m in st.MARKETS:
        data = (base / f"{m}.jsonl.gz").read_bytes()
        if st.sha(data) != man[m]["sha256"]: raise ValueError(f"손상된 스냅샷 {source} {day} {m}")
        out += [st.json.loads(x) for x in st.gzip.decompress(data).decode("utf-8").split("\n") if x]
    return out, man

DIMS = {"전국": lambda r: ("전국", "전국"), "시장": lambda r: (r["whsl_mrkt_cd"], r["whsl_mrkt_nm"]),
        "법인": lambda r: (f'{r["whsl_mrkt_cd"]}|{r["corp_nm"]}', f'{r["whsl_mrkt_nm"]} {r["corp_nm"]}'),
        "품목": lambda r: (f'{r["gds_lclsf_cd"]}-{r["gds_mclsf_cd"]}', r["gds_mclsf_nm"]),
        "품종": lambda r: (f'{r["gds_lclsf_cd"]}|{r["gds_mclsf_cd"]}|{r["gds_sclsf_cd"]}', f'{r["gds_mclsf_nm"]} {r["gds_sclsf_nm"]}')}

def totals(rows, dim):
    """{키: [금액, 총물량, 행 수]}. 원본 그대로 더한다(대표 단위만 고르지 않는다)."""
    out, names = collections.defaultdict(lambda: [0.0, 0.0, 0]), {}
    for r in rows:
        k, n = DIMS[dim](r); names[k] = n; t = out[k]
        t[0] += f(r["totprc"]); t[1] += f(r["unit_tot_qty"]); t[2] += 1
    return out, names

def verdict(a, b_agg, b, c, d, have_b, have_d):
    """법인 하나의 판정. 금액은 1원, 저장본은 합산 반올림이 있어 0.01%까지 같다고 본다."""
    same = lambda x, y: abs(x - y) <= max(100, abs(y) * 0.0001)
    if not have_b: return "미확인 (정산 원본 없음)" if not same(a, c) else "일치"
    out = []
    if not same(a, b_agg): out.append("저장본이 옛 자료: 정산 API에는 나중에 들어왔거나 고쳐짐")
    now = d if have_d else c
    if not b and now: out.append("정산 API에 지금도 없음")
    elif not same(b, now): out.append("두 API 값이 다름")
    if have_d and not same(c, d): out.append("원천이 수집 뒤 정정됨")
    return " / ".join(out) or "일치"

def explain(table, x="B", y="C"):
    """전국 금액 차이(y−x)를 법인 다섯 갈래로 나눈다. x=정산, y=원천. 잔여가 0이 아니면 표에 없는 까닭이 남은 것이다."""
    corps = [r for r in table if r["구분"] == "법인"]; total = next(r for r in table if r["구분"] == "전국"); g = {k: [] for k in ("원천에만", "정산에만", "금액이 다름", "금액이 같음")}
    for r in corps:
        a, b = r[f"{x}_금액"] or 0, r[f"{y}_금액"] or 0; have = lambda n, v: r.get(f"{n}_행") or v
        g["금액이 같음" if a == b and have(x, a) and have(y, b) else "원천에만" if not have(x, a) else "정산에만" if not have(y, b) else "금액이 다름"].append((r["이름"], a, b))
    diff = {k: sum(b - a for _, a, b in v) for k, v in g.items()}; whole = (total[f"{y}_금액"] or 0) - (total[f"{x}_금액"] or 0)
    return {"전체 차이": whole, "법인": {k: [list(t) for t in v] for k, v in g.items()}, "차이": diff, "잔여": whole - sum(diff.values())}

def compare(day, label="recheck"):
    A = {k: v for k, v in ((k, cs.total(cs.site_copy(day), {"시장": "m", "법인": "c", "품목": "item"}[k])) for k in ("시장", "법인", "품목"))}
    B, mb = snapshot("sale", day, label); D, md = snapshot("origin", day, label)
    C = [r for m in st.MARKETS for r in st.read_raw("origin", day, m)]; mc = st.manifest("origin", day)["markets"]
    A["전국"] = {"전국": [sum(v[0] for v in A["품목"].values()), sum(v[1] for v in A["품목"].values()), 0]}
    agg = lambda rows: collect.aggregate([cs.as_sale(r) if "scsbd_prc" in r else r for r in rows])
    gb, gc = agg(B) if B else {}, agg(C)
    Bg = {k: cs.total(gb, {"시장": "m", "법인": "c", "품목": "item"}[k]) for k in ("시장", "법인", "품목")}
    Bg["전국"] = {"전국": [0, sum(v["a"] for v in gb.values()), 0]}
    table = []
    for dim in DIMS:
        (tb, n1), (tc, n2), (td, n3) = (totals(x or [], dim) for x in (B, C, D)); a = A.get(dim, {}); names = {**n1, **n2, **n3}
        for k in a.keys() | tb.keys() | tc.keys() | td.keys():
            av = a.get(k, (0, 0, 0)); row = {"구분": dim, "키": k, "이름": names.get(k, k)}
            row.update({"A_금액": round(av[1]) if dim != "품종" else None, "A_물량": round(av[0], 1) if dim != "품종" else None})
            for n, t, have in (("B", tb, B), ("C", tc, C), ("D", td, D)):
                v = t.get(k, (0, 0, 0)); row.update({f"{n}_금액": round(v[0]) if have is not None else None, f"{n}_물량": round(v[1], 1) if have is not None else None, f"{n}_행": v[2] if have is not None else None})
            bg = Bg.get(dim, {}).get(k, (0, 0, 0))[1]
            row["판정"] = "저장본에 품종 없음" if dim == "품종" else verdict(av[1], bg, tb.get(k, (0,))[0], tc.get(k, (0,))[0], td.get(k, (0,))[0], B is not None, D is not None)
            table.append(row)
    table.sort(key=lambda r: (list(DIMS).index(r["구분"]), -abs((r["C_금액"] or 0) - (r["A_금액"] or 0))))
    key = lambda r: st.json.dumps(r, ensure_ascii=False, sort_keys=True)
    cc, dd = collections.Counter(map(key, C)), collections.Counter(map(key, D or []))
    times = lambda m, k: [min(x), max(x)] if (x := [v[k][:19] for v in m.values() if v.get(k)]) else None
    out = {"date": day, "have": {"A": bool(A["품목"]), "B": B is not None, "C": bool(C), "D": D is not None}, "B_state": dict(collections.Counter(v["state"] for v in mb.values())) or "받지 못함",
           "collected_at": {"A": cs.saved_at(day), "B": times(mb, "at"), "C": times(mc, "last_at"), "D": times(md, "at")},
           "rows": {"B": B and len(B), "C": len(C), "D": D and len(D)}, "page_check": "B·C·D 모두 시장마다 totalCount와 받은 행 수가 같을 때만 저장",
           "origin_corrected_rows": None if D is None else {"removed": sum((cc - dd).values()), "added": sum((dd - cc).values())},
           "aggregate_excluded_amount": {"C": round(sum(f(r["totprc"]) for r in C) - sum(v["a"] for v in gc.values())), "B": B and round(sum(f(r["totprc"]) for r in B) - sum(v["a"] for v in gb.values()))},
           "missing_in_A": {d: [r["이름"] for r in table if r["구분"] == d and not r["A_금액"] and r["C_금액"]] for d in ("시장", "법인", "품목")},
           "missing_in_B": None if B is None else {d: [r["이름"] for r in table if r["구분"] == d and not r["B_행"] and r["C_행"]] for d in ("시장", "법인", "품목", "품종")},
           "total": next(r for r in table if r["구분"] == "전국"), "explain": explain(table) if B is not None else None}
    base = st.ROOT / "validation" / "reconcile"; st.write_json(base / f"{day}.json", out)
    b = io.StringIO(newline=""); w = csv.DictWriter(b, list(table[0])); w.writeheader(); w.writerows(table); st.write_bytes(base / f"{day}.csv", ("﻿" + b.getvalue()).encode("utf-8"))
    return out, table

def site_history(names):
    """사이트 저장본 전체 기간에서 법인이 나온 날. 호출 없이 '늘 없는 법인'과 '그날만 빠진 법인'을 가른다."""
    seen, days = collections.defaultdict(set), sorted(p.stem for p in (collect.DATA / "daily").glob("*.json"))
    for p in (collect.DATA / "detail").glob("*/*.json"):
        for d, v in collect.load(p, {})["days"].items():
            for k in v["c"]: seen[k].add(d)
    return {n: {"days_present": len(seen.get(n, ())), "days_total": len(days), "last": max(seen.get(n, {""}))} for n in names}

def main(argv=None):
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("days", nargs="+"); a.add_argument("--fetch", action="store_true"); a.add_argument("--label", default="recheck"); a.add_argument("--max-calls", type=int, default=400)
    o = a.parse_args(argv); code = 0
    if o.fetch:
        lock = co.acquire_lock()
        if not lock: print("다른 수집이 실행 중입니다."); return 2
        try: code = fetch(o.days, o.label, o.max_calls)
        finally: lock.close()
    gone = set()
    for d in o.days:
        out, table = compare(d, o.label); t = out["total"]
        print(d, "있는 자료", out["have"], {k: f"{t[k + '_금액'] / 1e8:.2f}억" for k in "ABCD" if t.get(k + "_금액")}, "원천 정정", out["origin_corrected_rows"], "집계 제외", out["aggregate_excluded_amount"])
        for r in [r for r in table if r["구분"] == "법인" and r["판정"] != "일치"][:12]: print("  ", r["이름"], {k: r[k + "_금액"] for k in "ABCD"}, r["판정"])
        if out["explain"]: e = out["explain"]; print("   차이의 구성", e["차이"], "전체", e["전체 차이"], "잔여", e["잔여"])
        gone |= {r["키"] for r in table if r["구분"] == "법인" and not r["A_금액"] and r["C_금액"]}
    h = site_history(gone); st.write_json(st.ROOT / "validation" / "reconcile" / "corp_history.json", h)
    for k, v in sorted(h.items(), key=lambda x: x[1]["days_present"]): print("  저장본 전체 기간:", k, v)
    return code

if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
