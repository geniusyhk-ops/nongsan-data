"""전국 가격평가의 독립 검산. 화면 계산(rate.js·calc.js)은 결과 JSON만 받고, 값은 원천 거래 줄에서 파이썬으로 다시 센다.
사용: python -X utf8 tests/rate_check.py 결과.json [--public]
  기본: ~/nongsan-storage/raw/origin 의 모든 시장 원본.  --public: 원본이 없는 곳에서 공개 파일의 묶음(건수 n)을 직접 풀어 센다.
결과.json 은 node tests/rate_dump.cjs 가 만든다."""
import collections, datetime, gzip, json, os, statistics, sys
from fractions import Fraction as F
from pathlib import Path
R = Path(__file__).resolve().parent.parent; J = json.load(open(sys.argv[1], encoding="utf-8")); day, item = J["day"], J["item"]; public = "--public" in sys.argv

sys.path.insert(0, str(R / "scripts")); NAMES = json.load(open(R / "precise/data/index.json", encoding="utf-8"))["items"][item]["vars"]
def ident(r, sign): return tuple(str(r[k]) for k in ("whsl_mrkt_cd" if "whsl_mrkt_cd" in r else "corp_cd", "corp_cd", "gds_sclsf_cd", "plor_cd", "grd_cd", "sz_cd", "pkg_cd", "unit_cd", "unit_qty")) + (F(str(r["scsbd_prc"] or 0)), sign * F(str(r["qty"] or 0)))
def lines(d):
    root = Path(os.environ.get("NONGSAN_STORAGE") or Path.home() / "nongsan-storage") / "raw/origin" / d[:4] / d[5:7] / d[8:]; a, b = item.split("-")
    for f in sorted(root.glob("*.jsonl.gz")):
        for line in gzip.open(f, "rt", encoding="utf-8", newline="\n"):
            r = json.loads(line)
            if r["gds_lclsf_cd"] == a and r["gds_mclsf_cd"] == b: yield f.name.split(".")[0], r

def variety(r):          # 품종 규칙은 공개 자료와 같은 함수를 쓴다(규칙이 맞는지는 test_origin의 Varieties가 본다). 값은 원본에서 따로 센다
    import normalize_origin as no
    return no.sort_variety(item, r["gds_sclsf_cd"], r["gds_sclsf_nm"], r["corp_gds_vrty_nm"], NAMES)[1]
def from_raw():
    for m, r in lines(day):
        u = (r["unit_nm"] or "").strip().lower(); kg = F(str(r["unit_qty"] or 0)) * (1 if u == "kg" else F(1, 1000) if u == "g" else 0)
        yield dict(market=m, corp=str(r["corp_cd"]), variety=variety(r), grade=(r["grd_nm"] or "").strip(), kg=kg, trade=(r["trd_se"] or "").strip(), area=area(r["plor_nm"] or ""), p=F(str(r["scsbd_prc"] or 0)), q=F(str(r["qty"] or 0)), n=1, a=F(str(r["totprc"] or 0)), id=ident(r, 1))

def from_public():
    x = json.load(open(R / f"precise/data/d/{item}/{day}.json", encoding="utf-8")); c = x["c"]
    def col(k, name):
        v, names, ix = c[k]; L = names if name and names else v; return lambda i: L[ix[i] if ix else 0]
    g = {k: col(k, n) for k, n in dict(market=0, corp=0, variety=1, grade=1, unit=1, uq=0, trade=1, sido=0, gu=0).items()}
    for i in range(len(x["p"])):
        if x["k"][i] != 0: continue
        u = str(g["unit"](i)).lower(); yield dict(market=str(g["market"](i)), corp=str(g["corp"](i)), variety=g["variety"](i), grade=g["grade"](i), kg=F(str(g["uq"](i) or 0)) * (1 if u == "kg" else F(1, 1000) if u == "g" else 0), trade=g["trade"](i), area=f'{g["sido"](i)} {g["gu"](i)}'.strip(), p=F(str(x["p"][i])), q=F(str(x["q"][i])), n=x["n"][i], a=F(str(x["a"][str(i)])) if str(i) in x["a"] else F(str(x["p"][i])) * F(str(x["q"][i])))

LONG = {"충남": "충청남도", "충북": "충청북도", "경남": "경상남도", "경북": "경상북도", "강원": "강원특별자치도", "강원도": "강원특별자치도", "전북": "전북특별자치도", "전라북도": "전북특별자치도", "전남": "전남광주통합특별시", "전라남도": "전남광주통합특별시", "광주": "전남광주통합특별시", "광주광역시": "전남광주통합특별시", "경기": "경기도", "제주": "제주특별자치도", "제주도": "제주특별자치도"}
def area(t): w = t.split(); return " ".join([LONG.get(w[0], w[0])] + w[1:2]) if w else ""
rows = list(from_public() if public else from_raw()); bad = []; checked = 0
if not public:
    # 취소: 원천에 원거래 번호가 없어 조건·단가·수량이 똑같은 줄을 짝으로 본다. 정의는 문서와 같게(같은 날 먼저, 없으면 그 법인의 바로 앞 거래일) 두고
    # 정규화·취소 연결 코드는 쓰지 않는다. 두 거래일 이상 뒤의 취소는 우연과 구별되지 않아 짝짓지 않으므로, 그런 줄이 있으면 다르게 나올 수 있다.
    if not rows: sys.exit("원본이 없습니다. --public을 쓰세요")
    gone = collections.Counter(ident(r, -1) for _, r in lines(day) if F(str(r["qty"] or 0)) < 0); D = datetime.date.fromisoformat(day); seen = set()
    for i in range(1, 8):
        later = [r for _, r in lines((D + datetime.timedelta(i)).isoformat())]; own = collections.Counter(ident(r, 1) for r in later if F(str(r["qty"] or 0)) > 0)
        for r in later:
            k = ident(r, -1)
            if F(str(r["qty"] or 0)) >= 0 or r["corp_cd"] in seen: continue
            if own[k] > 0: own[k] -= 1
            else: gone[k] += 1
        seen |= {r["corp_cd"] for r in later}
    keep, out = [], []
    for r in rows:
        if r["q"] > 0 and gone[r["id"]] > 0: gone[r["id"]] -= 1; out.append(r)
        else: keep.append(r)
    print(f"원본 {len(rows)}줄, 취소와 짝지어 뺀 줄 {len(out)}개", [int(r["q"]) for r in out]); rows = keep
rows = [r for r in rows if r["q"] > 0 and r["p"] > 0]
def pct(v, p): i = (len(v) - 1) * F(p).limit_denominator(100); k = int(i); return v[k] + (v[min(k + 1, len(v) - 1)] - v[k]) * (i - k)
def near(name, a, b, tol=1e-6):
    global checked; checked += 1
    if a is None or abs(float(a) - float(b)) > tol * max(1, abs(float(b))): bad.append((name, a, float(b)))
def truth(cond, s):
    L = [r for r in rows if all(f(r) for f in cond)]; v = sorted(r["p"] for r in L for _ in range(r["n"])); return L, v
S = J["ship"]
where = {"nat": lambda r: True, "market": lambda r: r["market"] == S["market"], "corp": lambda r: r["corp"] == S["corp"], "sido": lambda r: r["area"].split(" ")[0] in J["sido"], "gu": lambda r: r["area"].split(" ")[0] in J["sido"] and (r["area"].split(" ") + [""])[1] == J["sigungu"]}
for level, E in J["levels"].items():
    tot = collections.defaultdict(lambda: [F(0), F(0)])
    for w in E["rows"]:
        same = [lambda r, w=w: r["variety"] == w["variety"], lambda r, w=w: r["kg"] == F(str(w["wt"])), lambda r: r["trade"] == S["trade"]] + ([lambda r, w=w: r["grade"] == w["grade"]] if level != "base" else [])
        for k, x in w["scopes"].items():
            L, v = truth(same + [where[k]], S); q = sum(r["q"] for r in L); a = sum(r["a"] for r in L); my = F(str(w["price"])); at = f'{level} {w["wt"]}kg {w["price"]} {k}'
            if not v: bad.append((at, "거래 없음", x["trades"])); continue
            near(at + " 건수", x["trades"], len(v)); near(at + " 상자", x["boxes"], q); near(at + " 금액", x["amount"], a); near(at + " 평균", x["avg"], a / q); near(at + " 중앙", x["median"], statistics.median(v)); near(at + " 최저", x["min"], v[0]); near(at + " 최고", x["max"], v[-1])
            for p, n in ((.1, "q10"), (.25, "q25"), (.75, "q75"), (.9, "q90")): near(f"{at} {n}", x[n], pct(v, p))
            hi, eq = sum(p > my for p in v), sum(p == my for p in v); near(at + " 높은", x["above"], F(hi * 100, len(v))); near(at + " 같은", x["same"], F(eq * 100, len(v))); near(at + " 높은 물량", x["aboveQ"], sum(r["q"] for r in L if r["p"] > my) * 100 / q); near(at + " 차액", x["diff"], my - a / q)
            tot[k][0] += a / q * w["boxes"]; tot[k][1] += my * w["boxes"]
    for k, (e, m) in tot.items(): near(f"{level} 종합 {k} 기대", E["total"][k]["expected"], e); near(f"{level} 종합 {k} 차액", E["total"][k]["diff"], m - e); near(f"{level} 종합 {k} 비율", E["total"][k]["pct"], (m / e - 1) * 100)
base = [lambda r: r["variety"] == J["levels"]["grade"]["rows"][0]["variety"], lambda r: r["kg"] == F(str(J["levels"]["grade"]["rows"][0]["wt"])), lambda r: r["trade"] == S["trade"], lambda r: r["grade"] == J["levels"]["grade"]["rows"][0]["grade"]]
for kind, key in (("markets", lambda r: r["corp"]), ("regions", lambda r: r["area"])):
    g = collections.defaultdict(list)
    for r in rows:
        if all(f(r) for f in base): g[key(r)].append(r)
    for x in J[kind]:
        L = g.pop(x["key"], []); q = sum(r["q"] for r in L) or 1; near(f'{kind} {x["key"]} 건수', x["trades"], sum(r["n"] for r in L)); near(f'{kind} {x["key"]} 평균', x["avg"], sum(r["a"] for r in L) / q)
    if g: bad.append((kind + " 빠진 곳", list(g)[:5], len(g)))
print(f'{"공개 파일" if public else "원천 줄"}에서 {checked}개 값 검산, 다른 값 {len(bad)}개', bad[:8]); sys.exit(bool(bad))
