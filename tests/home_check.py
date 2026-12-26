"""home.json의 새 통계(전국 요약, 시장별, 7거래일 평균 대비, 최고·최저, 연속, 거래량)를 독립으로 다시 계산해 견준다.
사용: python -X utf8 tests/home_check.py [원본 폴더의 날짜별 합계도 보려면 --raw]
build_home.py의 함수는 쓰지 않는다. 공개 파일을 줄로 풀어 분수(Fraction)로 더하고, 등락도 다른 식(규격별 가격 차이의 가중합)으로 낸다."""
import collections, gzip, json, os, sys
from fractions import Fraction as F
from pathlib import Path
R = Path(os.environ.get("NONGSAN_PUBLIC") or Path(__file__).resolve().parent.parent / "precise/data"); J = lambda p: json.loads(p.read_text(encoding="utf-8"), parse_float=F); H = J(R / "home.json"); IX = J(R / "index.json"); W = {"kg": F(1), "g": F(1, 1000), "ton(M/T)": F(1000)}
bad, n = [], 0
def same(name, got, want, tol):
    global n; n += 1
    if (got is None) != (want is None) or (got is not None and abs(F(got) - F(want)) > F(str(tol))): bad.append((name, got if got is None else float(got), want if want is None else float(want)))

def rows(item, day):
    p = R / "d" / item / f"{day}.json"
    if not p.exists(): return []
    x = J(p); c = x["c"]; out = []
    val = lambda k, i, names=False: (c[k][1] if names and c[k][1] else c[k][0])[c[k][2][i] if c[k][2] else 0]
    for i in range(len(x["p"])):
        if x["k"][i] == 0 and val("trade", i) == "경매":
            w = F(val("uq", i) or 0) * W.get(val("unit", i, True), 0)
            if w: q = F(x["q"][i]); out.append((tuple(val(k, i) for k in ("market", "corp", "variety", "uq", "unit", "grade", "size", "pack")), q * w, F(x["a"][str(i)]) if str(i) in x["a"] else F(x["p"][i] or 0) * q, x["n"][i]))
    return out
data = {d: {i: rows(i, d) for i in H["items"]} for d in H["chain"]}

def agg(L):
    g = {}
    for k, w, a, m in L: t = g.setdefault(k, [F(0), F(0), 0]); t[0] += w; t[1] += a; t[2] += m
    return g
def move(A, B):
    """(같은 규격 등락률 %, 물량 비율, 순위에 넣을 수 있는가). 분자 = Σ 두 날 물량합×(뒤 가격−앞 가격)"""
    a, b = agg(A), agg(B)
    if not a or not b: return None, None, False
    k = [x for x in a if x in b]; up = sum((a[x][0] + b[x][0]) * (b[x][1] / b[x][0] - a[x][1] / a[x][0]) for x in k); base = sum((a[x][0] + b[x][0]) * a[x][1] / a[x][0] for x in k); s = lambda g, i: sum(v[i] for v in g.values())
    cover = min(sum(a[x][0] for x in k) / s(a, 0), sum(b[x][0] for x in k) / s(b, 0)); corps = {x[1] for x in a} & {x[1] for x in b}
    return (up / base * 100 if base else None), cover, min(s(a, 2), s(b, 2)) >= 50 and min(round(s(a, 1)), round(s(b, 1))) >= 20_000_000 and len(corps) >= 2 and round(float(cover), 3) >= 0.5
sg = lambda x: 0 if abs(round(float(x), 2)) < 0.05 else 1 if x > 0 else -1

chain, day, prev = H["chain"], H["day"], H["prev"]; cnt = collections.Counter(); farm = [i for i, v in H["items"].items() if not v["fish"]]
for i, v in H["items"].items():
    L = [data[d][i] for d in chain]; b = L[-1]; T = v["trend"]; m, cover, ok = move(L[-2], b)
    if L[-2]: same(i + " 등락", v["same"], m, .006)
    if not v["fish"]: cnt["none" if v["skip"] else {1: "up", -1: "down", 0: "flat"}[sg(m)]] += 1
    if bool(v["skip"]) == ok: bad.append((i, "제외 판정", v["skip"], ok))
    if "avg" in T: x = move([r for d in L[:-1] for r in d], b); same(i + " 평균 대비", T["avg"]["pct"], x[0], .006); same(i + " 평균 제외", int(not T["avg"]["skip"]), int(x[2]), 0)
    elif sum(map(bool, L[:-1])) >= 5 and len(L) == 8: bad.append((i, "평균 대비가 없음"))
    x = [y[0] for d in L[1:-1] for y in [move(d, b)] if y[2]]
    if len(x) >= 4: want = "high" if all(sg(y) == 1 for y in x) else "low" if all(sg(y) == -1 for y in x) else None; same(i + " 최고최저", int(T["peak"]["hit"] == want), 1, 0); same(i + " 견준 날", T["peak"]["days"], len(x), 0)
    elif "peak" in T: bad.append((i, "최고최저를 만들면 안 됨"))
    run = 0
    for a, d in reversed(list(zip(L, L[1:]))):
        y = move(a, d)
        if not y[2] or not sg(y[0]) or run * sg(y[0]) < 0: break
        run += sg(y[0])
    same(i + " 연속", T["run"], run, 0)
    if "volavg" in T:
        by = [collections.Counter() for _ in L]
        for c, d in zip(by, L):
            for k, w, *_ in d: c[k[1]] += w
        use = [k for k in by[-1] if sum(k in c for c in by[:-1]) >= 5]; base = sum(sum(c[k] for c in by[:-1]) / sum(k in c for c in by[:-1]) for k in use); same(i + " 평소 거래량", T["volavg"]["pct"], sum(by[-1][k] for k in use) / base * 100 - 100, .06); same(i + " 평소 법인", T["volavg"]["corps"], len(use), 0)
now = [(i, *r) for i in farm for r in data[day][i]]; s = H["sum"]
for name, want in {"amount": sum(r[3] for r in now), "kg": sum(r[2] for r in now), "trades": sum(r[4] for r in now), "corps": len({r[1][1] for r in now}), "items": len({r[0] for r in now}), "markets": len({r[1][0] for r in now}), **{k: cnt[k] for k in ("up", "down", "flat", "none")}}.items(): same("전국 " + name, s[name], want, .6)
import re; gone = {i: rows(i, prev) for i, v in IX["items"].items() if i not in H["items"] and prev in v["days"] and not re.search("해면|내수면|해조|수산|건제품|동물|육류|난류|사료", v["cat"])}      # 기준일에는 없고 앞날에만 거래된 품목도 그 법인의 앞날 물량이다
data[prev].update(gone)
for m, v in H["markets"].items():
    A, B = ([((*r[0], i), *r[1:]) for i in farm_ for r in data[d][i] if r[0][0] == m] for d, farm_ in ((prev, farm + list(gone)), (day, farm))); same(m + " 금액", v["amount"], sum(r[2] for r in B), .6); same(m + " 물량", v["kg"], sum(r[1] for r in B), .06)
    if v["same"] is not None: same(m + " 가격", v["same"], move(A, B)[0], .006)
    co = {r[0][1] for r in A} & {r[0][1] for r in B}
    if co: same(m + " 거래량", v["vol"], sum(r[1] for r in B if r[0][1] in co) / sum(r[1] for r in A if r[0][1] in co) * 100 - 100, .06)
print(f"{day}: 품목 {len(H['items'])}개, 시장 {len(H['markets'])}곳, 견준 값 {n}개, 다른 값 {len(bad)}개"); [print("  다름", x) for x in bad[:20]]
if "--raw" in sys.argv:      # 원천 줄에서 농산물 경매금액을 다시 더한다. 취소 줄(음수)은 그대로 더해 서로 지운다
    fish = {tuple(i.split("-")) for i in IX["items"] if i not in farm and i in H["items"]}; tot = kg = 0; root = Path(os.environ.get("NONGSAN_STORAGE") or Path.home() / "nongsan-storage") / "raw/origin" / day[:4] / day[5:7] / day[8:]; good = {tuple(i.split("-")) for i in farm}
    for f in sorted(root.glob("*.jsonl.gz")):
        for line in gzip.open(f, "rt", encoding="utf-8"):
            r = json.loads(line)
            if (r["gds_lclsf_cd"], r["gds_mclsf_cd"]) in good and (r["trd_se"] or "").strip() == "경매" and (u := W.get((r["unit_nm"] or "").strip().lower())): q = F(str(r["qty"] or 0)); tot += F(str(r["scsbd_prc"] or 0)) * q; kg += q * u * F(str(r["unit_qty"] or 0))
    print(f"원천 단가×수량 합 {float(tot):,.0f}원 / 화면 {float(s['amount']):,.0f}원 ({float(s['amount'] / tot * 100 - 100):+.3f}%), 원천 {float(kg):,.0f}kg / 화면 {float(s['kg']):,.0f}kg ({float(s['kg'] / kg * 100 - 100):+.3f}%)")
sys.exit(bool(bad))
