"""당일 경매(잠정). 실시간 경매정보(katRealTime2)를 받아 공개 저장소의 live.json 하나를 새로 쓴다. 확정 자료(cloud.py)와 섞지 않는다.
사용: python scripts/live.py                    받아서 공개한다(DATA_URL과 R2 값이 있어야 한다)
      python scripts/live.py --out live.json   공개하지 않고 파일로만 쓴다(DATA_URL만 있으면 된다)

- 처음 낙찰값이다. 나중에 고쳐지는 값은 약 1%이고 다음 날 새벽의 확정 자료에서 바로잡힌다. 등급과 크기는 이 자료에 없다.
- 같은 거래를 다시 보낸 줄(값을 고쳐 보낸 것 포함)은 나중 것 하나만 쓴다.
- 품종과 상자 무게가 같은 전국 거래의 가운데 값보다 TYPO배 넘게 비싼 줄은 입력 오류로 보고 뺀다(11,000원짜리가 8,008,500원으로 올라온 일이 있다). 뺀 건수는 화면에 적는다.
- 등락은 마지막 확정 거래일과 시장·법인·품종·상자 무게·포장이 같은 것끼리만 견준다.
- 받지 못한 시장, 줄 수가 크게 준 시장은 앞서 공개한 값을 그대로 둔다. 원표번호·순번·낙찰 시각은 공개하지 않는다(시장별 마지막 시각만)."""
import collections, concurrent.futures, http.client, json, os, statistics, sys, time, urllib.error, urllib.parse, urllib.request
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import origin_store as st, normalize_origin as no

URL = "https://apis.data.go.kr/B552845/katRealTime2/trades2"
KG = {"g": .001, "kg": 1, "ton(M/T)": 1000}   # build_home.KG와 같다
FARM = 20                                       # 대분류 20 미만이 농산물(build_pages.cjs와 같다)
MAX_CALLS, SHRINK, SWITCH_HOUR = 200, 0.8, 6
MAX_SECONDS = 1080                              # GitHub(해외)에서는 한 번에 6초쯤 걸려 보통 10분이다. live.yml의 25분에 끊기기 전에 받은 것까지 공개한다
TYPO, TYPO_WIDE, ENOUGH = 8, 30, 30             # 2026-12-26 실측: 8배를 넘는 10건이 거의 모두 자릿수 오류였다. 같은 무게의 거래가 30건이 안 되면 품종 전체와 견주고 30배로 본다(작은 상자는 원래 kg당 값이 비싸다)

def page(day, market, no, size=1000):
    q = {"serviceKey": st.key(), "returnType": "json", "pageNo": no, "numOfRows": size, "cond[trd_clcln_ymd::EQ]": day, "cond[whsl_mrkt_cd::EQ]": market}
    try:
        with urllib.request.urlopen(URL + "?" + urllib.parse.urlencode(q, safe="[]:"), timeout=90) as r: text = r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:         # 주소에 키가 있으므로 오류 내용에 주소를 적지 않는다
        body = e.read().decode("utf-8", "replace")
        if e.code == 429 and '"23"' not in body: raise st.RateLimited("HTTP 429") from None
        raise (st.Fatal if e.code in (401, 403) else st.ApiError)(f"HTTP {e.code}") from None
    except (OSError, http.client.HTTPException) as e: raise st.ApiError(type(e).__name__) from None
    return st.parse_body(text)

def collect(day, fetch=page, sleep=time.sleep, clock=time.monotonic):
    """({시장: 행 목록}, [못 받은 시장], 호출 수). 하루 한도나 시간 한도에 닿으면 남은 시장을 부르지 않는다"""
    got, miss, calls, stop, end = {}, [], 0, False, clock() + MAX_SECONDS
    for m in st.MARKETS:
        rows, n, tries = [], 1, 0                   # tries는 한 쪽마다 새로 센다
        while not stop:
            if calls >= MAX_CALLS or clock() > end: stop = True; break
            calls += 1
            try: total, part = fetch(day, m, n)
            except st.ApiError as e:
                tries += 1; print(m, n, "쪽", e, f"({tries}번째)")
                if tries > 3: break
                sleep(5 * 2 ** (tries - 1)); continue
            except st.RateLimited: stop = True; break
            rows += part; n += 1; tries = 0
            if len(rows) >= total or not part: got[m] = rows; break          # 받는 사이 늘 수 있어 total보다 많아도 된다
        if m not in got: miss.append(m)
    return got, miss, calls

def latest(rows):
    """같은 거래를 다시 보낸 줄은 나중 것만. 수량이나 품종까지 다르면 같은 번호라도 다른 거래로 본다"""
    out = {}
    for r in sorted(rows, key=lambda r: (str(r.get("mdfcn_dt") or ""), str(r.get("scsbd_dt") or ""))): out[tuple(str(r.get(k) or "").strip() for k in ("whsl_mrkt_cd", "corp_cd", "spm_no", "auctn_seq", "gds_lclsf_cd", "gds_mclsf_cd", "gds_sclsf_cd", "unit_qty", "qty"))] = r
    return list(out.values())

def typos(got):
    """({시장: 입력 오류를 뺀 행}, 뺀 건수). 전국의 가운데 값을 알아야 하므로 시장을 나누기 전에 한다"""
    got = {m: latest(r) for m, r in got.items()}; near, wide = collections.defaultdict(list), collections.defaultdict(list); price = lambda r: float(r.get("scsbd_prc") or 0) / float(r["unit_qty"]) if float(r.get("unit_qty") or 0) > 0 else 0
    key = lambda r: tuple(str(r.get(k) or "") for k in ("gds_lclsf_cd", "gds_mclsf_cd", "gds_sclsf_cd", "unit_nm"))
    for rows in got.values():
        for r in rows:
            if r.get("trd_se") == "경매" and price(r) > 0: near[(key(r), float(r["unit_qty"]))].append(price(r)); wide[key(r)].append(price(r))
    near, wide = ({k: statistics.median(v) for k, v in g.items() if len(v) >= ENOUGH} for g in (near, wide))
    def bad(r):
        if r.get("trd_se") != "경매" or not (p := price(r)): return False
        m = near.get((key(r), float(r["unit_qty"]))); return p > m * TYPO if m else p > wide.get(key(r), float("inf")) * TYPO_WIDE
    out = {m: [r for r in rows if not bad(r)] for m, rows in got.items()}; return out, sum(map(len, got.values())) - sum(map(len, out.values()))

def cells(rows, vars_={}):
    """{품목: {(시장, 법인, 품종, 상자 kg, 포장): [건수, 상자, kg, 금액]}}, 이름, {시장: 마지막 낙찰 시각}. 경매만. vars_={품목: {품종 코드: 이름}}, 확정 자료와 같은 규칙으로 품종을 바로잡을 때 쓴다"""
    out, names, last = collections.defaultdict(lambda: collections.defaultdict(lambda: [0, 0.0, 0.0, 0.0])), {}, {}
    for r in latest(rows):
        a, b, s, m = (str(r.get(k) or "").strip() for k in ("gds_lclsf_cd", "gds_mclsf_cd", "gds_sclsf_cd", "whsl_mrkt_cd")); price, qty, uq = (float(r.get(k) or 0) for k in ("scsbd_prc", "qty", "unit_qty")); f = KG.get(str(r.get("unit_nm") or "").strip())
        if r.get("trd_se") != "경매" or not a.isdigit() or int(a) >= FARM or price <= 0 or qty <= 0 or uq <= 0 or not f: continue
        i, w = f"{a}-{b}", round(uq * f, 3); s, sn = no.sort_variety(i, s, r.get("gds_sclsf_nm") or s, r.get("corp_gds_vrty_nm"), vars_.get(i, {})); t = out[i][(m, str(r["corp_cd"]).strip(), s, w, str(r.get("pkg_cd") or "").strip())]; t[0] += 1; t[1] += qty; t[2] += qty * w; t[3] += qty * price
        n = names.setdefault(i, [r.get("gds_mclsf_nm") or i, r.get("gds_lclsf_nm") or "", {}]); n[2][s] = sn; last[m] = max(last.get(m, ""), str(r.get("scsbd_dt") or "")[:16])
    return out, names, last

def base_cells(o):
    """공개된 확정 하루 파일을 같은 묶음으로: {(시장, 법인, 품종, 상자 kg, 포장): [kg, 금액]}"""
    c = o["c"]; at = lambda k, i, j=0: c[k][j][c[k][2][i] if c[k][2] else 0]; out = collections.defaultdict(lambda: [0.0, 0.0])
    for i, p in enumerate(o["p"]):
        f = KG.get(at("unit", i, 1)); uq = at("uq", i)
        if o["k"][i] or at("trade", i) != "경매" or not f or not uq: continue
        w = round(uq * f, 3); t = out[(at("market", i), at("corp", i), at("variety", i), w, at("pack", i))]; t[0] += o["q"][i] * w; t[1] += o["a"].get(str(i), (p or 0) * o["q"][i])
    return out

def table(today, base):
    """화면이 시장·품종·상자 무게로 골라 더할 수 있는 줄: [시장, 품종, 상자 kg, 건수, 상자, kg, 금액, 견준 오늘, 견준 앞 날, 견준 kg]"""
    g = collections.defaultdict(lambda: [0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0])
    for k, (n, box, kg, a) in today.items():
        t = g[(k[0], k[2], k[3])]; t[0] += n; t[1] += box; t[2] += kg; t[3] += a
        if b := base.get(k):
            if b[0] > 0 and b[1] > 0: w = kg + b[0]; t[4] += w * a / kg; t[5] += w * b[1] / b[0]; t[6] += kg
    num = lambda x: int(x) if x == int(x) else x
    return [[*k[:2], num(k[2]), v[0], *(num(round(x, 1)) for x in v[1:3]), *(round(x) for x in v[3:6]), num(round(v[6], 1))] for k, v in sorted(g.items())]

def make(day, got, base_day, base, old=None, vars_={}):
    """live.json의 내용. old는 앞서 공개한 것. 같은 날이면 못 받았거나 줄 수가 크게 준 시장의 값을 이어 쓴다"""
    items, markets, kept = {}, {}, []; got, dropped = typos(got); old = old if old and old.get("day") == day and old.get("base") == base_day else None
    def put(i, name, cat, vars_, rows):
        t = items.setdefault(i, {"name": name, "cat": cat, "vars": {}, "rows": []}); t["rows"] += rows; used = {r[1] for r in rows}; t["vars"].update({s: v for s, v in vars_.items() if s in used})
    for m in st.MARKETS:
        c, names, last = cells(got.get(m, []), vars_); n = sum(t[0] for v in c.values() for t in v.values()); was = (old or {}).get("markets", {}).get(m)
        if was and n < was[0] * SHRINK:
            kept.append(m); markets[m] = was
            for i, v in old["items"].items():
                if rows := [r for r in v["rows"] if r[0] == m]: put(i, v["name"], v["cat"], v["vars"], rows)
            continue
        if not n: continue
        markets[m] = [n, last[m]]
        for i, v in c.items(): put(i, *names[i], table(v, base.get(i, {})))
    return {"v": 1, "day": day, "base": base_day, "at": st.now().isoformat(timespec="minutes")[:16], "until": max((v[1] for v in markets.values()), default=""), "markets": markets, "kept": kept, "dropped": dropped, "items": dict(sorted(items.items()))}

def read(base, k):
    try:
        with urllib.request.urlopen(urllib.request.Request(f"{base.rstrip('/')}/{k}", headers={"User-Agent": "nongsan-check"}), timeout=60) as r: return json.loads(r.read())
    except urllib.error.HTTPError as e:
        if e.code == 404: return None
        raise

def wait(now, old, base_day):
    """어제 자료가 아직 확정으로 바뀌지 않은 이른 새벽에는 어제의 온전한 값을 오늘의 몇 곳으로 바꾸지 않는다"""
    return bool(old and old["day"] < now.date().isoformat() and old["day"] > base_day and now.hour < SWITCH_HOUR)

def run(out=None, fetch=page, sleep=time.sleep):
    url = os.environ["DATA_URL"]; now = st.now(); day = now.date().isoformat(); cur = read(url, "current.json"); old = read(url, f"live.json?t={now:%H%M%S}")
    if cur["day"] >= day: print("이미 확정 자료가 있음"); return 0
    if not out and wait(now, old, cur["day"]): print("앞 날의 확정 자료를 기다림"); return 0
    got, miss, calls = collect(day, fetch, sleep)
    if len(miss) == len(st.MARKETS): print("한 곳도 받지 못함, 호출", calls); return 1
    ix = read(url, f"releases/{cur['release']}/index.json"); want = {f"{r['gds_lclsf_cd']}-{r['gds_mclsf_cd']}" for v in got.values() for r in v}; want = [i for i in want if cur["day"] in ix["items"].get(i, {}).get("days", {})]
    with concurrent.futures.ThreadPoolExecutor(12) as x: base = dict(zip(want, x.map(lambda i: base_cells(read(url, f"d/{i}/{cur['day']}.{ix['days'][cur['day']]['v']}.json")), want)))
    o = make(day, got, cur["day"], base, old, {i: v["vars"] for i, v in ix["items"].items()}); data = json.dumps(o, ensure_ascii=False, separators=(",", ":")).encode()
    print(json.dumps({"날": day, "마지막 낙찰": o["until"], "시장": len(o["markets"]), "품목": len(o["items"]), "건수": sum(v[0] for v in o["markets"].values()), "호출": calls, "못 받은 시장": miss, "앞 값을 둔 시장": o["kept"], "입력 오류로 뺀 건수": o["dropped"], "KB": len(data) // 1024}, ensure_ascii=False))
    if not o["markets"]: print("오늘 올라온 경매가 없음. 바꾸지 않음"); return 1 if miss else 0
    if out: Path(out).write_bytes(data)
    else: import r2; r2.Bucket(os.environ["R2_PUBLIC_BUCKET"]).put("live.json", data, "application/json; charset=utf-8", "public, max-age=60")
    return 1 if set(miss) - set(o["kept"]) else 0   # 앞 값이 남은 시장은 30분 뒤에 다시 받는다. 보여 줄 값이 아예 없는 시장이 있으면 공개는 하고 실패로 알린다

if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8"); a = sys.argv[1:]; sys.exit(run(a[a.index("--out") + 1] if "--out" in a else None))
