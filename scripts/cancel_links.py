"""음수 행이 어느 거래를 취소한 것인지 추정한다. API에 원거래 번호가 없으므로 모든 연결은 '추정'이다. 원본과 정규화 파일은 바꾸지 않는다.

  python scripts/cancel_links.py [날짜 ...]     상태별 건수와 대조 시험 (호출 없음)

방법: 취소 원표의 여러 줄은 보통 한 원표를 통째로 가리킨다. 그래서 줄마다 따로 고르지 않고 '가장 많은 줄이 함께 맞는 원표'를 찾는다.
- 조건(SAME)과 수량·단가가 정확히 같은 양수 행만 후보다. 양수 행 하나는 한 번만 쓴다.
- 후보 범위: 같은 원표 → 같은 정산일의 다른 원표와, 그 시장·법인의 앞선 거래일 3일을 함께 견준다.
  두 거래일 이상 앞선 날은 두 줄 이상이 한 원표와 함께 맞을 때만 인정한다. 한 줄만 맞는 것은 우연과 구별되지 않는다.
- 똑같이 잘 맞는 원표가 여럿이면 '복수 후보'다. 후보가 모두 같은 날이면 단가·수량이 같아 어느 것을 빼도 그날 통계가 같으므로 한 건을 뺀다.
  후보가 두 날에 걸치면 어느 날에서 뺄지 알 수 없으므로 아무것도 빼지 않는다.
- 직전 거래일은 법인마다 찾는다. 사이에 받지 못한 날이 있으면 넘어가지 않고 '직전 거래일 자료 없음'으로 둔다."""
import collections, datetime, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import origin_store as st, normalize_origin as no

STATES = {"TRADE": "원천 거래", "SAME_DOC": "동일 원표 취소 추정", "SAME_DAY": "동일 거래일 취소 추정", "PREV_DAY": "직전 거래일 취소 추정", "OLDER_DAY": "두 거래일 이상 전 취소 추정",
          "MULTI_SAME_DAY": "복수 후보 존재(같은 거래일)", "MULTI_PREV_DAY": "복수 후보 존재(앞선 한 거래일)", "MULTI_BOTH": "복수 후보 존재(어느 날인지 모름)",
          "NO_MATCH": "연결 불가능", "NO_PREV_DATA": "연결 불가능(직전 거래일 자료 없음)", "UNKNOWN": "의미 미확인(수량 0 또는 단가 0)"}
UNRESOLVED = {"MULTI_BOTH", "NO_MATCH", "NO_PREV_DATA"}
SAME = ("market", "corp", "variety", "origin", "grade", "size", "pack", "unit", "unit_qty", "price")
LOOKBACK, DEPTH, VERSION = 7, 3, 3        # 달력 7일 안에서 앞선 거래일 3일까지 본다

def key(x, sign=1): return tuple(x[c] for c in SAME) + (sign * x["qty"],)
def pos(x): return (x["qty"] or 0) > 0 and (x["price"] or 0) > 0
def back(day, n): return (datetime.date.fromisoformat(day) - datetime.timedelta(n)).isoformat()

def match(rows, prev):
    """rows: 그날 행. prev(market, corp) → ([(거래일, [(번호, 행)]), ...] 가까운 날부터, 자료가 끊긴 이유 또는 "").
    돌려주는 값: [{i, state, day, j, lines, cover, rivals}] (i=음수 행 번호, j=원거래 행 번호, day=원거래의 날. 0은 같은 날)"""
    free = collections.defaultdict(list)                      # (몇 거래일 전, 조건+수량) → [(원표, 번호)]
    docs, out = collections.defaultdict(list), []
    for i, x in enumerate(rows):
        if pos(x): free[0, key(x)].append((x["doc"], i))
        elif (x["qty"] or 0) < 0: docs[x["market"], x["corp"], x["doc"]].append(i)
    dates, cut = {}, {}
    for mc in {d[:2] for d in docs}:
        past, cut[mc] = prev(*mc); dates[mc] = [0] + [d for d, _ in past]
        for lag, (_, got) in enumerate(past, 1):
            for j, x in got: free[lag, key(x)].append((x["doc"], j))
    def take(lag, doc, i):
        k = (lag, key(rows[i], -1)); hit = min((c for c in free[k] if c[0] == doc), key=lambda c: c[1]); free[k].remove(hit); return hit[1]
    for (mk, corp, doc), lines in sorted(docs.items(), key=lambda t: (-len(t[1]), t[0])):
        left = []; base = {"lines": len(lines)}; days = dates[mk, corp]
        for i in lines:                                       # 1. 같은 원표
            if any(d == doc for d, _ in free[0, key(rows[i], -1)]):
                out.append({**base, "i": i, "state": "SAME_DOC", "day": 0, "j": take(0, doc, i), "cover": 1, "rivals": 0})
            else: left.append(i)
        while left:                                           # 2. 가장 많은 줄이 함께 맞는 원표
            cover = collections.defaultdict(set); used = collections.Counter()
            for i in left:
                k = key(rows[i], -1)
                for lag in range(len(days)):
                    for d, n in collections.Counter(c[0] for c in free[lag, k]).items():
                        if used[lag, d, k] < n: used[lag, d, k] += 1; cover[lag, d].add(i)
            cover = {c: v for c, v in cover.items() if c[0] < 2 or len(v) > 1}
            if not cover: break
            best = min(cover, key=lambda c: (-len(cover[c]), c)); mine = cover[best]; lag = best[0]
            rivals = [c for c in cover if c != best and len(cover[c]) == len(mine) and cover[c] & mine]
            state = ("SAME_DAY" if lag == 0 else "PREV_DAY" if lag == 1 else "OLDER_DAY") if not rivals else \
                    "MULTI_BOTH" if {c[0] for c in rivals} != {lag} else "MULTI_PREV_DAY" if lag else "MULTI_SAME_DAY"
            for i in sorted(mine):
                j = None if state == "MULTI_BOTH" else take(*best, i)
                out.append({**base, "i": i, "state": state, "day": None if j is None else days[lag], "j": j, "cover": len(mine), "rivals": len(rivals)})
            left = [i for i in left if i not in mine]
        out += [{**base, "i": i, "state": "NO_PREV_DATA" if cut[mk, corp] and len(days) == 1 else "NO_MATCH", "day": None, "j": None, "cover": 0, "rivals": 0} for i in left]
    return sorted(out, key=lambda r: r["i"])


def path(day): return st.ROOT / "validation" / "cancel_links" / f"{day}.v{VERSION}.json"

def mark(day):
    """원본이 바뀌었는지 보는 값. 받지 않은 날은 빈 값이다."""
    m = st.manifest("origin", day)["markets"]
    return st.sha(st.json.dumps({c: [v.get("state"), v.get("sha256")] for c, v in sorted(m.items())}).encode())[:16] if m else ""

def claimed(d, until):
    """d의 양수 행 가운데 until보다 앞선 날들의 음수가 이미 가져간 번호. 한 거래가 두 번 취소되지 않게 한다."""
    out = {k["j"] for k in links(d) if k["day"] == 0}
    for n in range(1, (datetime.date.fromisoformat(until) - datetime.date.fromisoformat(d)).days):
        e = back(d, -n)
        if st.manifest_path("origin", e).exists(): out |= {k["j"] for k in links(e) if k["day"] == d}
    return out

_seen = {}                                            # {날짜: (확인 때의 상태 파일 시각들, 결과 지문)}. 한 실행 안에서 같은 확인을 되풀이하지 않는다
def _stamp(day):
    """이 날과 앞선 날들의 원본 상태가 그대로인지 싸게 본다"""
    d = st.ROOT / "metadata" / "origin"
    return tuple(sorted((p.name, p.stat().st_mtime_ns) for p in d.glob("*.json") if p.stem <= day)), path(day).stat().st_mtime_ns if path(day).exists() else 0

def digest(day):
    """그날 연결 결과의 지문. 원본이 바뀌어도 연결이 그대로면 같은 값이라 뒷날을 다시 계산하지 않는다"""
    return st.sha(st.json.dumps(links(day), sort_keys=True).encode())[:16]

def links(day):
    """그날 음수 행의 연결 목록. 저장된 결과는 (1) 살펴본 날들의 원본과 (2) 그날들의 연결 결과가 모두 그대로일 때만 쓴다.
    (2)도 같은 방식으로 앞날을 확인하므로, 얼마나 오래된 원본이 바뀌었든 영향을 받는 날만 다시 계산된다."""
    stamp = _stamp(day)
    if day in _seen and _seen[day][0] == stamp: return _seen[day][1]
    old = st.read_json(path(day))
    if not (old and "used" in old and all(mark(d) == v for d, v in old["inputs"].items()) and all(digest(d) == v for d, v in sorted(old["used"].items()))):
        old = {"links": _compute(day)}
    _seen[day] = (_stamp(day), old["links"]); return old["links"]

def _compute(day):
    for n in range(LOOKBACK, 0, -1):                                          # 앞선 날부터 끝낸다. 아래에서 거슬러 올라가면 날마다 읽은 행을 쥔 채 쌓여 1년치에서 메모리가 모자란다
        if st.manifest_path("origin", d := back(day, n)).exists(): links(d)
    rows = no.load(day, links=False); inputs = {day: mark(day)}; cache = {}
    def day_rows(d):
        if d not in cache:
            r = no.load(d, links=False); gone = claimed(d, day) if r else set()
            g = collections.defaultdict(list); trade = set()
            for j, x in enumerate(r):
                trade.add((x["market"], x["corp"]))
                if pos(x) and j not in gone: g[x["market"], x["corp"]].append((j, x))
            cache[d] = g, trade
        return cache[d]
    def prev(mk, corp):
        past = []
        for n in range(1, LOOKBACK + 1):
            d = back(day, n); inputs[d] = mark(d); state = st.manifest("origin", d)["markets"].get(mk, {}).get("state")
            if state in ("empty", "closed"): continue                      # 그 시장에 거래가 없던 날
            if state != "ok": return past, f"{d} 자료 없음"                 # 받지 못한 날을 건너뛰면 '직전 거래일'이 아니다
            g, trade = day_rows(d)
            if (mk, corp) in trade: past.append((d, g[mk, corp]))
            if len(past) == DEPTH: break
        return past, "" if past else f"{LOOKBACK}일 안에 거래 없음"
    out = match(rows, prev) if rows else []
    span = [e for n in range(1, LOOKBACK + 1) if (e := back(day, n)) in inputs and st.manifest_path("origin", e).exists()]
    st.write_json(path(day), {"day": day, "inputs": inputs, "used": {d: digest(d) for d in span}, "links": out})
    return out

def signature(day):
    """그날의 유효 거래가 무엇에 달려 있는지: 그날 원본 + 그날과 뒤 7일의 연결 결과. 집계·공개 자료는 이 값이 바뀐 날만 다시 만든다"""
    days = [day] + [d for n in range(1, LOOKBACK + 1) if st.manifest_path("origin", d := back(day, -n)).exists()]
    return st.sha("|".join([mark(day), *(digest(d) for d in days)]).encode())[:16]

def apply(day, rows, keep=lambda i: True):
    """rows에 cancel(상태 코드)과 presumed(취소된 것으로 추정한 원거래인가)를 붙인다. 뒤 거래일의 취소까지 본다."""
    for i, x in enumerate(rows):
        x["cancel"] = "TRADE" if x["qty"] and x["price"] else "UNKNOWN"; x["presumed"] = False
    for k in links(day):
        rows[k["i"]]["cancel"] = k["state"]
        if k["day"] == 0: rows[k["j"]].update(presumed=True, cancel=k["state"])
    for n in range(1, LOOKBACK + 1):
        d = back(day, -n)
        if st.manifest_path("origin", d).exists():
            for k in links(d):
                if k["day"] == day: rows[k["j"]].update(presumed=True, cancel=k["state"])
    return rows

def placebo(day, days):
    """대조 시험: 직전 거래일 대신 엉뚱한 날을 넣었을 때 연결되는 비율. 우연히 맞는 정도를 보여 준다."""
    rows = no.load(day, links=False); out = {}
    for d in days:
        if d == day: continue
        g = collections.defaultdict(list)
        for j, x in enumerate(no.load(d, links=False)):
            if pos(x): g[x["market"], x["corp"]].append((j, x))
        r = [k for k in match(rows, lambda m, c: ([(d, g[m, c])], "")) if k["state"] != "SAME_DOC"]
        multi = [k for k in r if k["lines"] > 1]
        out[d] = {"음수": len(r), "그날로 연결": sum(k["state"] in ("PREV_DAY", "MULTI_PREV_DAY") for k in r), "여러 줄 원표의 음수": len(multi),
                  "두 줄 이상 함께 맞음": sum(k["state"] in ("PREV_DAY", "MULTI_PREV_DAY") and k["cover"] > 1 for k in multi)}
    return out

if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    have = [p.stem for p in sorted((st.ROOT / "metadata" / "origin").glob("*.json"))]
    res = {}
    for d in sys.argv[1:] or have:
        c = collections.Counter(k["state"] for k in links(d)); res[d] = {"states": dict(c), "days_back": dict(collections.Counter(k["day"] for k in links(d) if k["day"]))}
        near = [x for x in have if abs((datetime.date.fromisoformat(x) - datetime.date.fromisoformat(d)).days) <= 9 and x != d]
        if c: res[d]["placebo"] = placebo(d, near)
        print(d, {STATES[k]: v for k, v in c.items()}, res[d]["days_back"]); [print("    ", k, v) for k, v in res[d].get("placebo", {}).items()]
    st.write_json(st.ROOT / "validation" / "cancel_summary.json", res)
