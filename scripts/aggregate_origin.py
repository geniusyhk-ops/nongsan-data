"""정규화한 경매원천 자료를 조건으로 골라 통계를 낸다. 조건은 모두 '정확히 같음'으로만 비교한다.

  python scripts/aggregate_origin.py --date 2026-12-23 --item 딸기 --variety 설향 --market 서울가락 --grade 특 --kg 2 --by corp
  python scripts/aggregate_origin.py --from 2026-12-17 --to 2026-12-24 --item 08-04 --by date --csv out.csv
  python scripts/aggregate_origin.py --build 2026-12-23     그날의 전체 조건 집계와 품목 요약을 storage/aggregates/ 에 저장

계산 정의 (두 집단을 섞지 않는다)
- net  원천 순액: 음수·0원·취소 추정까지 모든 행을 더한다. 평균 = 순금액 ÷ 순수량. 순수량이 0 이하면 내지 않는다. 정산 규모를 볼 때 쓴다.
- valid 유효 거래: 수량>0, 단가>0, 취소된 것으로 추정하지 않은 행. 평균·최고·최저·중앙·분위수·분포와 내 가격 비교는 모두 이 집단으로만 낸다.
- 상자당 값은 상자 무게와 단위가 하나일 때만 낸다. 섞여 있으면 비우고 이유를 적는다.
- 분위수: 건수 기준은 선형 보간, 물량 기준(_w)은 누적 상자가 그 비율에 처음 닿는 가격.
- 변동성: 수량 가중 표준편차 ÷ 가중평균.
- 옛 칸 amount·qty·weight_kg·avg_per_pack·avg_per_kg 은 net과 같은 값이다. 새 코드는 net/valid를 쓰고, 3단계 화면이 붙을 때 옛 칸을 지운다."""
import argparse, collections, csv, datetime, gzip, io, json, re, sys
from decimal import Decimal
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import origin_store as st
import normalize_origin as no
import quality as ql, guard
from collect_origin import dates_between

FIELDS = {"date": "거래일", "item": "품목", "variety": "품종", "market": "시장", "corp": "법인", "sido": "시도", "sigungu": "시군구",
          "origin": "산지코드", "origin_kind": "산지구분", "grade": "등급", "size": "크기", "pack": "포장", "unit": "단위",
          "pack_kg": "상자무게kg", "trade_type": "거래방식", "ship_type": "출하구분"}
NAME_OF = {"variety": "variety_name", "corp": "corp_name", "grade": "grade_name", "size": "size_name", "pack": "pack_name",
           "unit": "unit_name", "item": "item_name", "origin": "origin_name"}


class Ambiguous(ValueError):
    """이름 하나가 여러 코드에 걸리거나 없는 이름. 비슷한 것으로 대신 고르지 않는다."""

def corp_plain(name):
    return re.sub(r"\(주\)|㈜|주식회사|\s", "", name or "")

def resolve(field, value, item=None, market=None):
    """사람이 쓴 이름 → 코드 집합. 이미 코드면 그대로. 이름은 전체가 같아야 한다."""
    v = str(value).strip()
    if field in ("date", "trade_type", "ship_type", "origin_kind", "sido"):
        return {no.aliases().get(v, v)} if field == "sido" else {v}
    if field == "pack_kg": return {Decimal(v)}
    if field == "sigungu":                        # "담양군" 또는 "경상남도 고성군"
        w = v.split(); found = {no.place(c, n[0])[:2] for c, n in no.master("placeOrigins").items()}
        hit = {(a, b) for a, b in found if b == w[-1] and (len(w) == 1 or a == no.aliases().get(w[0], w[0]))}
        if len(hit) != 1: raise Ambiguous(f"산지 '{v}': " + (f"{sorted(' '.join(h) for h in hit)} 중 하나로 지정" if hit else "없는 시군구"))
        return hit
    if field == "item":
        g = {"-".join(k.split("|")[:2]): n[1] for k, n in no.master("goods").items()}
        hit = {v} if v in g else {k for k, n in g.items() if n == v}
    elif field == "variety":
        g = {k: n[2] for k, n in no.master("goods").items() if not item or k.startswith(item.replace("-", "|") + "|")}
        hit = {v} if v in g else {k for k, n in g.items() if n == v}
    elif field == "corp":
        g = {k: n[0] for k, n in no.master("corps").items() if not market or k.startswith(market)}
        hit = {v} if v in g else {k for k, n in g.items() if corp_plain(n) == corp_plain(v)}
    else:
        g = {k: n[0] for k, n in no.master({"market": "wholesaleMarkets", "grade": "grades", "size": "sizes", "pack": "packagings",
                                            "unit": "units", "origin": "placeOrigins"}[field]).items()}
        hit = {v} if v in g else {k for k, n in g.items() if n == v}
    if not hit: raise Ambiguous(f"{FIELDS[field]} '{v}': 표준코드에 없음")
    if len(hit) > 1 and field not in ("grade", "size", "pack", "unit"):   # 이 넷은 농산·수산에 같은 이름의 코드가 따로 있다
        raise Ambiguous(f"{FIELDS[field]} '{v}': 코드 여러 개 {sorted(hit)}")
    return hit

def conditions(**named):
    """{"item": "딸기", ...} → {필드: 코드 집합}"""
    out = {}
    order = ["item", "market"] + [k for k in named if k not in ("item", "market")]
    one = lambda k: next(iter(out[k])) if k in out and len(out[k]) == 1 else None
    for k in order:
        if named.get(k) in (None, ""): continue
        if k not in FIELDS: raise Ambiguous(f"모르는 조건 {k}")
        out[k] = resolve(k, named[k], one("item"), one("market"))
    return out

def select(rows, cond):
    def ok(x):
        for k, vals in cond.items():
            v = (x["sido"], x["sigungu"]) if k == "sigungu" else x[k]
            if v not in vals: return False       # pack_kg가 비면(kg 환산 불가) 어떤 무게와도 같지 않다
        return True
    return [x for x in rows if ok(x)]


def quantile(sorted_vals, p):
    i = (len(sorted_vals) - 1) * p; lo = int(i); hi = min(lo + 1, len(sorted_vals) - 1)
    return sorted_vals[lo] + (sorted_vals[hi] - sorted_vals[lo]) * Decimal(str(i - lo))

def quantile_w(pairs, p):
    """pairs = [(값, 무게)] 값 순서로 정렬됨"""
    total = sum(w for _, w in pairs); acc = Decimal(0)
    for v, w in pairs:
        acc += w
        if acc >= total * Decimal(str(p)): return v
    return pairs[-1][0]

def spread(pairs):
    """[(가격, 상자 수)] → 분포 통계"""
    pairs = sorted(pairs); vals = [v for v, _ in pairs]; w = sum(q for _, q in pairs)
    mean = sum(v * q for v, q in pairs) / w
    sd = (sum(q * (v - mean) ** 2 for v, q in pairs) / w).sqrt()
    return {"min": vals[0], "q25": quantile(vals, .25), "median": quantile(vals, .5), "q75": quantile(vals, .75), "max": vals[-1],
            "q25_w": quantile_w(pairs, .25), "median_w": quantile_w(pairs, .5), "q75_w": quantile_w(pairs, .75), "cv": sd / mean if mean else None}

def side(rows):
    """한 집단의 합계와 평균. 상자당 평균은 규격이 하나일 때만"""
    s = lambda k: sum((x[k] for x in rows if x[k] is not None), Decimal(0))
    kg = [x for x in rows if x["weight_kg"] is not None]; one = len({(x["unit"], x["unit_qty"]) for x in rows if x["qty"]}) == 1
    return {"rows": len(rows), "amount": s("amount"), "qty": s("qty"), "weight_kg": s("weight_kg"),
            "avg_per_pack": ql.avg([(x["amount"], x["qty"]) for x in rows if x["qty"] is not None]) if one else None,
            "avg_per_kg": ql.avg([(x["amount"], x["weight_kg"]) for x in kg])}

def stats(rows, ctx=None, total_amount=None, cond=None):
    p = ql.valid(rows); net, valid = side(rows), side(p); neg = sum((x["qty"] or 0) < 0 for x in rows)
    net["negative_rows"] = neg
    net["note"] = f"취소·정정으로 보이는 음수 {neg}건을 포함한 순액" if neg else "음수 행 없음"
    out = {"rows": len(rows), "trades": len(p), "net": net, "valid": valid, **{k: net[k] for k in ("amount", "qty", "weight_kg", "avg_per_pack", "avg_per_kg")}}
    packs = {(x["unit"], x["unit_qty"]) for x in p}
    if len(packs) == 1: out["pack"] = spread([(x["price"], x["qty"]) for x in p])
    elif p: out["pack_note"] = f"상자 무게 {len(packs)}종이 섞여 상자당 값을 내지 않음"
    pk = [(x["price"] / x["pack_kg"], x["qty"] * x["pack_kg"]) for x in p if x["pack_kg"]]
    if pk: out["kg"] = spread(pk)
    if total_amount: out["share"] = out["amount"] / total_amount
    out["quality"] = ql.evaluate(rows, ctx, cond)
    return out

def group(rows, by, ctx=None, cond=()):
    g = collections.defaultdict(list)
    for x in rows: g[tuple(x[k] for k in by)].append(x)
    total = sum((x["amount"] for x in rows), Decimal(0))
    out = []
    for k, v in sorted(g.items(), key=lambda t: -sum(x["amount"] for x in t[1])):
        label = [st.MARKETS.get(a, a) if f == "market" else v[0][NAME_OF[f]] if f in NAME_OF else a for f, a in zip(by, k)]
        c = ctx and {**ctx, **{n: {d: ctx[n][d] for d in {x["date"] for x in v} if d in ctx[n]} for n in ("markets", "absent")}} if "date" in by else ctx
        out.append({"key": k, "label": label, **stats(v, c, total, {*cond, *by})})
    return out

def corps(day):
    """{시장: {법인코드: [이름, 행, 금액]}}. 원본이 그대로면 저장된 것을 쓴다"""
    p = st.ROOT / "aggregates" / "origin" / "corps" / day[:4] / f"{day}.json"; old = st.read_json(p); mark = no_mark(day)
    if old and old["mark"] == mark: return old["markets"]
    out = {}
    for x in no.load(day, links=False):
        t = out.setdefault(x["market"], {}).setdefault(x["corp"], [x["corp_name"], 0, 0.0]); t[1] += 1; t[2] += float(x["amount"] or 0)
    st.write_json(p, {"mark": mark, "markets": out}); return out

def no_mark(day):
    import cancel_links
    return cancel_links.mark(day)

def trust(day):
    """처음 받은 날에도 쓰는 완전성 판단. 앞선 70일의 시장·법인 구성과 견준다 (guard.assess)"""
    shape = lambda d: {f"{m}|{v[0]}": [v[2], v[1]] for m, c in corps(d).items() for v in c.values()}
    past = {d: shape(d) for n in range(1, 71) if st.manifest_path("origin", d := (datetime.date.fromisoformat(day) - datetime.timedelta(n)).isoformat()).exists()}
    ms = st.manifest("origin", day)["markets"]; failed = [m for m in st.MARKETS if ms.get(m, {}).get("state") not in ("ok", "empty", "closed", "suspect")]
    return guard.assess(day, shape(day), past, failed, min((v["checked_at"] for v in ms.values() if v.get("checked_at")), default=None))

def load_range(days, item=None):
    """(행, 수집 상태). 자료 없는 날도 상태에 남겨 빠진 날을 숨기지 않는다."""
    rows, ctx = [], {"states": {}, "markets": {}, "absent": {}, "baseline_days": 99}
    for d in days:
        m = st.manifest("origin", d); ctx["states"][d] = st.day_state(m) if m["markets"] else "api_error"
        ctx["markets"][d] = {c: m["markets"].get(c, {}).get("state") for c in st.MARKETS}
        a = trust(d); ctx["absent"][d] = a["absent"]; ctx["baseline_days"] = min(ctx["baseline_days"], a["baseline_days"])
        rows += no.load(d, item)
    return rows, ctx


CROSS = ["market", "corp", "variety", "origin", "grade", "size", "pack", "unit", "unit_qty", "trade_type", "ship_type"]
def build(day):
    """전체 조건 집계(csv.gz)와 품목 요약(json). 언제나 원본에서 다시 만들어 통째로 바꾸므로 여러 번 돌려도 값이 늘지 않는다."""
    rows = no.load(day)
    if not rows: return None
    g = collections.defaultdict(list)
    for x in rows: g[tuple("" if x[k] is None else x[k] for k in CROSS)].append(x)
    out = io.StringIO(newline=""); w = csv.writer(out, lineterminator="\n")
    w.writerow(CROSS + ["rows", "trades", "neg_rows", "qty", "weight_kg", "amount", "min_price", "max_price"])
    for k, v in sorted(g.items(), key=lambda t: tuple(map(str, t[0]))):
        p = [x["price"] for x in ql.valid(v)]
        w.writerow([*k, len(v), len(p), sum("음수" in x["flags"] for x in v), sum(x["qty"] for x in v),
                    sum((x["weight_kg"] or 0) for x in v), sum(x["amount"] for x in v), min(p, default=""), max(p, default="")])
    base = st.ROOT / "aggregates" / "origin"
    st.write_bytes(base / "cross" / day[:4] / f"{day}.csv.gz", gzip.compress(out.getvalue().encode("utf-8"), 9, mtime=0))
    _, ctx = load_range([day], "")
    # 품목 전체에는 규격이 늘 섞이므로 품질은 상태 코드만 남긴다
    items = {r["key"][0]: {**{k: v for k, v in r.items() if k != "key"}, "quality": {k: r["quality"][k] for k in ("status", "flags")}} for r in group(rows, ["item"], ctx)}
    st.write_bytes(base / "items" / day[:4] / f"{day}.json", dumps({"date": day, "state": ctx["states"][day], "items": items}).encode("utf-8"))
    return len(g)

def dumps(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"), default=lambda d: float(round(d, 4)))

def main(argv=None):
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("--build", nargs="+"); a.add_argument("--date", dest="day"); a.add_argument("--from", dest="start"); a.add_argument("--to", dest="end")
    for k in ("item", "variety", "market", "corp", "sido", "sigungu", "origin", "grade", "size", "pack", "trade_type", "ship_type"): a.add_argument("--" + k.replace("_", "-"), dest=k)
    a.add_argument("--kg", dest="pack_kg", help="상자 무게(kg)"); a.add_argument("--by", nargs="+", choices=[k for k in FIELDS], default=[]); a.add_argument("--csv")
    o = vars(a.parse_args(argv))
    if o["build"]:
        for d in o["build"]: print(d, "조건 조합", build(d))
        return 0
    try: cond = conditions(**{k: o[k] for k in FIELDS if o.get(k)})
    except Ambiguous as e: print("조건 오류:", e); return 2
    days = [o["day"]] if o["day"] else dates_between(o["start"], o["end"])
    rows, ctx = load_range(days, next(iter(cond["item"])) if "item" in cond else None)
    rows = select(rows, cond); res = group(rows, o["by"], ctx, cond)
    if not res: print("조건에 맞는 거래 없음", {d: st.STATES[s] for d, s in ctx["states"].items()}); return 0
    n = lambda v: "" if v is None else f"{v:,.0f}"
    head = [FIELDS[k] for k in o["by"]] + ["행", "유효 거래", "순상자", "순kg", "순금액", "금액비중%", "순액 상자당", "유효 상자당", "중앙", "최저", "최고", "유효 kg당", "상태", "이유"]
    table = [r["label"] + [r["rows"], r["trades"], n(r["qty"]), n(r["weight_kg"]), n(r["amount"]), f"{r.get('share', 0) * 100:.1f}", n(r["net"]["avg_per_pack"]), n(r["valid"]["avg_per_pack"]),
             *(n(r.get("pack", {}).get(k)) for k in ("median", "min", "max")), n(r["valid"]["avg_per_kg"]), r["quality"]["status_text"], " / ".join(r["quality"]["reasons"])] for r in res]
    if o["csv"]:
        with open(o["csv"], "w", encoding="utf-8-sig", newline="") as f: csv.writer(f).writerows([head, *table])
    print(" | ".join(head)); [print(" | ".join(map(str, t))) for t in table[:40]]
    return 0

if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
