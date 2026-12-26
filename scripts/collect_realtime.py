"""실시간 경매(katRealTime2)에서 처음 낙찰가를 정한 날짜만 시험으로 받는다. 예약 등록은 하지 않는다.
원천(katOrigin)은 나중에 고쳐진 마지막 값만 갖고 있어, 처음 값을 남기려면 고쳐지기 전에 받아 두어야 한다.
받을 때마다 앞의 것과 견줘 달라졌을 때만 새 파일로 남긴다. 있던 파일은 고치지 않는다.
호출은 원천·정산 수집기와 같은 장부(checkpoints/budget.json)에 더하고, 429가 오면 그날은 멈춘다.
사용: python -X utf8 scripts/collect_realtime.py --day 2026-12-24 --market 110001 --corp 11000102 --item 08-04 [--max-calls 20]"""
import argparse, collections, datetime, gzip, json, sys, urllib.error, urllib.parse, urllib.request, http.client
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import origin_store as st

SOURCE, URL = "realtime", "https://apis.data.go.kr/B552845/katRealTime2/trades2"
MAX_DAYS = 14                                         # 시험 수집의 한 번 한계. 과거를 크게 받는 데 쓰지 않는다
clean = lambda v: str(v or "").strip()
rkey = lambda r: (clean(r.get("spm_no")), clean(r.get("auctn_seq")))

def folder(day, market, corp, item):
    return st.ROOT / "raw" / SOURCE / day[:4] / day[5:7] / day[8:] / f"{market}_{corp}_{item}"

def snapshots(day, market, corp, item):
    """받은 차례대로 [(받은 때, 행 목록)]"""
    out = []
    for p in sorted(folder(day, market, corp, item).glob("*.jsonl.gz")):
        with gzip.open(p, "rt", encoding="utf-8") as f: out.append((p.name.split(".")[0], [json.loads(x) for x in f]))
    return out

def first_prices(day, market, corp, item):
    """{(원표, 순번): 처음 본 단가}. 같은 짝이 한 번에 두 줄이면 어느 줄인지 몰라 뺀다"""
    out, bad = {}, set()
    for _, rows in snapshots(day, market, corp, item):
        n = collections.Counter(map(rkey, rows)); bad |= {k for k, c in n.items() if c > 1}
        for r in rows: out.setdefault(rkey(r), float(r.get("scsbd_prc") or 0))
    return {k: v for k, v in out.items() if k not in bad and v > 0}

def save(day, market, corp, item, rows, at=None):
    """달라진 것이 있을 때만 새로 적는다. 돌려주는 값: 새로 적었나"""
    data = st.encode(sorted(rows, key=lambda r: json.dumps(r, ensure_ascii=False, sort_keys=True))); old = sorted(folder(day, market, corp, item).glob("*.jsonl.gz"))
    if old and old[-1].read_bytes() == data: return False
    p = folder(day, market, corp, item) / f"{at or st.now().strftime('%Y%m%dT%H%M%S')}.jsonl.gz"
    if p.exists(): raise st.ApiError("같은 때의 파일이 이미 있음")
    st.write_bytes(p, data); return True

def page(day, market, corp, item, no, size=1000):
    a, b = item.split("-"); q = {"serviceKey": st.key(), "returnType": "json", "pageNo": no, "numOfRows": size, "cond[trd_clcln_ymd::EQ]": day, "cond[whsl_mrkt_cd::EQ]": market, "cond[corp_cd::EQ]": corp, "cond[gds_lclsf_cd::EQ]": a, "cond[gds_mclsf_cd::EQ]": b}
    try:
        with urllib.request.urlopen(URL + "?" + urllib.parse.urlencode(q, safe="[]:"), timeout=60) as r: text = r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:               # 주소에 키가 있으므로 오류 내용에 주소를 적지 않는다
        body = e.read().decode("utf-8", "replace")
        if e.code == 429: st.note_limit(SOURCE, 429, e.headers or {}, body); raise st.RateLimited("HTTP 429") from None
        raise (st.Fatal if e.code in (401, 403) else st.ApiError)(f"HTTP {e.code}") from None
    except (OSError, http.client.HTTPException) as e: raise st.ApiError(type(e).__name__) from None
    return st.parse_body(text)

def collect(day, market, corp, item, fetch=page, budget=20):
    """(행 목록, 호출 수). 쪽을 다 받지 못하면 아무것도 저장하지 않도록 예외를 낸다"""
    out, n = [], 0
    while True:
        if n >= budget: raise st.Stop("정한 호출 수에 닿음")
        st.count_call(SOURCE); n += 1; total, rows = fetch(day, market, corp, item, n); out += rows
        if len(out) >= total or not rows: break
    if len(out) != total: raise st.ApiError(f"건수가 다름 {len(out)}/{total}")
    return out, n

def main(argv=None):
    p = argparse.ArgumentParser(); p.add_argument("--day", action="append", required=True); p.add_argument("--market", default="110001"); p.add_argument("--corp", required=True); p.add_argument("--item", required=True); p.add_argument("--max-calls", type=int, default=20); a = p.parse_args(argv)
    if len(a.day) > MAX_DAYS: sys.exit(f"한 번에 {MAX_DAYS}일까지만 받습니다")
    for d in a.day: datetime.date.fromisoformat(d)
    left = a.max_calls
    for d in a.day:
        try: rows, n = collect(d, a.market, a.corp, a.item, budget=left)
        except (st.RateLimited, st.Fatal, st.Stop) as e: print(f"{d} 멈춤: {e}"); return 1
        except st.ApiError as e: print(f"{d} 받지 못함: {e}"); return 1
        left -= n; print(d, len(rows), "줄", f"호출 {n}", "새로 적음" if rows and save(d, a.market, a.corp, a.item, rows) else "달라진 것 없음" if rows else "자료 없음")
    return 0

if __name__ == "__main__": sys.exit(main())
