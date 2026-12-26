"""4단계 계산 검산: 원본 행(raw)을 파이썬으로 따로 계산해 화면 계산(calc.js + 공개 파일)과 견준다.
  - 거래 방식 733건+1건 확인, 전국·시장별 거래 방식 조사표
  - 10·90백분위, 최빈가격, 최다물량가격, 최고·최저의 건수와 물량
  - 같은 규격끼리의 등락(calc.js matched)과 첫 화면 자료(home.json)
사용: python -X utf8 tests/phase4_check.py [조사표.csv]      node가 있어야 한다"""
import collections, csv, json, random, subprocess, sys
from fractions import Fraction as F
from pathlib import Path
R = Path(__file__).resolve().parent.parent; sys.path.insert(0, str(R / "scripts"))
import origin_store as st, normalize_origin as no, aggregate_origin as ag, build_public as bp, price_position as pp
JS = r"""const C=require(process.argv[1]),fs=require("fs"),J=JSON.parse(fs.readFileSync(0,"utf8")),ix=JSON.parse(fs.readFileSync(J.root+"/index.json","utf8")),T={};
const tab=(i,d)=>{const k=i+"/"+d;return T[k]||=C.decode(JSON.parse(fs.readFileSync(`${J.root}/d/${k}.json`,"utf8")),d,ix.market_names)};
console.log(JSON.stringify(J.cases.map(c=>{const sel=C.pick([tab(c.item,c.day)],c.cond),s=C.stats(sel),d=C.dist(sel,false);return{s,d:d&&{t:d.byTrades,q:d.byQty,l:d.low,h:d.high},m:c.prev?C.matched(C.pick([tab(c.item,c.prev)],c.cond),sel):null}})));"""

def rank(values, p):
    """정렬한 값의 백분위(사이를 직선으로 잇는 흔한 정의)"""
    i = (len(values) - 1) * F(p).limit_denominator(100); k = int(i); return values[k] + (values[min(k + 1, len(values) - 1)] - values[k]) * (i - k)

def main(path=None):
    days = [d for d in sorted(p.stem for p in (st.ROOT / "metadata/origin").glob("*.json")) if (st.manifest("origin", d)["markets"])]
    load = lambda d: pp.ql.valid((ag.load_range([d], "-"), no.load(d))[1])
    bad, n, cases, want = [], 0, [], []; rnd = random.Random(11); wt = lambda r: f'{bp.num(r["unit_qty"]) if r["unit_qty"] is not None else ""}|{r["unit"]}'
    KG = {"kg": F(1), "g": F(1, 1000)}
    def add(day, item, cond, rows, before=None, prev=None):
        p = sorted(F(r["price"]) for r in rows); t, q = collections.Counter(), collections.Counter()
        for r in rows: t[F(r["price"])] += 1; q[F(r["price"])] += F(r["qty"])
        top = lambda c: ([float(k) for k in sorted(c) if c[k] == max(c.values())], float(max(c.values()))); w = {"trades": len(rows), "avg": float(sum(F(r["amount"]) for r in rows) / sum(F(r["qty"]) for r in rows)), "q10": float(rank(p, .1)), "q90": float(rank(p, .9)), "t": top(t), "q": top(q), "low": (float(p[0]), t[p[0]], float(q[p[0]])), "high": (float(p[-1]), t[p[-1]], float(q[p[-1]]))}
        if before is not None:
            key = lambda r: (r["market"], r["corp"], r["s"], wt(r), r["grade"], r["size"], r["pack"], r["trade_type"]); g = [collections.defaultdict(lambda: [F(0), F(0)]) for _ in "ab"]
            for m, rs in zip(g, (before, rows)):
                for r in rs: m[key(r)][0] += F(r["weight_kg"]); m[key(r)][1] += F(r["amount"])
            k = g[0].keys() & g[1].keys(); W = {x: g[0][x][0] + g[1][x][0] for x in k}; w["m"] = (float(sum(W[x] * g[1][x][1] / g[1][x][0] for x in k) / sum(W[x] * g[0][x][1] / g[0][x][0] for x in k) * 100 - 100), float(min(sum(m[x][0] for x in k) / sum(v[0] for v in m.values()) for m in g))) if k else None
        cases.append({"day": day, "item": item, "cond": cond, "prev": prev}); want.append(w)

    # 1. 지시서의 사례: 2026-12-23 설향·서울가락·중앙청과·2kg·특·상자
    D, PV = "2026-12-23", "2026-12-22"; today, prev = load(D), load(PV); base = {"variety": ["13"], "market": ["110001"], "corp": ["11000103"], "wt": ["2|12"], "grade": ["11"], "pack": ["101"]}
    f = lambda rows, **k: [r for r in rows if r["item"] == "08-04" and all(r[a] == b for a, b in {"s": "13", "market": "110001", "corp": "11000103", "grade": "11", "pack": "101", **k}.items()) and wt(r) == "2|12"]
    one = f(today); by = collections.defaultdict(list)
    for r in one: by[r["trade_type"]].append(r)
    avg = lambda rs: float(sum(F(r["amount"]) for r in rs) / sum(F(r["qty"]) for r in rs))
    print("사례", {k: (len(v), float(sum(r["qty"] for r in v)), round(avg(v), 2)) for k, v in by.items()}, "전체", len(one), round(avg(one), 2)); assert len(by["경매"]) == 733 and round(avg(by["경매"]), 2) == 45067.27 and round(avg(one), 2) == 45063.54
    add(D, "08-04", base, one, f(prev), PV)
    for k, v in by.items(): add(D, "08-04", {**base, "trade": [k]}, v, [r for r in f(prev) if r["trade_type"] == k] or None, PV if [r for r in f(prev) if r["trade_type"] == k] else None)
    # 2. 무작위 조건
    groups, old = collections.defaultdict(list), collections.defaultdict(list); K = lambda r: (r["item"], r["s"], r["market"], wt(r), r["trade_type"])
    for r in today: groups[K(r)].append(r)
    for r in prev: old[K(r)].append(r)
    pick = [k for k in groups if groups[k][0]["unit"] in ("12",) or groups[k][0].get("weight_kg")]; rnd.shuffle(pick)
    for k in pick[:800]:
        a, b = groups[k], old.get(k); ok = b and all(r.get("weight_kg") for r in a + b); add(D, k[0], {"variety": [k[1]], "market": [k[2]], "wt": [k[3]], "trade": [k[4]]}, a, b if ok else None, PV if ok else None)
    got = json.loads(subprocess.run(["node", "-e", JS, str(R / "precise/calc.js")], input=json.dumps({"root": str(bp.OUT), "cases": cases}), capture_output=True, text=True, encoding="utf-8", check=True).stdout)
    near = lambda a, b: abs(a - b) <= max(1e-6, abs(a) * 1e-9)
    for c, w, g in zip(cases, want, got):
        s, d = g["s"], g["d"]; pairs = [("건수", w["trades"], s["trades"]), ("평균", w["avg"], s["perPack"]), ("q10", w["q10"], s["pack"]["q10"]), ("q90", w["q90"], s["pack"]["q90"]), ("최빈건수", w["t"][1], d["t"]["value"]), ("최다물량", w["q"][1], d["q"]["value"])]
        pairs += [(f"{a}{i}", w[a][i], d[a[0]][x]) for a in ("low", "high") for i, x in enumerate(("price", "trades", "qty"))]
        for a, b in (("t", "t"), ("q", "q")): n += 1; (len(w[a][0]) != len(d[b]["prices"]) or not all(map(near, w[a][0], d[b]["prices"]))) and bad.append((c, a, w[a], d[b]))
        if w.get("m"): pairs += [("같은 규격 등락", w["m"][0], g["m"]["pct"]), ("짝지은 비율", w["m"][1], g["m"]["cover"])]
        for name, a, b in pairs: n += 1; b is None or not near(a, b) and bad.append((c, name, a, b)); b is None and bad.append((c, name, a, b))
    # 3. 첫 화면 자료: 품목마다 원본에서 다시 계산
    home = st.read_json(bp.OUT / "home.json"); A, B = (collections.defaultdict(list) for _ in "ab")
    for m, d in ((A, home["prev"]), (B, home["day"])):
        for r in load(d):
            if r["trade_type"] == "경매" and r.get("weight_kg"): m[r["item"]].append(r)
    if set(B) != set(home["items"]): bad.append(("home 품목", sorted(set(B) ^ set(home["items"]))[:5]))
    for i, v in home["items"].items():
        b = B[i]; kg, am = sum(F(r["weight_kg"]) for r in b), sum(F(r["amount"]) for r in b); n += 3
        if len(b) != v["trades"] or abs(float(am) - v["amount"]) > 1 or abs(float(am / kg) - v["price"]) > 0.0051: bad.append(("home", v["name"], len(b), v["trades"], float(am), v["amount"], float(am / kg), v["price"]))
        g = [collections.defaultdict(lambda: [F(0), F(0)]) for _ in "ab"]
        for m, rs in zip(g, (A[i], b)):
            for r in rs: x = m[(r["market"], r["corp"], r["s"], wt(r), r["grade"], r["size"], r["pack"])]; x[0] += F(r["weight_kg"]); x[1] += F(r["amount"])
        k = g[0].keys() & g[1].keys(); n += 1; W = {x: g[0][x][0] + g[1][x][0] for x in k}; q = float(sum(W[x] * g[1][x][1] / g[1][x][0] for x in k) / sum(W[x] * g[0][x][1] / g[0][x][0] for x in k) * 100 - 100) if k else None
        if (q is None) != (v["same"] is None) or q is not None and abs(q - v["same"]) > 0.0051: bad.append(("home 등락", v["name"], q, v["same"]))
    print(f"조건 {len(cases)}개와 품목 {len(home['items'])}개, 값 {n:,}개 비교, 다른 값 {len(bad)}개"); [print("  ", x) for x in bad[:10]]
    if path:
        t = collections.defaultdict(lambda: [0, F(0)])
        for d in days:
            for r in load(d): x = t[(r["market"], r["trade_type"])]; x[0] += 1; x[1] += F(r["amount"])
        tot = collections.defaultdict(lambda: [0, F(0)])
        for (m, k), v in t.items(): tot[m][0] += v[0]; tot[m][1] += v[1]; x = tot["전국" + k]; x[0] += v[0]; x[1] += v[1]; tot["전국"][0] += v[0]; tot["전국"][1] += v[1]
        rows = [["전국", k[2:], v[0], v[0] / tot["전국"][0], v[1], v[1] / tot["전국"][1]] for k, v in tot.items() if k.startswith("전국") and k != "전국"] + [[st.MARKETS[m], k, v[0], v[0] / tot[m][0], v[1], v[1] / tot[m][1]] for (m, k), v in sorted(t.items())]
        with open(path, "w", encoding="utf-8-sig", newline="") as o: w = csv.writer(o); w.writerow([f"시장({len(days)}일)", "거래 방식", "유효 거래 건수", "건수 비중(%)", "거래금액(원)", "금액 비중(%)"]); w.writerows([a, b, c, round(float(e) * 100, 2), round(float(x)), round(float(y) * 100, 2)] for a, b, c, e, x, y in rows)
        print("조사표", path, len(rows), "줄")
    return bool(bad)

if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8"); sys.exit(main(*sys.argv[1:2]))
