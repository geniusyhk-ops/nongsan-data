"""직거래 가격 화면(next/direct.js)의 자료. 소매·중도매인 판매가격 조사값(aT 최근일자 도·소매가격정보, data.go.kr 15156063, 이용허락범위 제한 없음)을 같은 품종의 경매 평균과 묶는다.

  python scripts/retail.py      build_public.OUT/retail.json을 새로 쓴다. 호출 1번. 못 받으면 앞선 파일을 그대로 둔다
  python scripts/retail.py seed 2025-06-16 [조사 품목코드 …]      지난 기간의 하루 평균을 기간별 소매·중도매 자료(15156065·15156064)에서 받아 scripts/retail_days.json을 새로 쓴다. 호출 약 800번. 품목코드를 적으면 그 품목만 받아 잇는다. 평소에는 쓰지 않는다(위 호출의 값이 날마다 이어 붙는다. 두 자료의 하루 평균은 같다)

retail.json  {"rows": [{"id", "name", "g" 분류, "box" 처음 보일 상자 무게(중도매 조사 단위, 없으면 10), "auc": {"p" 원/kg, "from", "to", "n" 거래일 수, "m" 약 한 달 전}, "ret"·"who": {"p" 단위당 원, "u" kg·개·포기, "d" 조사일, "g" 조사 등급(감귤·포도는 크기), "m" 한 달 전, "y" 1년 전(조사가 있을 때만)}, "t" 주간 평균 {"from" 첫 주 월요일, "a" 경매, "w" 중도매인, "r" 소매}. 값이 없는 주는 null}]}"""
import collections, datetime, json, re, sys, time, urllib.error, urllib.parse, urllib.request
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import origin_store as st

# (조사 품목, 조사 품종 앞글자): (화면 이름, 품목코드, 경매 품종코드). 품종코드가 비면 수입(97·98)을 뺀 전체. 경매와 조사의 상품이 분명히 같은 것만 둔다(홍고추·느타리버섯은 소매가 경매의 3~6배로 벌어져 뺐다)
MAP = {("딸기", "설향"): ("딸기 설향", "08-04", "13"), ("방울토마토", "대추"): ("대추방울토마토", "08-06", "03"), ("방울토마토", "방울"): ("방울토마토", "08-06", "01"), ("토마토", ""): ("토마토", "08-03", "01 03"),
       ("참외", ""): ("참외", "08-02", ""), ("수박", ""): ("수박", "08-01", ""), ("멜론", ""): ("멜론", "08-05", "01"), ("감귤", "노지"): ("감귤 노지", "06-14", "00 01 06"), ("감귤", "시설"): ("감귤 하우스", "06-14", "05"), ("만감", "한라봉"): ("한라봉", "06-15", "04"), ("만감", "천혜향"): ("천혜향", "06-15", "07"),
       ("사과", "후지"): ("사과 후지", "06-01", "03 39 40 A2"), ("사과", "홍로"): ("사과 홍로", "06-01", "17"), ("사과", "시나노골드"): ("사과 시나노골드", "06-01", "93"), ("배", "신고"): ("배 신고", "06-02", "01"), ("단감", "부유"): ("단감 부유", "06-05", "01"), ("복숭아", "백도"): ("복숭아 백도", "06-04", "11"),
       ("포도", "샤인"): ("포도 샤인머스켓", "06-03", "36"), ("포도", "캠벨"): ("포도 캠벨얼리", "06-03", "01"), ("포도", "거봉"): ("포도 거봉", "06-03", "02"),
       ("감자", "수미"): ("감자 수미", "05-01", "01"), ("고구마", "밤"): ("밤고구마", "05-02", "01"), ("양파", ""): ("양파", "12-01", ""), ("파", "대파"): ("대파", "12-02", "01"), ("파", "쪽파"): ("쪽파", "12-03", "01"), ("생강", ""): ("생강", "12-10", ""),
       ("풋고추", "청양"): ("청양고추", "12-05", "01"), ("풋고추", "오이맛"): ("오이맛고추", "12-05", "10"), ("풋고추", "꽈리"): ("꽈리고추", "12-06", "01"), ("풋고추", "풋고추"): ("풋고추(녹광 등)", "12-05", "03 12"),
       ("오이", "다다기"): ("오이 백다다기", "09-01", "02"), ("오이", "취청"): ("오이 취청", "09-01", "01"), ("오이", "가시"): ("오이 가시", "09-01", "03"), ("호박", "애호박"): ("애호박", "09-02", "01"), ("호박", "쥬키니"): ("쥬키니호박", "09-02", "02"), ("가지", ""): ("가지", "09-03", "01"),
       ("배추", ""): ("배추", "10-01", "00 01 02 03 04 05 06"), ("무", ""): ("무", "11-01", "01 02 03 04 05 12"), ("당근", "무세척"): ("당근", "11-03", "01 04"), ("양배추", ""): ("양배추", "10-04", "01"), ("얼갈이배추", ""): ("얼갈이배추", "10-02", "01"), ("열무", ""): ("열무", "10-06", ""),
       ("상추", "적"): ("상추 적", "10-05", "02 04 11"), ("상추", "청"): ("상추 청", "10-05", "01 03"), ("시금치", ""): ("시금치", "10-08", ""), ("깻잎", ""): ("깻잎", "10-11", "01"), ("부추", ""): ("부추", "10-10", "01"), ("미나리", ""): ("미나리", "10-09", ""), ("브로콜리", "브로콜리(국산)"): ("브로콜리", "13-06", "01"), ("파프리카", ""): ("파프리카", "13-26", ""),
       ("새송이버섯", ""): ("새송이버섯", "17-11", ""), ("느타리버섯", "애느타리"): ("애느타리버섯", "17-01", "04"), ("팽이버섯", ""): ("팽이버섯", "17-05", "")}
SEED, WEEKS = Path(__file__).with_name("retail_days.json"), 104          # {id: {"ret"·"who": {"u" 단위, "v": {날짜: 단위당 원}}}}. 공개 폴더의 같은 이름 파일이 그 뒤를 잇는다
FRESH = 14          # 조사일이 이보다 오래되면 철이 지난 값이라 싣지 않는다

def call(api, **q):
    q = urllib.parse.urlencode({"serviceKey": st.key(), "returnType": "json", "pageNo": 1, "numOfRows": 1000, **q})
    try:
        with urllib.request.urlopen(f"https://apis.data.go.kr/B552845/{api}/price?{q}", timeout=60) as r: return st.parse_body(r.read().decode("utf-8", "replace"))
    except OSError as e: raise st.ApiError(type(e).__name__) from None          # 주소에 키가 들어 있어 원래 오류를 잇지 않는다

def fetch():
    total, rows = call("recent")
    if len(rows) != total: raise st.ApiError(f"행 수 불일치 {len(rows)}/{total}")
    return rows

def unit(r, field="exmn_dd_prc"):
    """(단위당 가격, 단위). 무게로 팔면 kg, 아니면 세는 단위 그대로"""
    p, n, u = float(r.get(field) or 0), float(r["unit_sz"] or 0), r["unit"]
    if p <= 0 or n <= 0: return None
    if u == "g": return p / n * 1000, "kg"
    return p / n, "kg" if u.startswith("kg") else u

def iso(s): return re.sub(r"(\d{4})(\d\d)(\d\d)", r"\1-\2-\3", s or "")
def key_of(r): return next((k for k in MAP if r["item_nm"] == k[0] and r["vrty_nm"].startswith(k[1])), None)
def id_of(key): return f"{MAP[key][1]}-{MAP[key][2].split()[0] if MAP[key][2] else 'all'}"

def auctions(root, item, kinds):
    """{날짜: [kg, 금액]}"""
    days = {}
    for p in sorted((Path(root) / "h" / item).glob("*.json"))[-3:]:
        for d, m in st.read_json(p).items():
            v = [x for y in m.values() for k, x in y.items() if (k in kinds if kinds else k not in ("97", "98"))]
            if v: days[d] = [sum(x[0] for x in v), sum(x[1] for x in v)]
    return days

def auction(days, n=7):
    """마지막 n거래일의 경매 평균(원/kg)"""
    L = sorted(days)[-n:]; kg = sum(days[d][0] for d in L)
    return {"p": round(sum(days[d][1] for d in L) / kg, 1), "from": L[0], "to": L[-1], "n": len(L)} if kg else None

def weekly(auc, old):
    """세 가격의 주간 평균(월요일부터). 조사가 없는 주는 견줄 값이 없으므로 경매도 비운다"""
    mon = lambda d: (x := datetime.date.fromisoformat(d)) - datetime.timedelta(x.weekday()); by = {k: collections.defaultdict(list) for k in "awr"}
    for d, x in auc.items(): by["a"][mon(d)].append(x)
    for k, side in (("w", "who"), ("r", "ret")):
        for d, p in old.get(side, {}).get("v", {}).items(): by[k][mon(d)].append(p)
    weeks = sorted(by["w"].keys() | by["r"].keys())[-WEEKS:]
    if not weeks: return None
    L = [weeks[0] + datetime.timedelta(7 * i) for i in range((weeks[-1] - weeks[0]).days // 7 + 1)]; num = lambda x: round(x) if x >= 100 else round(x, 1); mean = lambda v: num(sum(v) / len(v)) if v else None
    return {"from": L[0].isoformat(), "a": [num(sum(x[1] for x in v) / kg) if w in weeks and (v := by["a"].get(w)) and (kg := sum(x[0] for x in v)) else None for w in L], **{k: [mean(by[k].get(w)) for w in L] for k in "wr"}}

def joined(a, b):
    """하루 평균 두 벌을 잇는다. 같은 날은 b. 조사 단위가 바뀌면 앞선 것은 견줄 수 없어 버린다"""
    out = {i: {s: {**x, "v": dict(x["v"])} for s, x in v.items()} for i, v in a.items()}
    for i, v in b.items():
        for s, x in v.items(): o = out.setdefault(i, {}).get(s); out[i][s] = {"u": x["u"], "v": {**(o["v"] if o and o["u"] == x["u"] else {}), **x["v"]}}
    return out

def seed(since, only=()):
    """기간별 자료의 조사 매장 값을 하루 평균으로 줄인다. 한 날에 품종이 둘 이상이면 조사한 곳이 많은 쪽"""
    codes = sorted({(r["se_nm"], r["ctgry_cd"], r["item_cd"], r["grd_cd"]) for r in fetch() if key_of(r) and r["grd_nm"] != "중품" and (not only or r["item_cd"] in only)}); box, n = collections.defaultdict(lambda: collections.defaultdict(list)), 0
    for api, side, se in (("periodWholesale", "who", "중도매"), ("periodRetail", "ret", "소매")):
        for _, g, i, grade in (c for c in codes if c[0] == se):
            q = {"cond[exmn_ymd::GTE]": since.replace("-", ""), "cond[ctgry_cd::EQ]": g, "cond[item_cd::EQ]": i, "cond[grd_cd::EQ]": grade}; page, got, total = 1, 0, 1
            while got < total:
                for t in range(5):
                    try: total, rows = call(api, **q, pageNo=page); break
                    except st.ApiError:
                        if t == 4: raise
                        time.sleep(5 * (t + 1))
                n += 1; got += len(rows); page += 1
                if not rows and got < total: raise st.ApiError(f"행 수 불일치 {i} {got}/{total}")
                for r in rows:
                    if (k := key_of(r)) and (v := unit(r)): box[id_of(k), side, iso(r["exmn_ymd"])][r["vrty_nm"], r["unit_sz"], v[1]].append(v[0])
            print(api, i, got, flush=True)
    out = (st.read_json(SEED) or {}) if only else {}
    for (i, side, d), v in sorted(box.items()):
        (_, _, u), x = max(v.items(), key=lambda z: len(z[1])); out = joined(out, {i: {side: {"u": u, "v": {d: round(sum(x) / len(x), 1)}}}})
    st.write_bytes(SEED, json.dumps(out, ensure_ascii=False, separators=(",", ":")).encode()); return f"{len(out)}품목, 호출 {n}번"

def build(rows, root, today, old=None):
    """(retail.json, 이번 조사까지 이은 하루 평균)"""
    import build_home; best, box = {}, {}; since = (today - datetime.timedelta(FRESH)).isoformat()
    for r in rows:
        side = {"소매": "ret", "중도매": "who"}.get(r["se_nm"]); d = iso(r["exmn_ymd"])
        key = key_of(r); v = unit(r) if key and side and r["grd_nm"] != "중품" and d >= since else None
        if v and d > best.get((key, side), {"d": ""})["d"]: best[key, side] = {"p": round(v[0], 1), "u": v[1], "d": d, "g": r["grd_nm"], **{k: round(w[0], 1) for k, f in (("m", "mm1_bfr_prc"), ("y", "yy1_bfr_prc")) if (w := unit(r, f))}}; box[key, side] = float(r["unit_sz"])
    new = {}
    for (key, side), x in best.items(): new.setdefault(id_of(key), {})[side] = {"u": x["u"], "v": {x["d"]: x["p"]}}
    old, out = joined(old or {}, new), []
    for key, (name, item, kinds) in MAP.items():
        ret, days = best.get((key, "ret")), auctions(root, item, kinds.split()); auc = auction(days)
        if ret and auc and auc["to"] >= since:
            at = (datetime.date.fromisoformat(auc["to"]) - datetime.timedelta(30)).isoformat(); ago = auction({d: x for d, x in days.items() if d <= at})
            if ago and ago["to"] >= (datetime.date.fromisoformat(at) - datetime.timedelta(FRESH)).isoformat(): auc["m"] = ago["p"]
            t = weekly(days, had := {s: x for s, x in old.get(id_of(key), {}).items() if s in ("ret", "who") and x["u"] == (best.get((key, s)) or x)["u"]})
            out.append({"id": id_of(key), "name": name, "g": build_home.group_of(item), "auc": auc, "ret": ret, "who": (w := best.get((key, "who"))), "box": box[key, "who"] if w and w["u"] == "kg" else 10, **({"t": {**t, "u": {s[0]: x["u"] for s, x in had.items()}}} if t else {})})
    return {"rows": out}, old

def update(root=None):
    import build_public as bp; root = Path(root or bp.OUT)
    try:
        o, days = build(fetch(), root, st.now().date(), joined(st.read_json(SEED) or {}, st.read_json(root / "retail_days.json") or {}))
        if len(o["rows"]) < 20: raise ValueError(f"맞는 품목이 {len(o['rows'])}개뿐")
        
        for name, x in (("retail", o), ("retail_days", days)): st.write_bytes(root / f"{name}.json", json.dumps(x, ensure_ascii=False, separators=(",", ":")).encode())
        return f"{len(o['rows'])}품목"
    except (st.ApiError, st.Fatal, st.RateLimited, ValueError, KeyError, TypeError, AttributeError) as e: return f"앞선 값 유지({type(e).__name__})"          # 소매가격 때문에 경매 자료 공개가 멈추지 않게

if __name__ == "__main__": sys.stdout.reconfigure(encoding="utf-8"); print(seed(sys.argv[2], sys.argv[3:]) if sys.argv[1:2] == ["seed"] else update())
