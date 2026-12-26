"""화면 계산(precise/calc.js)과 파이썬 계산(원본 행)을 실제 자료로 맞대 본다. 공개 파일을 거쳐도 값이 같은지 확인한다.
사용: python -X utf8 tests/calc_check.py [날짜 ...]     node가 있어야 한다"""
import collections, json, random, subprocess, sys
from decimal import Decimal
from pathlib import Path
R = Path(__file__).resolve().parent.parent; sys.path.insert(0, str(R / "scripts"))
import origin_store as st, normalize_origin as no, aggregate_origin as ag, price_position as pp, build_public as bp
JS = r"""const C=require(process.argv[1]),fs=require("fs"),J=JSON.parse(fs.readFileSync(0,"utf8")),ix=JSON.parse(fs.readFileSync(J.root+"/index.json","utf8")),T={};
const out=J.cases.map(c=>{const k=c.item+"/"+c.day,t=T[k]||=C.decode(JSON.parse(fs.readFileSync(`${J.root}/d/${k}.json`,"utf8")),c.day,ix.market_names),sel=C.pick([t],c.cond),s=C.stats(sel),q=C.quality(s,ix.days,c.cond,ix.market_names,c.cond.market),p=c.price?C.position(sel,c.price):null;return{s,q:q.flags,p}});console.log(JSON.stringify(out));"""
FIELD = {"variety": "s", "market": "market", "corp": "corp", "grade": "grade", "size": "size", "pack": "pack", "trade": "trade_type", "sido": "sido"}

def main(days):
    rnd = random.Random(7); cases, want = [], []
    for d in days:
        rows = no.load(d); by = collections.defaultdict(list); _, ctx = ag.load_range([d], "-")
        for x in rows: by[x["item"]].append(x)
        for item, all_rows in by.items():
            for dims in ([], ["market"], ["market", "corp", "s", "grade", "wt"], [k for k in FIELD if rnd.random() < .4]):
                x = rnd.choice(all_rows); cond, g = {}, all_rows
                for k in dims:
                    if k == "wt": f = lambda r: f'{bp.num(r["unit_qty"]) if r["unit_qty"] is not None else ""}|{r["unit"]}'; key = "wt"
                    else: name = FIELD.get(k, k); f = lambda r, name=name: r[name]; key = "variety" if k == "s" else k
                    v = f(x); g = [r for r in g if f(r) == v]; cond[key] = [v]
                r = pp.ql.valid(g); price = float(rnd.choice(r)["price"]) if r and len({(y["unit"], y["unit_qty"]) for y in r}) == 1 else None
                s = ag.stats(g, ctx, cond=set(cond)); p = pp.position(g, price, ctx, set(cond)) if price else None
                cases.append({"item": item, "day": d, "cond": cond, "price": price}); want.append((s, p))
    got = json.loads(subprocess.run(["node", "-e", JS, str(R / "precise/calc.js")], input=json.dumps({"root": str(bp.OUT), "cases": cases}), capture_output=True, text=True, encoding="utf-8", check=True).stdout)
    bad, n = [], 0
    for c, (s, p), g in zip(cases, want, got):
        j = g["s"]; k, kj = s.get("pack"), j.get("pack"); kg, kgj = s.get("kg"), j.get("kgSpread"); shift = next((x.get("avg_shift") for x in s["quality"]["dims"]["cancellation"]), None)
        pairs = [("거래", s["trades"], j["trades"]), ("상자", s["valid"]["qty"], j["qty"]), ("kg", s["valid"]["weight_kg"], j["kg"]), ("금액", s["valid"]["amount"], j["amount"]), ("상자당", s["valid"]["avg_per_pack"], j["perPack"]), ("kg당", s["valid"]["avg_per_kg"], j["perKg"]), ("순액", s["net"]["amount"], j["net"]["amount"]), ("순kg당", s["net"]["avg_per_kg"], j["net"]["perKg"])]
        for a, b in ((k, kj), (kg, kgj)):
            pairs += [("분포" + x, a and a[x], b and b[y]) for x, y in (("min", "min"), ("q25", "q25"), ("median", "median"), ("q75", "q75"), ("max", "max"), ("q25_w", "q25w"), ("median_w", "medianw"), ("q75_w", "q75w"), ("cv", "cv"))]
        if shift is not None: pairs.append(("취소변동", shift, j["shift"]))
        if p: pairs += [(f"{a}{x}", p[a][x], g["p"][b][x]) for a, b in (("by_trades", "byTrades"), ("by_boxes", "byBoxes")) for x in ("below", "same", "above")] + [("차이", p["diff"], g["p"]["diff"]), ("중앙차이", p["diff_median"], g["p"]["diffMedian"])]
        for name, a, b in pairs:
            n += 1
            if (a is None) != (b is None) or a is not None and abs(float(a) - float(b)) > max(1e-6, abs(float(a)) * 1e-9): bad.append((c["item"], c["day"], c["cond"], name, a and float(a), b))
        n += 1
        if s["quality"]["flags"] != g["q"]: bad.append((c["item"], c["day"], c["cond"], "상태", s["quality"]["flags"], g["q"]))
    print(f"조건 {len(cases):,}개, 값 {n:,}개 비교, 다른 값 {len(bad)}개"); [print("  ", b) for b in bad[:12]]
    return bool(bad)

if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8"); sys.exit(main(sys.argv[1:] or ["2026-12-23"]))
