"""하루치 정산정보를 모아 품목별로 합쳐 저장한다.
사용: python scripts/collect.py [YYYY-MM-DD ...]   (생략하면 어제부터 7일 전까지. 일요일에는 30일 전까지)
- data/daily/<날짜>.json : 그날 품목별 요약 (목록 화면용, 가볍게)
- data/items/<품목>.json : 품목별 날짜 추이 + 시장·등급 나눔 (차트용)
- data/detail/<품목>/<YYYY-MM>.json : 크기·산지(시·도)·법인 나눔 (비교 화면용, 월별로 쪼갬)
- data/status.json       : 마지막 수집 결과 (갱신일 표시와 실패 점검용)
- data/collect_status.json : 날짜별 수집 상태와 시장별 행 수 (정정·누락 추적용)
- data/coverage/<YYYY-MM>.json : 날짜별 시장·법인 금액과 물량 (법인 누락·급감 감시용. 화면은 읽지 않음)
- data/quarantine/<날짜>.json : 중대한 이상 응답의 법인 합계와 이유. 승인하면 지운다
- data/partial/<날짜>.json : 일부 시장만 받은 날의 받은 시장 자료. 전국 합계가 아니므로 화면 자료와 섞지 않는다. 다 받으면 지운다
하루치 파일은 모두 임시 폴더에 쓴 뒤 한 묶음으로 바꾼다(origin_store.commit_files). 끊겼으면 --recover 로 정리한다.
수량 = unit_tot_qty(단위 합계), 가격 = 총금액 ÷ 수량 (가중평균). 품목의 단위가 여럿이면 금액이 가장 큰 단위만 센다."""
import json, sys, tempfile, time, datetime, collections
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_catalog as bc   # MARKETS, 품목 목록 다시 만들기
import guard
import origin_store as st    # API 호출과 오류 구분, 상태 이름

DATA = Path(__file__).resolve().parent.parent / "data"
KST = datetime.timezone(datetime.timedelta(hours=9))
SEL = ("whsl_mrkt_cd,gds_lclsf_cd,gds_mclsf_cd,corp_nm,grd_nm,sz_nm,plor_nm,unit_nm,unit_qty,unit_tot_qty,totprc,hgprc,lwprc")

PAGE = 1000      # 원천정보는 1만 행도 되지만 정산정보에서는 아직 확인하지 못했다 (한도 초과로 시험 못 함)

CALLS = 0        # 이번 실행에서 부른 횟수(다시 시도한 것 포함). 상태 파일에 적어 다른 컴퓨터에서도 하루 사용량을 알 수 있게 한다

def call_retry(day, cd, page, tries=6):
    # GitHub 서버(해외)에서는 API가 연결을 자주 끊어서(RemoteDisconnected) 길게 기다리며 다시 시도한다.
    # 일일 한도 초과(RateLimited)와 키 문제(Fatal)는 다시 해도 같으므로 바로 위로 올린다
    for i in range(tries):
        try:
            time.sleep(0.2)                          # 호출 사이 간격
            global CALLS; CALLS += 1; st.count_call("sale")
            return st.http_page("sale", day, cd, page, PAGE, SEL)
        except st.ApiError:
            if i == tries - 1:
                raise
            time.sleep(min(60, 5 * 2 ** i))

def fetch_market(day, cd):
    rows, page, last = [], 1, None
    while True:
        total, it = call_retry(day, cd, page)
        if it and it == last: raise st.ApiError(f"{page}쪽이 앞쪽과 같음")
        last = it
        rows += it
        if len(rows) >= total or not it:
            if len(rows) != total:                   # 받는 도중 자료가 바뀌었거나 쪽이 빠졌다
                raise st.ApiError(f"행 수 불일치 {len(rows)}/{total}")
            return rows
        page += 1

def f(x):
    try: return float(x)
    except (TypeError, ValueError): return 0.0

def add(d, k, q, a):
    v = d.setdefault(k or "미상", [0.0, 0.0]); v[0] += q; v[1] += a

def aggregate(rows):
    # 단위가 g인 행도 unit_tot_qty는 이미 kg으로 온다(2026-12-23 원천 44행 모두 확인). 상자 무게만 kg으로 바꿔 kg 행과 합친다
    rows = [{**x, "unit_nm": "kg", "unit_qty": f(x["unit_qty"]) / 1000} if x["unit_nm"] == "g" else x for x in rows]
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

def encode(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"), sort_keys=True).encode("utf-8")

def load(path, default):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default

class Batch:
    """바꿀 파일을 모아 두었다가 한 번에 바꾼다. 값이 그대로인 파일은 쓰지 않는다."""
    def __init__(self): self.new = {}
    def get(self, rel, default): return self.new[rel] if self.new.get(rel) is not None else load(DATA / rel, default)
    def put(self, rel, obj): self.new[rel] = obj                 # None이면 삭제
    def merge(self, rel, day, rec):
        """rec가 None이면 그날 기록을 지운다 (정정으로 거래가 사라진 품목)"""
        cur = self.get(rel, {"days": {}})
        if cur["days"].get(day) == rec: return
        if rec is None: del cur["days"][day]
        else: cur["days"][day] = rec
        self.put(rel, cur)
    def commit(self):
        files = {k: None if v is None else encode(v) for k, v in self.new.items()}
        files = {k: v for k, v in files.items() if (v is None and (DATA / k).exists()) or (v is not None and (not (DATA / k).exists() or (DATA / k).read_bytes() != v))}
        if files: st.commit_files(DATA, files)

def corp_totals(agg):
    """{"시장|법인": [금액, 물량]}. 품목마다 대표 단위만 더한 값이라 화면의 합계와 같은 기준이다"""
    out = {}
    for v in agg.values():
        for k, (q, a) in v.get("c", {}).items(): t = out.setdefault(k, [0, 0.0]); t[0] += a; t[1] = round(t[1] + q, 1)
    return out

def saved_corps(day):
    """저장본의 시장·법인 합계. 감시 파일이 생기기 전에 저장한 날은 상세 파일에서 다시 더한다"""
    if got := load(DATA / "coverage" / f"{day[:7]}.json", {}).get(day): return got
    return corp_totals({i: load(DATA / "detail" / i / f"{day[:7]}.json", {"days": {}})["days"].get(day, {}) for i in load(DATA / "daily" / f"{day}.json", {})})

def build_coverage():
    """이미 저장된 모든 날의 시장·법인 합계를 상세 파일에서 만든다 (호출 없음, 한 번만)"""
    out = {}
    for p in (DATA / "detail").glob("*/*.json"):
        for d, v in load(p, {})["days"].items():
            for k, t in corp_totals({"": v}).items(): c = out.setdefault(d[:7], {}).setdefault(d, {}).setdefault(k, [0, 0.0]); c[0] += t[0]; c[1] = round(c[1] + t[1], 1)
    b = Batch(); [b.put(f"coverage/{m}.json", v) for m, v in out.items()]; b.commit(); print("감시 파일", sum(map(len, out.values())), "일")

MIN_ROWS = 1000   # 평일은 1만 줄이 넘는다. 이보다 적으면 화면에 올리지 않는다. 휴장이라고 단정하지는 않는다
RECENT, DEEP = 7, 30   # 매일 최근 7일, 일요일에는 30일을 다시 받아 늦은 정산과 정정을 반영한다

def main():
    lock = st.lock(Path(tempfile.gettempdir()) / "nongsan-collect.lock")
    if not lock: print("다른 수집이 실행 중입니다."); sys.exit(2)
    if fixed := st.recover(DATA): print("지난 실행이 저장 도중 끊긴 것을 정리함:", fixed)
    if sys.argv[1:] == ["--recover"]: return
    if sys.argv[1:] == ["--coverage"]: return build_coverage()
    if sys.argv[1:2] == ["--approve"]:                # 격리한 응답을 사람이 확인한 뒤: collect.py --approve 날짜 "이유"
        if len(sys.argv) != 4 or not sys.argv[3].strip(): print("사용: --approve 날짜 이유"); sys.exit(2)
        sys.exit(0 if run_day(sys.argv[2], sys.argv[3]) else 1)
    now = datetime.datetime.now(KST)
    # 최근 날짜부터 받아야 한도에 걸려도 중요한 날이 먼저 남는다
    n = DEEP if now.weekday() == 6 else RECENT
    days = sys.argv[1:] or [(now - datetime.timedelta(days=k)).strftime("%Y-%m-%d") for k in range(1, n + 1)]
    if not sys.argv[1:]:                             # 지난번에 실패한 날도 함께 다시 받는다
        old = load(DATA / "collect_status.json", {})
        days += sorted((d for d, v in old.items() if v["state"] in ("partial", "api_error", "rate_limited", "suspect") and d not in days), reverse=True)[:7]
    ok = True
    try:
        for d in days: ok = run_day(d) and ok
    except (st.RateLimited, st.Fatal) as e:
        print("멈춤:", e); ok = False
    bc.write()                                       # 새로 거래된 품목을 목록에 바로 넣는다 (API 호출 없음)
    sys.exit(0 if ok else 1)

def record(b, day, state, **more):
    """날짜별 상태"""
    log = b.get("collect_status.json", {}); old = {k: v for k, v in log.get(day, {}).items() if k not in ("quarantine", "why", "trust")}
    log[day] = {**old, "state": state, "at": datetime.datetime.now(KST).strftime("%Y-%m-%d %H:%M"), "attempts": old.get("attempts", 0) + 1, **more}
    b.put("collect_status.json", log)

def run_day(day, approve=""):
    """성공하면 True. 일부만 받았거나 의심스러운 날은 저장된 자료를 그대로 두고 상태만 남긴다."""
    b = Batch(); run_at = datetime.datetime.now(KST).strftime("%Y-%m-%d %H:%M"); last = load(DATA / "collect_status.json", {}).get(day, {})
    rows, counts, failed = [], {}, []
    for cd in bc.MARKETS:
        try:
            r = fetch_market(day, cd)
        except st.ApiError as e:
            failed.append(cd); print("실패", cd, e); continue
        except st.RateLimited:
            record(b, day, "rate_limited"); b.commit(); raise
        rows += r; counts[cd] = len(r)
    empty = [c for c, n in counts.items() if not n]
    print(f"{day}: 줄 {len(rows)}, 자료 없는 시장 {len(empty)}, 실패 시장 {len(failed)}")
    status = {"date": day, "rows": len(rows), "empty_markets": empty, "failed_markets": failed, "run_at": run_at}
    def finish(state, ok, **more):
        status["ok"] = ok; status["calls"] = CALLS; b.put("status_last_run.json", status); record(b, day, state, failed=failed, **more); b.commit(); return ok
    agg = aggregate(rows); corps = corp_totals(agg); had = (DATA / "daily" / f"{day}.json").exists()
    if failed:                                       # 받은 시장만 따로 둔다. 전국 합계로 쓰지 않는다
        if len(failed) < len(bc.MARKETS):
            b.put(f"partial/{day}.json", {"date": day, "at": run_at, "missing_markets": failed, "markets": counts, "items": {k: {n: v[n] for n in ("u", "m")} for k, v in agg.items()}})
        return finish("api_error" if len(failed) == len(bc.MARKETS) else "partial", False)
    level, why = guard.risk(saved_corps(day), corps) if had else ("first", [])
    why = why if level == "major" else []
    why += [f"받던 시장이 비어 옴 {st.MARKETS.get(c, c)}" for c in empty if last.get("markets", {}).get(c)]
    if had and len(rows) < MIN_ROWS: why.append(f"행이 {len(rows)}개뿐")
    sig = st.sha(encode(agg))
    if why and not (approve and last.get("quarantine", {}).get("sha256") == sig):
        # 중대한 이상 응답은 격리한다. 며칠을 반복해도 자동으로 받아들이지 않는다 (--approve 날짜)
        s = last.get("quarantine", {}); s = s if s.get("sha256") == sig else {"sha256": sig, "first_at": run_at, "seen": []}
        b.put(f"quarantine/{day}.json", {"date": day, "at": run_at, "reasons": why, "corps": corps}); print("격리, 기존 자료 유지:", why[:5])
        return finish("suspect", False, why=why, quarantine={**s, "seen": sorted({*s["seen"], run_at[:10]})})
    if len(rows) < MIN_ROWS:
        print("거래가 적거나 없어 화면에 올리지 않음"); return finish("sparse" if rows else "empty", True, rows=len(rows), markets=counts)
    old = load(DATA / "daily" / f"{day}.json", {}); new = {k: {n: v[n] for n in ("u", "q", "a", "hi", "lo")} for k, v in agg.items()}
    for item in agg.keys() | old.keys():             # 정정으로 사라진 품목은 그날 기록도 지운다
        rec = agg.get(item)
        b.merge(f"items/{item}.json", day, rec and {n: rec[n] for n in ("u", "q", "a", "hi", "lo", "m", "g")})
        b.merge(f"detail/{item}/{day[:7]}.json", day, rec and {n: rec[n] for n in ("z", "p", "c")})
    b.put(f"daily/{day}.json", new); b.put("dates.json", sorted({p.stem for p in (DATA / "daily").glob("*.json")} | {day}))
    cover = b.get(f"coverage/{day[:7]}.json", {}); cover[day] = corps; b.put(f"coverage/{day[:7]}.json", cover); b.put(f"partial/{day}.json", None); b.put(f"quarantine/{day}.json", None)
    total = lambda d: sum(v["a"] for v in d.values()); past = {p.stem: c for p in sorted((DATA / "daily").glob("*.json"))[-70:] if p.stem != day and (c := saved_corps(p.stem))}
    trust = guard.assess(day, corps, past, checked_at=run_at)
    more = {"changed_at": run_at, "amount_before": total(old), "amount_after": total(new)} if old and new != old else {}
    if approve: more["approved"] = last.get("approved", []) + [{"at": run_at, "reason": approve, "risk": why}]
    # 전국 합계와 시장별 신뢰 상태를 따로 남긴다. 정상·정정 대기 시장은 적지 않는다
    more["trust"] = {"national": trust["national"], "baseline": trust["baseline"], "markets": {m: v for m, v in trust["markets"].items() if v["state"] not in ("OK", "PENDING")}}
    if more["trust"]["markets"]: print("전국 상태:", trust["text"], {st.MARKETS[m]: v["reasons"] for m, v in list(more["trust"]["markets"].items())[:5]})
    status["items"] = len(agg)
    if day >= load(DATA / "status.json", {}).get("date", ""):       # 과거를 채울 때 '마지막 갱신일'이 뒤로 가지 않게
        b.put("status.json", {"date": day, "items": len(agg), "run_at": run_at})
    print("저장 품목", len(agg), "정정 반영" if "changed_at" in more else "")
    return finish("pending" if not st.settled(day, run_at) else "ok", True, rows=len(rows), markets=counts, first_at=last.get("first_at", run_at), **more)

if __name__ == "__main__":
    main()
