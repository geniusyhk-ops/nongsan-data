"""여러 조건 조합을 한 번에 견줘 표(CSV)로 만든다. 자료에 있는 조합만 낸다. 어떤 품목에도 같은 방식으로 쓴다.

  python scripts/case_table.py --price 45000 --date 2026-12-23 --item 딸기 --variety 설향 죽향 금실 --market 서울가락 --corp 서울청과 중앙청과 농협가락 --kg 1 2 --csv out.csv

조합은 품종×상자무게×등급×포장×법인이다. 규격이 같은 줄끼리만 법인 차이를 계산하고, 두 법인 모두 유효 거래 30건 이상일 때만 '견줄 수 있음'으로 적는다.
크기(sz)까지 같다는 뜻은 아니므로 섞였으면 그대로 표시한다. 어느 시장·법인이 더 낫다고 판정하지 않는다."""
import argparse, collections, csv, itertools, sys
from decimal import Decimal
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import origin_store as st, aggregate_origin as ag, price_position as pp, quality as ql

SPEC = ("variety", "pack_kg", "grade", "pack"); MIN = 30

def table(rows, price, ctx, item, extra=()):
    g = collections.defaultdict(list)
    for x in rows: g[tuple(x[k] for k in SPEC) + (x["market"], x["corp"])].append(x)
    out, need = [], {"item", "market", "corp", *SPEC, *extra}
    for k, v in g.items():
        if k[1] is None or not ql.valid(v): continue
        x, r = v[0], pp.position(v, price, ctx, need) if price else {"stats": ag.stats(v, ctx, cond=need)}
        s = r["stats"]; q = s["quality"]; c = q["dims"]["cancellation"][0]
        out.append({"spec": k[:4], "market": k[4], "corp": k[5], "품목": x["item_name"], "품종": x["variety_name"], "상자kg": k[1], "등급": x["grade_name"], "포장": x["pack_name"], "시장": st.MARKETS[k[4]], "법인": x["corp_name"],
                    "유효거래": s["trades"], "유효상자": s["valid"]["qty"], "유효평균": s["valid"]["avg_per_pack"], "순액평균": s["net"]["avg_per_pack"], "중앙": s["pack"]["median"], "최저": s["pack"]["min"], "최고": s["pack"]["max"], "25%": s["pack"]["q25"], "75%": s["pack"]["q75"],
                    **({"내가격": Decimal(price), "평균대비": r["diff"], "평균대비%": r["diff_pct"], "중앙대비": r["diff_median"], "더낮은거래%": r["by_trades"]["below"], "같은거래%": r["by_trades"]["same"], "더높은거래%": r["by_trades"]["above"], "더낮은물량%": r["by_boxes"]["below"], "같은물량%": r["by_boxes"]["same"], "더높은물량%": r["by_boxes"]["above"]} if price else {}),
                    "음수행": s["net"]["negative_rows"], "뺀거래": sum(y["presumed"] for y in v), "취소해석변동%": (c.get("avg_shift") or 0) * 100, "상태": q["status_text"], "상태코드": "|".join(q["flags"]), "이유": " / ".join(q["reasons"])})
    return sorted(out, key=lambda r: (str(r["품종"]), r["상자kg"], str(r["등급"]), -r["유효거래"]))

def gaps(rows):
    """규격이 같은 줄에서 법인 두 곳의 유효 평균 차이"""
    g = collections.defaultdict(list); out = []
    for r in rows: g[r["spec"]].append(r)
    for v in g.values():
        for a, b in itertools.combinations(v, 2):
            ok = min(a["유효거래"], b["유효거래"]) >= MIN and not {"INCOMPLETE", "REVIEW", "NOT_COMPARABLE"} & {*a["상태코드"].split("|"), *b["상태코드"].split("|")}
            out.append({"품종": a["품종"], "상자kg": a["상자kg"], "등급": a["등급"], "포장": a["포장"], "가": f'{a["시장"]} {a["법인"]}', "나": f'{b["시장"]} {b["법인"]}', "가평균": a["유효평균"], "나평균": b["유효평균"], "차이(가-나)": a["유효평균"] - b["유효평균"],
                        "가거래": a["유효거래"], "나거래": b["유효거래"], "판단": "견줄 수 있음(우열 아님)" if ok else "표본·품질 부족으로 견주지 않음"})
    return out

def save(path, rows):
    keys = [k for k in rows[0] if k not in ("spec", "market", "corp")]; f = lambda v: f"{v:.2f}".rstrip("0").rstrip(".") if isinstance(v, Decimal) else v
    with open(path, "w", encoding="utf-8-sig", newline="") as o: w = csv.writer(o); w.writerow(keys); w.writerows([[f(r[k]) for k in keys] for r in rows])

def run(date, item, price=None, variety=(), market=(), corp=(), kg=(), grade=()):
    base = ag.conditions(item=item); rows, ctx = ag.load_range([date], next(iter(base["item"])))
    mk = [next(iter(ag.conditions(market=m)["market"])) for m in market]
    many = lambda field, vals, **kw: set().union(*(ag.resolve(field, v, **kw) for v in vals)) if vals else None
    cond = {**base, **({"market": set(mk)} if mk else {})}
    for k, vals in (("variety", many("variety", variety, item=next(iter(base["item"])))), ("grade", many("grade", grade)), ("pack_kg", {Decimal(str(x)) for x in kg} or None), ("corp", many("corp", corp, market=mk[0] if len(mk) == 1 else None))):
        if vals: cond[k] = vals
    return table(ag.select(rows, cond), price, ctx, item)

def main(argv=None):
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("--price", type=int); a.add_argument("--date", required=True); a.add_argument("--item", required=True); a.add_argument("--csv")
    for k in ("variety", "market", "corp", "kg", "grade"): a.add_argument("--" + k, nargs="+", default=[])
    o = vars(a.parse_args(argv)); path = o.pop("csv")
    try: rows = run(**o)
    except ag.Ambiguous as e: print("조건 오류:", e); return 2
    if not rows: print("조건에 맞는 유효 거래 없음"); return 0
    for r in rows: print(f"{r['품종']} {r['상자kg']}kg {r['등급']} {r['포장']} | {r['시장']} {r['법인']} | {r['유효거래']}건 {r['유효상자']:.0f}상자 | 유효 {r['유효평균']:,.0f} 순액 {r['순액평균'] or 0:,.0f} 중앙 {r['중앙']:,.0f} ({r['최저']:,.0f}~{r['최고']:,.0f})" + (f" | 낮음 {r['더낮은거래%']:.1f} 같음 {r['같은거래%']:.1f} 높음 {r['더높은거래%']:.1f}" if o["price"] else "") + f" | {r['상태코드']}")
    gp = gaps(rows); print(); [print(f"{g['품종']} {g['상자kg']}kg {g['등급']} {g['포장']}: {g['가']} - {g['나']} = {g['차이(가-나)']:+,.0f}원 ({g['가거래']}건/{g['나거래']}건)") for g in gp if g["판단"].startswith("견줄 수")]
    if path: save(path, rows); gp and save(str(Path(path).with_suffix("")) + "_법인차이.csv", gp)
    return 0

if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
