"""하루치 정산정보를 모아 품목별로 합쳐 저장한다.
사용: python scripts/collect.py [YYYY-MM-DD]   (생략하면 한국 시간 어제)
- data/daily/<날짜>.json : 그날 품목별 요약 (목록 화면용, 가볍게)
- data/items/<품목>.json : 품목별 날짜 추이 + 시장·등급 나눔 (차트용)
- data/detail/<품목>/<YYYY-MM>.json : 크기·산지(시·도)·법인 나눔 (비교 화면용, 월별로 쪼갬)
- data/status.json       : 마지막 수집 결과 (갱신일 표시와 실패 점검용)
수량 = unit_tot_qty(단위 합계), 가격 = 총금액 ÷ 수량 (가중평균). 품목의 단위가 여럿이면 금액이 가장 큰 단위만 센다."""
import json, sys, time, datetime, collections, http.client
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_catalog as bc   # 키 읽기, call(), MARKETS 재사용

DATA = Path(__file__).resolve().parent.parent / "data"
KST = datetime.timezone(datetime.timedelta(hours=9))
SEL = ("whsl_mrkt_cd,gds_lclsf_cd,gds_mclsf_cd,corp_nm,grd_nm,sz_nm,plor_nm,unit_nm,unit_qty,unit_tot_qty,totprc,hgprc,lwprc")

def call_retry(params, tries=6):
    # GitHub 서버(해외)에서는 API가 연결을 자주 끊어서(RemoteDisconnected) 길게 기다리며 다시 시도한다
    for i in range(tries):
        try:
            time.sleep(0.2)                          # 호출 사이 간격
            return bc.call(params)
        except (OSError, http.client.HTTPException, KeyError, ValueError):   # URLError·시간초과·연결끊김 포함
            if i == tries - 1:
                raise
            time.sleep(min(60, 5 * 2 ** i))

def fetch_market(day, cd):
    rows, page = [], 1
    while True:
        b = call_retry({"pageNo": page, "numOfRows": 1000, "returnType": "json", "selectable": SEL,
                        "cond[trd_clcln_ymd::EQ]": day, "cond[whsl_mrkt_cd::EQ]": cd})
        it = (b.get("items") or {}).get("item") or []
        rows += [it] if isinstance(it, dict) else it
        if page * 1000 >= int(b["totalCount"]) or not it:
            return rows
        page += 1

def f(x):
    try: return float(x)
    except (TypeError, ValueError): return 0.0

def add(d, k, q, a):
    v = d.setdefault(k or "미상", [0.0, 0.0]); v[0] += q; v[1] += a

def aggregate(rows):
    per = collections.defaultdict(lambda: collections.defaultdict(list))   # 품목 -> 단위 -> 행들
    for x in rows:
        per[f'{x["gds_lclsf_cd"]}-{x["gds_mclsf_cd"]}'][x["unit_nm"]].append(x)
    out = {}
    for item, units in per.items():
        unit = max(units, key=lambda u: sum(f(x["totprc"]) for x in units[u]))
        rs = units[unit]
        q = sum(f(x["unit_tot_qty"]) for x in rs); a = sum(f(x["totprc"]) for x in rs)
        if q <= 0 or a <= 0:
            continue
        hi = max(f(x["hgprc"]) / f(x["unit_qty"]) for x in rs if f(x["unit_qty"]) > 0 and f(x["hgprc"]) > 0)
        lows = [f(x["lwprc"]) / f(x["unit_qty"]) for x in rs if f(x["unit_qty"]) > 0 and f(x["lwprc"]) > 0]
        m, g, z, p, c = {}, {}, {}, {}, {}
        for x in rs:
            qq, aa = f(x["unit_tot_qty"]), f(x["totprc"])
            add(m, x["whsl_mrkt_cd"], qq, aa); add(g, x["grd_nm"], qq, aa); add(z, x["sz_nm"], qq, aa)
            add(p, (x["plor_nm"] or "미상").split()[0], qq, aa); add(c, f'{x["whsl_mrkt_cd"]}|{x["corp_nm"]}', qq, aa)
        r = lambda d: {k: [round(v[0], 1), round(v[1])] for k, v in d.items()}
        out[item] = {"u": unit, "q": round(q, 1), "a": round(a), "hi": round(hi), "lo": round(min(lows)) if lows else 0,
                     "m": r(m), "g": r(g), "z": r(z), "p": r(p), "c": r(c)}
    return out

def dump(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":"), sort_keys=True), encoding="utf-8")

def write_dates():
    """화면이 최근 영업일을 찾도록 저장된 날짜 목록을 만든다"""
    days = sorted(p.stem for p in (DATA / "daily").glob("*.json"))
    dump(DATA / "dates.json", days)

def merge(path, day, rec):
    cur = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {"days": {}}
    cur["days"][day] = rec
    dump(path, cur)

def main():
    if len(sys.argv) > 1:
        days = sys.argv[1:]
    else:   # 늦게 들어오는 정산이 있어 어제와 그제를 매번 다시 받는다
        now = datetime.datetime.now(KST)
        days = [(now - datetime.timedelta(days=n)).strftime("%Y-%m-%d") for n in (2, 1)]
    results = [run_day(d) for d in days]
    sys.exit(0 if all(results) else 1)

MIN_ROWS = 1000   # 평일은 1만 줄이 넘는다. 이보다 적으면 휴장일에 낀 몇 건으로 보고 저장하지 않는다

def run_day(day):
    rows, empty, failed = [], [], []
    for cd in bc.MARKETS:
        try:
            r = fetch_market(day, cd)
        except Exception as e:                       # 키가 담길 수 있는 원문은 찍지 않고 종류만 남긴다
            failed.append(cd); print("실패", cd, type(e).__name__); continue
        (rows.extend(r) if r else empty.append(cd))
    print(f"{day}: 줄 {len(rows)}, 자료 없는 시장 {len(empty)}, 실패 시장 {len(failed)}")
    status = {"date": day, "rows": len(rows), "empty_markets": empty, "failed_markets": failed,
              "run_at": datetime.datetime.now(KST).strftime("%Y-%m-%d %H:%M")}
    if failed:                                       # 일부만 받은 날은 저장하지 않고 실패로 끝낸다 (다음 실행에서 다시 받음)
        status["ok"] = False; dump(DATA / "status_last_run.json", status); return False
    if len(rows) < MIN_ROWS:                         # 휴장일
        status["ok"] = True; status["closed"] = True; dump(DATA / "status_last_run.json", status); print("휴장일로 보고 저장 안 함"); return True
    agg = aggregate(rows)
    dump(DATA / "daily" / f"{day}.json", {k: {n: v[n] for n in ("u", "q", "a", "hi", "lo")} for k, v in agg.items()})
    for item, rec in agg.items():
        merge(DATA / "items" / f"{item}.json", day, {n: rec[n] for n in ("u", "q", "a", "hi", "lo", "m", "g")})
        merge(DATA / "detail" / item / f"{day[:7]}.json", day, {n: rec[n] for n in ("z", "p", "c")})
    write_dates()
    status.update({"ok": True, "items": len(agg)})
    dump(DATA / "status_last_run.json", status)
    prev = DATA / "status.json"
    last = json.loads(prev.read_text(encoding="utf-8")).get("date", "") if prev.exists() else ""
    if day >= last:                                  # 과거를 채울 때 '마지막 갱신일'이 뒤로 가지 않게
        dump(prev, {"date": day, "items": len(agg), "run_at": status["run_at"]})
    print("저장 품목", len(agg)); return True

if __name__ == "__main__":
    main()
