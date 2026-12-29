"""당일 경매(잠정). 실시간 경매정보(katRealTime2)를 받아 확정 자료와 똑같은 형식의 '하루'로 공개한다. 화면은 확정 자료 뒤에 이 하루를 이어 붙여 홈과 품목 화면을 오늘 기준으로 그린다.
사용: python scripts/live.py              받아서 공개한다(DATA_URL과 R2 값이 있어야 한다)
      python scripts/live.py --out 폴더   공개하지 않고 폴더에만 쓴다(DATA_URL만 있으면 된다)

공개 저장소: live/now.json  오늘의 상태, 품목 목록, 첫 화면 자료(home.json과 같은 형식).   live/d/<품목>.json  품목 하루 파일(d/<품목>/<날짜>와 같은 형식)
- 확정 자료(cloud.py)의 파일은 읽기만 한다. 다음 날 새벽 확정 자료가 나오면 화면이 저절로 그쪽을 쓴다.
- 채소는 앞날 저녁, 과일은 새벽에 경매하지만 원천이 같은 정산일로 묶어 준다. 과일까지 모이는 아침에 바꾸고(START), 그 전에는 온전한 앞 거래일을 보여 준다.
- 처음 낙찰값이다. 나중에 고쳐지는 값은 약 1%이고 확정 자료에서 바로잡힌다. 등급과 크기, 수산물은 이 자료에 없다.
- 같은 거래를 다시 보낸 줄(값을 고쳐 보낸 것 포함)은 나중 것 하나만 쓴다.
- 품종과 상자 무게가 같은 전국 거래의 가운데 값보다 TYPO배 넘게 비싼 줄은 입력 오류로 보고 뺀다(11,000원짜리가 8,008,500원으로 올라온 일이 있다). 뺀 건수는 화면에 적는다.
- 받지 못한 시장, 줄 수가 크게 준 시장은 앞서 공개한 값을 그대로 둔다. 원표번호·순번·낙찰 시각은 공개하지 않는다(시장별 마지막 시각만)."""
import collections, concurrent.futures, http.client, json, os, re, statistics, sys, tempfile, time, urllib.error, urllib.parse, urllib.request
from decimal import Decimal
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import origin_store as st, normalize_origin as no, build_public as bp, build_home as bh

URL = "https://apis.data.go.kr/B552845/katRealTime2/trades2"
FARM = 20                                       # 대분류 20 미만이 농산물(build_pages.cjs와 같다)
MAX_CALLS, SHRINK, LEAST = 200, 0.8, 1 / 3
START, SETTLE_HOUR = (6, 30), 11                # 이때부터 받아 7시 무렵 오늘로 바꾼다(2026-12-28 사용자 결정). 11시까지 전국 자료의 97%가 올라와, 그 뒤에만 물량 증감을 적는다
USED = ("whsl_mrkt_cd", "corp_cd", "corp_nm", "spm_no", "auctn_seq", "gds_lclsf_cd", "gds_lclsf_nm", "gds_mclsf_cd", "gds_mclsf_nm", "gds_sclsf_cd", "gds_sclsf_nm", "corp_gds_vrty_nm", "plor_cd", "plor_nm", "pkg_cd", "pkg_nm", "unit_cd", "unit_nm", "unit_qty", "qty", "scsbd_prc", "trd_se", "scsbd_dt", "mdfcn_dt")
MAX_SECONDS = 1080                              # GitHub(해외)에서는 한 번에 6초쯤 걸려 보통 10분이다. live.yml의 25분에 끊기기 전에 받은 것까지 공개한다
TYPO, TYPO_WIDE, ENOUGH = 8, 30, 30             # 2026-12-26 실측: 8배를 넘는 10건이 거의 모두 자릿수 오류였다. 같은 무게의 거래가 30건이 안 되면 품종 전체와 견주고 30배로 본다(작은 상자는 원래 kg당 값이 비싸다)

def page(day, market, no, size=1000):
    q = {"serviceKey": st.key(), "returnType": "json", "pageNo": no, "numOfRows": size, "cond[trd_clcln_ymd::EQ]": day, "cond[whsl_mrkt_cd::EQ]": market}
    try:
        with urllib.request.urlopen(URL + "?" + urllib.parse.urlencode(q, safe="[]:"), timeout=90) as r: text = r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:         # 주소에 키가 있으므로 오류 내용에 주소를 적지 않는다
        body = e.read().decode("utf-8", "replace")
        if e.code == 429 and '"23"' not in body: raise st.RateLimited("HTTP 429") from None
        raise (st.Fatal if e.code in (401, 403) else st.ApiError)(" ".join([f"HTTP {e.code}", *re.findall(r"[A-Z_]+_ERROR", body)[:1]])) from None          # 거절 사유 이름만 남긴다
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
            rows += [{k: sys.intern(str(r[k])) for k in USED if r.get(k) is not None} for r in part]; n += 1; tries = 0      # 쓰는 칸만, 같은 글자는 하나로(메모리)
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

def normal(r, vars_):
    """당일 줄을 확정 자료와 같은 칸으로(normalize_origin). 품종도 같은 규칙으로 바로잡는다. 등급과 크기는 빈 칸으로 남는다"""
    x = no.normalize(r); x.update(amount=x["price"] * x["qty"], presumed=False, cancel=None); x["s"], x["variety_name"] = no.sort_variety(x["item"], x["s"], x["variety_name"] or x["s"], x["corp_variety_name"], vars_.get(x["item"], {})); return x

def unpack(o, market):
    """공개했던 품목 파일(build_public.pack)에서 한 시장의 줄을 되돌린다. 이번에 받지 못한 시장의 값을 이어 쓸 때만 쓴다"""
    c = o["c"]; at = lambda k, i, j=0: c[k][j][c[k][2][i] if c[k][2] else 0]
    for i, p in enumerate(o["p"]):
        if at("market", i) != market: continue
        x = {code: at(k, i) for k, (code, _) in bp.COLS.items()}; x.update({name: at(k, i, 1) for k, (_, name) in bp.COLS.items() if name}); n = o["n"][i]; f = no.KG.get(x["unit_name"])
        x["unit_qty"] = None if x["unit_qty"] == "" else Decimal(str(x["unit_qty"])); x["qty"] = Decimal(str(o["q"][i])) / n; x["price"] = Decimal(str(p)); x.update(amount=x["price"] * x["qty"], weight_kg=x["unit_qty"] * f * x["qty"] if f and x["unit_qty"] else None, flags=[], presumed=False, cancel=None)
        yield from [x] * n

def make(day, got, old=None, old_file=None, vars_={}):
    """({품목: 공개 파일}, {품목: [이름, 분류, 하루 요약, {품종 코드: 이름}]}, {시장: [건수, 마지막 낙찰]}, 앞 값을 둔 시장, 입력 오류로 뺀 건수). 농산물 경매만.
    old는 같은 날 앞서 공개한 now.json, old_file(품목)은 그 품목 파일. 못 받았거나 줄 수가 크게 준 시장은 앞 값을 이어 쓴다"""
    got, dropped = typos(got); by, names, markets, kept = collections.defaultdict(list), {}, {}, []; was = old["markets"] if old and old.get("day") == day else {}
    for m in st.MARKETS:
        rows = [r for r in got.get(m, []) if r.get("trd_se") == "경매" and str(r.get("gds_lclsf_cd") or "").isdigit() and int(r["gds_lclsf_cd"]) < FARM and float(r.get("scsbd_prc") or 0) > 0 and float(r.get("qty") or 0) > 0]
        if m in was and len(rows) < was[m][0] * SHRINK: kept.append(m); markets[m] = was[m]; continue
        if not rows: continue
        markets[m] = [len(rows), max(str(r.get("scsbd_dt") or "")[:16] for r in rows)]
        for r in rows: i = f"{r['gds_lclsf_cd']}-{r['gds_mclsf_cd']}"; by[i].append(r); names.setdefault(i, [r.get("gds_mclsf_nm") or i, r.get("gds_lclsf_nm") or ""])
    if kept:
        for i, v in old["items"].items(): names.setdefault(i, v[:2]); by[i]
        with concurrent.futures.ThreadPoolExecutor(12) as x: before = dict(zip(old["items"], x.map(old_file, old["items"])))
    files, items = {}, {}
    for i in sorted(by):                                 # 한 품목씩 바꾸고 버린다. 하루치를 한꺼번에 바꾸면 메모리를 수백 MB 쓴다
        rows = [normal(r, vars_) for r in by.pop(i)] + [x for m in kept if i in before for x in unpack(before[i], m)]
        if rows: files[i] = bp.pack(rows); items[i] = [*names[i], bp.summary(rows), {x["s"]: x["variety_name"] for x in rows}]
    return files, items, markets, kept, dropped

def raw(base, k):
    for i in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(f"{base.rstrip('/')}/{k}", headers={"User-Agent": "nongsan-check"}), timeout=60) as r: return r.read()
        except urllib.error.HTTPError: raise
        except (OSError, http.client.HTTPException):
            if i == 2: raise
            time.sleep(2)

def read(base, k):
    try: return json.loads(raw(base, k))
    except urllib.error.HTTPError as e:
        if e.code == 404: return None
        raise

def home(day, at, files, items, ix, was, fetch, early):
    """오늘을 하루 더한 첫 화면 자료. 앞선 7거래일의 공개 파일과 함께 build_home에 넘겨 확정 자료와 같은 식으로 계산한다. 등급·크기가 없어 두 날 모두 그 칸을 빼고 견준다"""
    farm = lambda i: int(i[:2]) < FARM; seen = sorted({d for i, v in ix["items"].items() if farm(i) for d in v["days"]})[-7:]; use = [d for d in sorted(ix["days"]) if d >= seen[0]] if seen else []
    want = [(i, d) for i, v in ix["items"].items() if farm(i) for d in seen if d in v["days"]]
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp); put = lambda k, data: st.write_bytes(out / k, data)
        def one(k): put(f"d/{k[0]}/{k[1]}.json", fetch(f"d/{k[0]}/{k[1]}.{ix['days'][k[1]]['v']}.json"))
        with concurrent.futures.ThreadPoolExecutor(24) as x: list(x.map(one, want))
        for i, o in files.items(): put(f"d/{i}/{day}.json", bp.dump(o))
        all_ = {i: {"name": v["name"], "cat": v["cat"], "days": {d: v["days"][d] for d in seen if d in v["days"]}} for i, v in ix["items"].items() if farm(i)}
        for i, v in items.items(): all_.setdefault(i, {"name": v[0], "cat": v[1], "days": {}})["days"][day] = v[2]
        put("index.json", bp.dump({"built": ix["built"], "days": dict.fromkeys([*use, day], {}), "items": all_})); h = bh.build(out, tuple(k for k in bh.SPEC if k not in ("grade", "size")))
    # 당일 자료에 없는 분류(수산물 등)는 확정 값을 날짜와 함께 이어 보여 준다. 전국 합계와 오른·내린 품목 수에는 넣지 않는다
    h["items"].update({i: {**v, "day": was["day"], "skip": f"{was['day'][5:]} 확정 값(당일 자료 없음)"} for i, v in was["items"].items() if not farm(i)})
    if h["board"]["groups"] and was.get("board"): sea = next(g for g in was["board"]["groups"] if g["key"] == "sea"); h["board"]["groups"] = [{**sea, "day": was["day"]} if g["key"] == "sea" else g for g in h["board"]["groups"]]
    h["corps"] = {c: v for c, v in h["corps"].items() if c not in was["corps"]}; h["areas"] = [x for x in h["areas"] if x not in set(was["areas"])]      # 화면이 확정 자료의 것과 합친다
    if early:                                            # 아직 일부만 올라온 물량을 앞 거래일 전체와 견주면 폭락처럼 보인다. 가격은 같은 묶음끼리라 그대로 둔다
        for g in [h["board"], *h["board"]["groups"]]:
            if g.get("chg") and "day" not in g: g["chg"] = dict.fromkeys(g["chg"])
        for v in h["items"].values():
            if "day" not in v: v["vol"] = v["amt"] = None; v["trend"].pop("volavg", None)
        for v in [*h["markets"].values(), h["sum"]]: v["vol"] = None
    return h

def run(out=None, fetch=page, sleep=time.sleep):
    url = os.environ["DATA_URL"]; now = st.now(); day = now.date().isoformat(); at = now.isoformat(timespec="minutes")[:16]; cur = read(url, "current.json"); old = read(url, f"live/now.json?t={now:%H%M%S}"); old = old if old and old["day"] == day else None
    if cur["day"] >= day: print("이미 확정 자료가 있음"); return 0
    if not out and (now.hour, now.minute) < START: print("아침에 과일 경매까지 모인 뒤에 바꾼다"); return 0
    got, miss, calls = collect(day, fetch, sleep)
    if len(miss) == len(st.MARKETS): print("한 곳도 받지 못함, 호출", calls); return 1
    rel = f"releases/{cur['release']}"; ix, was = read(url, rel + "/index.json"), read(url, rel + "/home.json"); files, items, markets, kept, dropped = make(day, got, old, lambda i: read(url, f"live/d/{i}.json?v={old['at']}"), {i: v["vars"] for i, v in ix["items"].items()}); got = None
    n = sum(v[0] for v in markets.values()); least = was["board"]["trades"] * LEAST if was.get("board") else 0; gone = [m for m in miss if m not in kept]
    print(json.dumps({"날": day, "시장": len(markets), "품목": len(items), "건수": n, "호출": calls, "못 받은 시장": miss, "앞 값을 둔 시장": kept, "입력 오류로 뺀 건수": dropped}, ensure_ascii=False))
    if not n: print("오늘 올라온 경매가 없음. 바꾸지 않음"); return 1 if miss else 0
    if not out and not old and n < least: print(f"직전 거래일의 {LEAST:.0%}가 안 돼 아직 바꾸지 않음"); return 1 if miss else 0
    early = now.hour < SETTLE_HOUR; info = {"at": at, "until": max(v[1] for v in markets.values()), "early": early, "dropped": dropped}; h = home(day, at, files, items, ix, was, lambda k: raw(url, k), early); newest = ix["days"][max(ix["days"])]
    state = {"live": info, "missing": gone, "absent": {}, "markets": {}, "closed": [], "settled": False, "baseline_days": newest["baseline_days"], "collected": at, "changed": at}
    o = bp.dump({"v": 2, "day": day, "at": at, "markets": markets, "kept": kept, "state": state, "items": {i: [*v[:3], {s: x for s, x in v[3].items() if s not in ix["items"].get(i, {}).get("vars", {})}] for i, v in items.items()}, "home": h}); data = {f"live/d/{i}.json": bp.dump(p) for i, p in files.items()}
    print("화면 자료 KB", len(o) // 1024, "품목 파일", len(data), "개 KB", sum(map(len, data.values())) // 1024)
    if out:
        for k, v in {**data, "live/now.json": o}.items(): st.write_bytes(Path(out) / k, v)
    else:                                                # 품목 파일을 먼저. now.json이 바뀌기 전에는 화면이 새 파일을 찾지 않는다. 주소에 ?v=때 가 붙어 오래 두어도 섞이지 않는다
        import r2; b = r2.Bucket(os.environ["R2_PUBLIC_BUCKET"]); r2.many(lambda kv: b.put(kv[0], kv[1], "application/json; charset=utf-8", "public, max-age=86400"), list(data.items())); b.put("live/now.json", o, "application/json; charset=utf-8", "public, max-age=60")
    return 1 if gone else 0   # 앞 값이 남은 시장은 30분 뒤에 다시 받는다. 보여 줄 값이 아예 없는 시장이 있으면 공개는 하고 실패로 알린다

if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8"); a = sys.argv[1:]; sys.exit(run(a[a.index("--out") + 1] if "--out" in a else None))
