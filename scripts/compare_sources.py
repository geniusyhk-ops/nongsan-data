"""정산정보(katSale)와 경매원천정보(katOrigin)를 같은 날·같은 계산법으로 비교한다. 호출 없음.
사용: python scripts/compare_sources.py [날짜 ...]   (생략하면 원천 자료가 있는 모든 날)

- 정산 쪽: storage/raw/sale 에 원본이 있으면 그것을, 없으면 사이트 저장본(data/)을 쓴다.
- 원천 쪽: 원본을 정산정보와 같은 collect.aggregate()에 넣는다. 그래서 '대표 단위만 고르는' 차이가 결과에 섞이지 않고 따로 나온다.
- 허용오차: 저장본은 품목마다 금액을 1원, 수량을 0.1 단위로 반올림한다. 칸 하나의 최대 오차 0.5원·0.05kg에 더한 칸 수를 곱한다.
  이보다 큰 차이는 작아도 '일치'로 보지 않는다.
결과: storage/validation/compare/<날짜>.json, 누적 요약 storage/validation/compare_summary.csv"""
import collections, csv, datetime, io, subprocess, sys
from decimal import Decimal
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import origin_store as st
import collect

ROOT = Path(__file__).resolve().parent.parent

def saved_at(day):
    """저장본을 받은 시각의 위쪽 한계. 이 시각 뒤에 고쳐진 원천 행만 '늦은 정산'의 근거가 된다"""
    at = collect.load(collect.DATA / "collect_status.json", {}).get(day, {}).get("at")
    if at: return at
    r = subprocess.run(["git", "log", "-1", "--format=%cI", "--", f"data/daily/{day}.json"], cwd=ROOT, capture_output=True, text=True)
    return datetime.datetime.fromisoformat(r.stdout.strip()).astimezone(st.KST).strftime("%Y-%m-%d %H:%M") if r.stdout.strip() else ""

def site_copy(day):
    out = {}
    for item in collect.load(collect.DATA / "daily" / f"{day}.json", {}):
        out[item] = {**collect.load(collect.DATA / "items" / f"{item}.json", {"days": {}})["days"][day],
                     **collect.load(collect.DATA / "detail" / item / f"{day[:7]}.json", {"days": {}})["days"].get(day, {})}
    return out

def sale_side(day):
    m = st.manifest("sale", day)
    if m["markets"] and st.day_state(m, collect.bc.MARKETS) in ("ok", "pending"):
        rows = [r for c in collect.bc.MARKETS for r in st.read_raw("sale", day, c)]
        return collect.aggregate(rows), "정산 원본", max(v["checked_at"] for v in m["markets"].values())[:16].replace("T", " ")
    return site_copy(day), "사이트 저장본", saved_at(day)

def as_sale(r):
    return {**r, "hgprc": r["scsbd_prc"], "lwprc": r["scsbd_prc"]}

def total(agg, field):
    """field별 [수량, 금액, 더한 칸 수]"""
    out = collections.defaultdict(lambda: [0.0, 0.0, 0])
    for item, v in agg.items():
        for k, (q, a) in ({item: (v["q"], v["a"])} if field == "item" else v.get(field, {})).items():
            t = out[k]; t[0] += q; t[1] += a; t[2] += 1
    return out

def cause(diff, tol, sale_amt, late, neg):
    """근거가 있는 원인만 붙이고 나머지는 미확인으로 둔다. diff = 원천 - 정산"""
    if abs(diff) <= tol: return "일치"
    if late and diff > 0 and late >= diff * 0.5: return "늦은 정산·정정 (저장 뒤 고쳐진 원천 행이 차이의 절반 이상)"
    if neg and abs(diff - neg) <= tol: return "취소·반품 처리 차이 (차이 = 음수 행 합계)"
    if not sale_amt: return "정산 쪽에 없음 (수집 누락 또는 제공 대상 차이, 미확인)"
    return "미확인"

def compare(day):
    raw = [r for c in st.MARKETS for r in st.read_raw("origin", day, c)]
    sale, kind, at = sale_side(day)
    if not raw or not sale: return None
    only33 = [r for r in raw if r["whsl_mrkt_cd"] not in collect.bc.MARKETS]
    base = [as_sale(r) for r in raw if r["whsl_mrkt_cd"] in collect.bc.MARKETS]
    org = collect.aggregate(base); f = collect.f
    late, neg = collections.Counter(), collections.Counter()
    for r in base:
        keys = (("m", r["whsl_mrkt_cd"]), ("c", f'{r["whsl_mrkt_cd"]}|{r["corp_nm"]}'), ("item", f'{r["gds_lclsf_cd"]}-{r["gds_mclsf_cd"]}'), ("all", ""))
        for k in keys:
            if at and (r.get("mdfcn_dt") or "") > at: late[k] += f(r["totprc"])
            if f(r["totprc"]) < 0: neg[k] += f(r["totprc"])
    names = {r["whsl_mrkt_cd"]: r["whsl_mrkt_nm"] for r in raw}
    names.update({f'{r["gds_lclsf_cd"]}-{r["gds_mclsf_cd"]}': r["gds_mclsf_nm"] for r in raw})
    out = {"date": day, "sale_source": kind, "sale_saved_at": at, "origin_state": st.day_state(st.manifest("origin", day)),
           "unit_choice_amount": round(sum(f(r["totprc"]) for r in base) - sum(v["a"] for v in org.values())),
           "outside_32_markets_amount": round(sum(f(r["totprc"]) for r in only33)), "tables": {}}
    for field, title in (("m", "시장"), ("c", "법인"), ("item", "품목")):
        a, b = total(sale, field), total(org, field); rows = []
        for k in a.keys() | b.keys():
            (sq, sa, n1), (oq, oa, n2) = a.get(k, (0, 0, 0)), b.get(k, (0, 0, 0)); cells = n1 + n2
            # 법인별 묶음에 없는 칸은 대표 단위 밖이라 빠진 것일 수 있어 원인을 단정하지 않는다
            rows.append({"key": k, "name": names.get(k.split("|")[0], "") + (" " + k.split("|")[1] if "|" in k else ""),
                         "sale_amount": round(sa), "origin_amount": round(oa), "diff": round(oa - sa), "diff_pct": round((oa / sa - 1) * 100, 2) if sa else None,
                         "sale_qty": round(sq, 1), "origin_qty": round(oq, 1), "qty_equal": abs(oq - sq) <= 0.05 * cells + 1e-6,
                         "cause": cause(oa - sa, 0.5 * cells + 1e-6, sa, late[(field, k)], neg[(field, k)])})
        out["tables"][title] = sorted(rows, key=lambda r: -abs(r["diff"]))
    # 시장 차이가 '정산에 통째로 없는 법인'으로 설명되면 그렇게 적는다 (남는 차이가 5% 이내)
    gone = [x for x in out["tables"]["법인"] if not x["sale_amount"] and x["diff"]]
    for x in out["tables"]["시장"]:
        mine = [g for g in gone if g["key"].split("|")[0] == x["key"]]
        if x["cause"] != "일치" and mine and abs(x["diff"] - sum(g["diff"] for g in mine)) <= abs(x["diff"]) * 0.05:
            x["cause"] = "정산 쪽에 법인이 통째로 없음: " + ", ".join(g["key"].split("|")[1] for g in mine)
    out["corps_missing_in_sale"] = {g["name"]: g["diff"] for g in gone}
    both = sale.keys() & org.keys()
    same = lambda k, t: sum(abs(sale[i][k] - org[i][k]) <= t for i in both if sale[i]["q"] and org[i]["q"])
    price = sum(abs(sale[i]["a"] / sale[i]["q"] - org[i]["a"] / org[i]["q"]) <= sale[i]["a"] / sale[i]["q"] * 0.001 for i in both if sale[i]["q"] and org[i]["q"])
    sa, oa = sum(v["a"] for v in sale.values()), sum(v["a"] for v in org.values())
    out["summary"] = {"sale_amount": sa, "origin_amount": oa, "diff": oa - sa, "diff_pct": round((oa / sa - 1) * 100, 3),
                      "sale_qty": round(sum(v["q"] for v in sale.values()), 1), "origin_qty": round(sum(v["q"] for v in org.values()), 1),
                      "items_both": len(both), "items_only_sale": sorted(sale.keys() - org.keys()), "items_only_origin": sorted(org.keys() - sale.keys()),
                      "hi_equal": same("hi", 1), "lo_equal": same("lo", 1), "avg_within_0.1pct": price,
                      **{f"{t}_일치": f"{sum(r['cause'] == '일치' for r in rs)}/{len(rs)}" for t, rs in out["tables"].items()},
                      "cause_amount": dict(collections.Counter({c: sum(r["diff"] for r in out["tables"]["시장"] if r["cause"] == c) for c in {r["cause"] for r in out["tables"]["시장"]}}))}
    st.write_json(st.ROOT / "validation" / "compare" / f"{day}.json", out)
    return out

def write_summary():
    head = ["날짜", "정산 자료", "정산 저장 시각", "원천 상태", "정산 금액", "원천 금액", "차이", "차이%", "시장 일치", "법인 일치", "품목 일치", "최고가 일치", "최저가 일치", "공통 품목", "대표단위 제외 금액", "정산에 없는 법인", "그 법인 금액"]
    rows = []
    for p in sorted((st.ROOT / "validation" / "compare").glob("*.json")):
        o = st.read_json(p); s = o["summary"]
        rows.append([o["date"], o["sale_source"], o["sale_saved_at"], st.STATES[o["origin_state"]], s["sale_amount"], s["origin_amount"], s["diff"], s["diff_pct"],
                     s["시장_일치"], s["법인_일치"], s["품목_일치"], s["hi_equal"], s["lo_equal"], s["items_both"], o["unit_choice_amount"],
                     " / ".join(o["corps_missing_in_sale"]), sum(o["corps_missing_in_sale"].values())])
    b = io.StringIO(newline=""); csv.writer(b).writerows([head, *rows])
    st.write_bytes(st.ROOT / "validation" / "compare_summary.csv", ("\ufeff" + b.getvalue()).encode("utf-8"))

def main(days):
    for d in sorted(days or (p.stem for p in (st.ROOT / "metadata" / "origin").glob("*.json"))):
        o = compare(d)
        if not o: print(d, "비교할 자료 없음"); continue
        s = o["summary"]
        print(f"{d} [{o['sale_source']} {o['sale_saved_at']}] 정산 {s['sale_amount'] / 1e8:.2f}억 원천 {s['origin_amount'] / 1e8:.2f}억 차이 {s['diff_pct']:+.3f}% | 시장 {s['시장_일치']} 법인 {s['법인_일치']} 품목 {s['품목_일치']} | 대표단위 밖 {o['unit_choice_amount']:,}원")
        for r in [r for r in o["tables"]["시장"] if r["cause"] != "일치"][:6]:
            print(f"   {r['name']} {r['diff']:+,}원 ({r['diff_pct']}%) {r['cause']}")
    write_summary()

if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main(sys.argv[1:])
