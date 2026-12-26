"""내 낙찰가가 같은 조건의 거래에서 어디쯤인지 계산한다. 개인 자료를 저장하거나 밖으로 보내지 않는다.

  python scripts/price_position.py --price 45000 --date 2026-12-23 --item 딸기 --variety 설향 --market 서울가락 --corp 중앙청과 --grade 특 --kg 2

거래 건수는 농가 수가 아니다. 결과는 '거래' 순위이며 농가 순위가 아니다.
조건에 맞는 거래가 적어도 조건을 스스로 넓히지 않는다. 넓히려면 --drop 으로 뺄 조건을 직접 지정하고, 결과에 그대로 표시한다."""
import argparse, sys
from decimal import Decimal
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import aggregate_origin as ag
import quality as ql

NEED = ("item", "pack_kg")            # 이 둘이 없으면 서로 다른 상자 가격을 비교하게 된다

def position(rows, price, ctx=None, cond=None):
    """rows는 조건으로 고른 정규화 행. price는 상자당 원. 평균·중앙·순위는 모두 같은 유효 거래로 낸다(순액 평균과 섞지 않는다)."""
    price = Decimal(str(price))
    if price <= 0: raise ValueError("낙찰단가는 0보다 커야 합니다")
    p = ql.valid(rows); s = ag.stats(rows, ctx, cond=cond)
    out = {"my_price": price, "trades": len(p), "boxes": s["valid"]["qty"], "stats": s, "quality": s["quality"]}
    if not p: return out
    if len({(x["unit"], x["unit_qty"]) for x in p}) > 1: raise ValueError("상자 무게가 섞여 비교할 수 없습니다")
    def share(weight):
        t = sum(weight(x) for x in p)
        f = lambda test: sum((weight(x) for x in p if test(x["price"])), Decimal(0)) / t * 100
        return {"below": f(lambda v: v < price), "same": f(lambda v: v == price), "above": f(lambda v: v > price)}
    avg, mid = s["valid"]["avg_per_pack"], s["pack"]["median"]
    out.update(by_trades=share(lambda x: Decimal(1)), by_boxes=share(lambda x: x["qty"]), diff=price - avg, diff_pct=(price / avg - 1) * 100,
               diff_median=price - mid, diff_median_pct=(price / mid - 1) * 100)
    return out

def lookup(price, date, drop=(), **named):
    """이름으로 조건을 받아 하루 자료에서 찾는다. drop에 적힌 조건은 빼고, 뺀 사실을 결과에 남긴다."""
    if set(drop) & set(NEED): raise ag.Ambiguous("품목과 상자 무게는 뺄 수 없습니다")
    miss = [k for k in NEED if not named.get(k)]
    if miss: raise ag.Ambiguous("꼭 필요한 조건: " + ", ".join(ag.FIELDS[k] for k in miss))
    full = ag.conditions(**named)                                  # 뺄 조건의 이름도 먼저 확인한다
    cond = {k: v for k, v in full.items() if k not in drop}
    rows, ctx = ag.load_range([date], next(iter(cond["item"])))
    out = position(ag.select(rows, cond), price, ctx, cond)
    out["conditions"] = {"거래일": date, **{ag.FIELDS[k]: str(named[k]) for k in cond}}
    out["dropped"] = [ag.FIELDS[k] for k in drop if k in full]
    return out

def text(r):
    n = lambda v: "없음" if v is None else f"{v:,.0f}"
    s, q = r["stats"], r["quality"]
    L = ["조건: " + ", ".join(f"{k} {v}" for k, v in r["conditions"].items())]
    if r["dropped"]: L.append("뺀 조건: " + ", ".join(r["dropped"]) + " (원래 조건보다 넓은 비교입니다)")
    L.append(f"비교에 쓴 유효 거래 {r['trades']:,}건 (농가 수 아님) · {n(r['boxes'])}상자")
    if r["trades"]:
        k = s["pack"]; a, b = r["by_trades"], r["by_boxes"]
        L += [f"유효 거래 평균 {n(s['valid']['avg_per_pack'])}원 · 중앙 {n(k['median'])}원 · 최저 {n(k['min'])}원 · 최고 {n(k['max'])}원",
              f"내 가격 {n(r['my_price'])}원 · 평균보다 {r['diff']:+,.0f}원 ({r['diff_pct']:+.1f}%) · 중앙보다 {r['diff_median']:+,.0f}원 ({r['diff_median_pct']:+.1f}%)",
              f"거래 건수 기준: 더 낮음 {a['below']:.1f}% · 같음 {a['same']:.1f}% · 더 높음 {a['above']:.1f}%",
              f"상자 수 기준: 더 낮음 {b['below']:.1f}% · 같음 {b['same']:.1f}% · 더 높음 {b['above']:.1f}%",
              f"참고, 원천 순액 평균 {n(s['net']['avg_per_pack'])}원 ({s['net']['note']})"]
    L.append(f"자료 상태: {q['status_text']}" + (" · " + " / ".join(q["reasons"]) if q["reasons"] else "") + ". 확정 순위가 아닙니다.")
    return "\n".join(L)

def main(argv=None):
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("--price", required=True); a.add_argument("--date", required=True); a.add_argument("--drop", nargs="+", default=[], choices=list(ag.FIELDS))
    names = ("item", "variety", "market", "corp", "sido", "sigungu", "grade", "size", "pack", "trade_type")
    for k in names: a.add_argument("--" + k.replace("_", "-"), dest=k)
    a.add_argument("--kg", dest="pack_kg", required=True)
    o = vars(a.parse_args(argv))
    try: r = lookup(o["price"], o["date"], o["drop"], **{k: o[k] for k in (*names, "pack_kg") if o[k]})
    except (ValueError, ArithmeticError) as e: print("조건 오류:", e); return 2
    print(text(r)); return 0

if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
