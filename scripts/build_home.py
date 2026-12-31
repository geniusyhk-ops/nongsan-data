"""첫 화면·순위·시장·분석 화면이 읽는 precise/data/home.json을 만든다. 공개 자료(precise/data)만 읽고 API는 부르지 않는다.
사용: python scripts/build_home.py

가격 순위는 '전체 평균의 등락'이 아니라 **같은 물건끼리의 등락**이다.
- 경매 거래만 쓴다. 직전 거래일과 견준다(7일 안에 없으면 만들지 않는다).
- 시장·법인·품종·상자 무게·등급·크기·포장이 두 날에 모두 있는 묶음만 짝짓고, 두 날의 물량 합을 똑같이 무게로 준다.
- 거래량은 두 날 모두 경매가 있던 법인끼리만 견준다. 한쪽 날에 법인이 통째로 없으면 늘고 준 것처럼 보이기 때문이다.
- RULE에 못 미치는 품목은 순위에서 빼고 이유를 남긴다."""
import collections, datetime, json, re, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import origin_store as st

OUT = Path(__file__).resolve().parent.parent / "precise" / "data"
AUCTION = "경매"
KG = {"g": .001, "kg": 1, "ton(M/T)": 1000}
RULE = {"trades": 50, "amount": 20_000_000, "cover": 0.5, "corps": 2}      # 두 날 각각: 거래 건수, 금액, 짝지은 물량 비율, 법인 수
SPEC = ("market", "corp", "variety", "uq", "unit", "grade", "size", "pack")
FISH = re.compile("해면|내수면|해조|수산|건제품|동물|육류|난류|사료")        # 농산물 순위에서 따로 볼 분류

# 현황판 분류: 원천 대분류 코드(품목코드 앞 두 자리)로만 나눈다. 여기 없는 코드(종자·특용작물·화훼·가공식품·축산 등)는 '기타'
GROUPS = [("fruit", "과일", {"06", "07", "08"}), ("veg", "채소", {"09", "10", "11", "12", "13", "14"}), ("sea", "수산물", {*map(str, range(61, 90)), "93"}), ("mush", "버섯", {"17"}), ("grain", "서류·곡물", {"01", "02", "03", "04", "05"}), ("herb", "약용·인삼", {"18", "19"}), ("etc", "기타", set())]
def group_of(item): return next((k for k, _, c in GROUPS if item[:2] in c), "etc")

def cells(path, spec=SPEC):
    """{규격 묶음: [kg, 금액, 건수]}: 경매의 유효 거래 중 kg으로 바꿀 수 있는 것"""
    o = json.loads(path.read_text(encoding="utf-8")); c = o["c"]; at = lambda k, i: c[k][0][c[k][2][i] if c[k][2] else 0]; out = collections.defaultdict(lambda: [0.0, 0.0, 0])
    for i, p in enumerate(o["p"]):
        if o["k"][i] or at("trade", i) != AUCTION: continue
        f = KG.get(c["unit"][1][c["unit"][2][i] if c["unit"][2] else 0]); w = f and at("uq", i) and at("uq", i) * f
        if not w: continue
        t = out[tuple(at(k, i) if k in spec else "" for k in SPEC)]; t[0] += o["q"][i] * w; t[1] += o["a"].get(str(i), (p or 0) * o["q"][i]); t[2] += o["n"][i]
    return out

def sides(path):
    """{법인: [금액, kg, 건수, kg으로 바꿀 수 없는 건수, 시장]}: 경매의 유효 거래 전체. 금액과 건수에는 kg으로 바꿀 수 없는 거래도 들어간다"""
    o = json.loads(path.read_text(encoding="utf-8")); c = o["c"]; at = lambda k, i: c[k][0][c[k][2][i] if c[k][2] else 0]; out = {}
    for i, p in enumerate(o["p"]):
        if o["k"][i] or at("trade", i) != AUCTION: continue
        f = KG.get(c["unit"][1][c["unit"][2][i] if c["unit"][2] else 0]); w = f and at("uq", i) and at("uq", i) * f
        t = out.setdefault(at("corp", i), [0.0, 0.0, 0, 0, at("market", i)]); t[0] += o["a"].get(str(i), (p or 0) * o["q"][i]); t[1] += o["q"][i] * (w or 0); t[2] += o["n"][i]; t[3] += 0 if w else o["n"][i]
    return out

def board(items, now, before, trail=()):
    """첫 화면의 전국 현황판: 모든 분류의 경매. now·before = {품목: sides}, trail = [(날, {품목: sides})].
    합계는 기준일 전체이고 증감(chg)은 두 날 모두 경매 자료가 있는 법인끼리만 낸다. 한쪽 날에 법인이 통째로 없으면 전국 물량이 준 것처럼 보이기 때문이다"""
    corps = lambda d: {c for x in d.values() for c in x}; both = corps(now) & corps(before)
    def total(d, g, only=None):
        r = [x for i, x in d.items() if x and (not g or group_of(i) == g)]; r = [[v for c, v in x.items() if only is None or c in only] for x in r]; r = [x for x in r if x]
        return {"amount": round(sum(v[0] for x in r for v in x)), "kg": round(sum(v[1] for x in r for v in x), 1), "trades": sum(v[2] for x in r for v in x), "items": len(r), "nokg": sum(v[3] for x in r for v in x)}
    def row(g=None):
        t, a, b = total(now, g), total(before, g, both), total(now, g, both); pct = lambda k: round(b[k] / a[k] * 100 - 100, 1) if a[k] else None
        s = [sign(v["same"]) for i, v in items.items() if not v["skip"] and (not g or group_of(i) == g)]
        return {**t, "chg": {"amount": pct("amount"), "kg": pct("kg"), "trades": pct("trades"), "items": b["items"] - a["items"]} if both else None, "up": s.count(1), "down": s.count(-1), "flat": s.count(0), "none": t["items"] - len(s)}
    return {**row(), "corps": len(corps(now)), "corps_before": len(corps(before)), "both": len(both), "markets": len({v[4] for x in now.values() for v in x.values()}),
            "groups": [{"key": k, "name": n, **row(k)} for k, n, _ in GROUPS], "trail": [[d, t["amount"], t["kg"], t["trades"]] for d, x in trail for t in [total(x, None)]]}

def compare(a, b):
    """a=직전 거래일, b=기준일의 cells. 같은 규격 등락률(%)과 그 근거"""
    keys = a.keys() & b.keys(); w = {k: a[k][0] + b[k][0] for k in keys}; side = lambda d: [sum(x[i] for x in d.values()) for i in range(3)]
    (ka, aa, na), (kb, ab, nb) = side(a), side(b); before = sum(w[k] * a[k][1] / a[k][0] for k in keys); after = sum(w[k] * b[k][1] / b[k][0] for k in keys)
    both = {k[1] for k in a} & {k[1] for k in b}; (qa, ma), (qb, mb) = ([sum(x[j] for k, x in d.items() if k[1] in both) for j in (0, 1)] for d in (a, b))
    return {"price": round(ab / kb, 2) if kb else None, "before": round(aa / ka, 2) if ka else None, "raw": round((ab / kb) / (aa / ka) * 100 - 100, 2) if ka and kb and aa else None,
            "same": round(after / before * 100 - 100, 2) if before else None, "cover": round(min(sum(a[k][0] for k in keys) / ka, sum(b[k][0] for k in keys) / kb), 3) if ka and kb else 0,
            "vol": round(qb / qa * 100 - 100, 1) if qa else None, "amt": round(mb / ma * 100 - 100, 1) if ma else None, "kg": round(kb, 1), "kg_before": round(ka, 1), "amount": round(ab), "amount_before": round(aa), "trades": nb, "trades_before": na, "corps": len({k[1] for k in b}), "both": len(both)}

def why_not(r):
    """순위에 넣지 않는 이유. 없으면 None"""
    if min(r["trades"], r["trades_before"]) < RULE["trades"]: return f"거래가 적음({min(r['trades'], r['trades_before'])}건)"
    if min(r["amount"], r["amount_before"]) < RULE["amount"]: return "거래금액이 적음"
    if r["both"] < RULE["corps"]: return "두 날 모두 경매한 법인이 한 곳 이하"
    if r["cover"] < RULE["cover"]: return f"같은 규격으로 짝지은 물량이 {r['cover'] * 100:.0f}%뿐"

def pool(days):
    """여러 날의 cells를 한 덩어리로. compare의 '직전' 자리에 넣어 며칠 평균과 견준다"""
    out = {}
    for d in days:
        for k, x in d.items(): t = out.setdefault(k, [0.0, 0.0, 0]); t[0] += x[0]; t[1] += x[1]; t[2] += x[2]
    return out

FLAT = 0.05                                              # 화면이 '변동 없음'으로 적는 폭(%)과 같다
def sign(x): return 0 if x is None or abs(x) < FLAT else 1 if x > 0 else -1

def trend(c, n=7):
    """c = 한 품목의 거래일별 cells(오래된 날부터, 마지막이 기준일, 거래 없는 날은 빈 dict).
    평균 대비·최고·최저·연속·거래량을 모두 같은 규격(compare)과 같은 제외 기준(why_not)으로 낸다. 자료가 모자라면 그 칸을 만들지 않는다"""
    r, b = {}, c[-1]
    if not b: return r
    if len(c) > n:                                       # 앞선 n거래일 평균. 닷새 이상 거래가 있어야 한다
        a = c[-1 - n:-1]
        if sum(map(bool, a)) >= 5:
            x = compare(pool(a), b); r["avg"] = {"pct": x["same"], "cover": x["cover"], "n": n, "skip": why_not(x)}
            seen = [{k[1] for k in d} for d in a]
            both = [k for k in {s[1] for s in b} if sum(k in s for s in seen) >= 5]      # 평소에도 거래한 법인만. 그 법인이 거래한 날의 평균과 견준다
            now = sum(v[0] for s, v in b.items() if s[1] in both); base = sum(sum(v[0] for d in a for s, v in d.items() if s[1] == k) / sum(k in s for s in seen) for k in both)
            if base and len(both) >= RULE["corps"]: r["volavg"] = {"pct": round(now / base * 100 - 100, 1), "corps": len(both), "n": n}
    x = [y for d in c[-n:-1] if d for y in [compare(d, b)] if not why_not(y)]      # 기준일을 넣은 n거래일 가운데 견줄 수 있는 날. 큰 시장이 쉰 날은 여기서 저절로 빠진다
    if len(x) >= 4: g = {sign(y["same"]) for y in x}; r["peak"] = {"n": n, "days": len(x), "hit": "high" if g == {1} else "low" if g == {-1} else None, "gap": min((y["same"] for y in x), key=abs)}
    run = 0; r["runopen"] = False
    for a, d in zip(c[-2::-1], c[:0:-1]):                # 기준일부터 거꾸로 이어진 오름·내림. 견줄 수 없는 날에서 멈추면 더 이어졌을 수 있다(runopen)
        x = compare(a, d) if a and d else None
        if not x or why_not(x): r["runopen"] = bool(run); break
        g = sign(x["same"])
        if not g or run * g < 0: break
        run += g
    else: r["runopen"] = bool(run)
    r["run"] = run; return r

def market_rows(now, before):
    """시장마다: 농산물 경매의 금액·물량·품목·법인 수, 직전 거래일과 같은 규격 가격, 두 날 모두 연 법인의 물량. now·before = {품목: cells}"""
    def side(data):
        g = collections.defaultdict(dict)
        for i, c in data.items():
            for k, x in c.items(): g[k[0]][k + (i,)] = x
        return g
    a, b, out = side(before), side(now), {}
    for m, c in b.items():
        x = compare(a.get(m, {}), c); top = collections.Counter()
        for k, v in c.items(): top[k[-1]] += v[1]
        few = min(x["trades"], x["trades_before"]) < RULE["trades"] or x["cover"] < RULE["cover"]      # 법인이 하나뿐인 시장이 많아 법인 수는 보지 않는다
        out[m] = {"amount": x["amount"], "kg": x["kg"], "trades": x["trades"], "items": len(top), "corps": x["corps"], "both": x["both"], "same": None if few else x["same"], "cover": x["cover"], "vol": x["vol"], "top": [i for i, _ in top.most_common(3)]}
    return out

def summary(items, now, before, markets):
    """전국 한 줄 요약(농산물 경매만). 오름·내림은 순위에 넣는 품목만 세고 나머지는 '비교 어려움'으로 센다"""
    farm = [v for v in items.values() if not v["fish"]]; ok = [sign(v["same"]) for v in farm if not v["skip"]]; tag = lambda d: {k + (i,): x for i, c in d.items() for k, x in c.items()}; x = compare(tag(before), tag(now))
    return {"amount": x["amount"], "kg": x["kg"], "trades": x["trades"], "vol": x["vol"], "both": x["both"], "corps": x["corps"], "items": len(farm), "markets": len(markets), "up": ok.count(1), "down": ok.count(-1), "flat": ok.count(0), "none": len(farm) - len(ok)}

def build(out=OUT, spec=SPEC):
    """spec을 줄이면(당일 자료: 등급·크기 없음) 두 날 모두 그 칸을 빼고 견준다. 이때 출하일지용 codes.json은 만들지 않는다"""
    ix = json.loads((out / "index.json").read_text(encoding="utf-8")); files = lambda d: {i: out / "d" / i / f"{d}.json" for i, v in ix["items"].items() if d in v["days"] and (out / "d" / i / f"{d}.json").exists()}
    open_days = [d for d in sorted(ix["days"]) if files(d)]; day = open_days[-1]; chain = [day]
    for d in reversed(open_days[:-1]):                   # 이어진 최근 거래일 8일까지. 사이에 수집하지 않은 날이 있으면 멈춘다
        gap = datetime.date.fromisoformat(chain[0]).toordinal() - datetime.date.fromisoformat(d).toordinal()
        if len(chain) == 8 or any((datetime.date.fromisoformat(d) + datetime.timedelta(k)).isoformat() not in ix["days"] for k in range(1, gap)): break
        chain.insert(0, d)
    data = {d: {i: cells(p, spec) for i, p in files(d).items()} for d in chain}; items, by, corps = {}, [], {}
    farm = lambda d: {i: c for i, c in data[d].items() if c and not FISH.search(ix["items"][i]["cat"])}
    for i in data[day]:
        b = data[day][i]; series = [round(sum(x[1] for x in c.values()) / sum(x[0] for x in c.values()), 1) if (c := data[d].get(i)) else None for d in chain]
        r = compare(data[chain[-2]].get(i, {}) if len(chain) > 1 else {}, b)          # 앞날이 없어도 오늘 값은 남긴다
        if not b: continue
        steps = [compare(data[x].get(i, {}), data[y].get(i, {})) for x, y in zip(chain, chain[1:])]; moves = [s["same"] for s in steps if s["same"] is not None and not why_not(s)]
        r["swing"] = round(sum(map(abs, moves)) / len(moves), 2) if len(moves) >= 4 else None; r["swing_n"] = len(moves); r["skip"] = why_not(r) if r["before"] else "직전 거래일에 경매 없음" if len(chain) > 1 else "직전 거래일 자료 없음"; r["days"] = series; r["amts"] = [round(sum(x[1] for x in data[d].get(i, {}).values())) or None for d in chain]
        v = ix["items"][i]; items[i] = {"name": v["name"], "cat": v["cat"], "fish": bool(FISH.search(v["cat"])), "group": group_of(i), **r, "trend": trend([data[d].get(i, {}) for d in chain])}
        g = collections.defaultdict(lambda: [0.0, 0.0, 0])
        for k, x in b.items(): t = g[k[:2]]; t[0] += x[0]; t[1] += x[1]; t[2] += x[2]
        before = collections.defaultdict(dict); now = collections.defaultdict(dict)
        for k, x in b.items(): now[k[:2]][k] = x
        for k, x in data[chain[-2]].get(i, {}).items() if len(chain) > 1 else (): before[k[:2]][k] = x
        for k, (kg, a, n) in sorted(g.items()): c = compare(before.get(k, {}), now[k]); by.append([i, k[1], round(kg, 1), round(a), n, c["same"] if min(n, c["trades_before"]) >= 10 and c["cover"] >= RULE["cover"] else None])
    for d in reversed(open_days[-20:]):                  # 최근 20거래일에 나온 법인 (검색용)
        for p in files(d).values():
            c = json.loads(p.read_text(encoding="utf-8"))["c"]; m, k = c["market"], c["corp"]
            for x in range(max(len(m[2] or [0]), len(k[2] or [0]))): j = k[2][x] if k[2] else 0; corps.setdefault(k[0][j], [k[1][j], m[0][m[2][x] if m[2] else 0], d])
    areas = collections.Counter()                        # 이어진 거래일에 나온 산지 시군구 (검색용)
    for d in chain:
        for p in files(d).values():
            o = json.loads(p.read_text(encoding="utf-8")); s, g = o["c"]["sido"], o["c"]["gu"]
            for x, n in enumerate(o["n"]):
                k = (s[0][s[2][x] if s[2] else 0], g[0][g[2][x] if g[2] else 0])
                if all(k): areas["|".join(k)] += n
    now, before = farm(day), farm(chain[-2]) if len(chain) > 1 else {}; markets = market_rows(now, before)
    all_sides = {d: {i: sides(p) for i, p in files(d).items()} for d in chain}
    home = {"board": board(items, all_sides[day], all_sides[chain[-2]] if len(chain) > 1 else {}, all_sides.items()), "sum": summary(items, now, before, markets), "markets": markets, "built": ix["built"], "day": day, "prev": chain[-2] if len(chain) > 1 else None, "chain": chain, "rule": RULE, "trade": AUCTION, "items": items, "by": by, "corps": corps, "areas": [k for k, n in areas.most_common() if n >= 5]}
    st.write_bytes(out / "home.json", json.dumps(home, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
    if spec == SPEC: codes(out, corps)
    return home

def codes(out, corps):
    """출하일지 입력 칸의 보기: 품목마다 실제로 거래된 등급·크기·포장·무게를 많이 나온 순으로. 이름이 없는 값('.')은 넣지 않는다. precise/data/codes.json"""
    items = {}
    for d in sorted((out / "d").iterdir()):
        n = {k: collections.Counter() for k in ("grade", "size", "pack", "wt")}
        for p in sorted(d.glob("*.json"))[-12:]:
            raw = json.loads(p.read_text(encoding="utf-8")); c, size = raw["c"], raw["n"]
            for k in ("grade", "size", "pack"):
                names, ix = c[k][1] or c[k][0], c[k][2]
                for i, x in enumerate(size): n[k][names[ix[i] if ix else 0]] += x
            (q, _, qi), (_, un, ui) = c["uq"], c["unit"]
            for i, x in enumerate(size):
                u, w = un[ui[i] if ui else 0], float(q[qi[i] if qi else 0] or 0)
                if u in ("kg", "g") and w: n["wt"][round(w / (1000 if u == "g" else 1), 4)] += x
        items[d.name] = {k: [x for x, _ in v.most_common(24) if x not in (".", "-", "", None)] for k, v in n.items()}
    st.write_bytes(out / "codes.json", json.dumps({"items": items, "corps": {k: v[:2] for k, v in corps.items()}}, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))

if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8"); h = build(); ok = {k: v for k, v in h["items"].items() if not v["skip"] and not v["fish"]}
    print(h["day"], "직전", h["prev"], "이어진 날", len(h["chain"]), "품목", len(h["items"]), "순위 대상(농산물)", len(ok), "법인", len(h["corps"]), "크기KB", (OUT / "home.json").stat().st_size // 1000)
    for t, k, s in (("상승", "same", -1), ("하락", "same", 1), ("거래량 증가", "vol", -1), ("거래량 감소", "vol", 1), ("변동 큼", "swing", -1)): print(t, [(v["name"], v[k], "전체평균", v["raw"], v["cover"], v["trades"]) for v in sorted((v for v in ok.values() if v[k] is not None), key=lambda v: s * v[k])[:5]])
    print("빠진 품목 중 전체 평균 변화가 큰 것", [(v["name"], v["raw"], v["skip"]) for v in sorted((v for v in h["items"].values() if v["skip"] and v["raw"]), key=lambda v: -abs(v["raw"]))[:6]])
