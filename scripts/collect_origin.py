"""경매원천정보(katOrigin)를 필드 전부 그대로 저장소 밖에 모은다. 과거 채우기도 이 프로그램으로 한다.

  python scripts/collect_origin.py --recent 7                       최근 7일 다시 확인 (정정 반영)
  python scripts/collect_origin.py --date 2026-12-23 --market 110001
  python scripts/collect_origin.py --from 2026-01-01 --to 2026-12-24 --max-calls 8000   과거 채우기. 멈추면 같은 명령을 다시
  python scripts/collect_origin.py --retry-failed                   실패로 남은 시장만
  python scripts/collect_origin.py --quarantine                     격리된 이상 응답 보기
  python scripts/collect_origin.py --approve 2026-12-23 110001 --reason "확인한 내용"   다시 받아 똑같을 때만 반영
  python scripts/collect_origin.py --verify                         저장 파일 무결성 검사 (호출 없음)
  --dry-run 을 붙이면 호출 없이 남은 작업과 예상 호출 횟수만 보여 준다. --source sale 은 정산정보를 같은 방식으로 받는다(비교용).

끝난 코드: 0 모두 정상, 1 실패 남음, 2 설정 오류, 3 한도·시간·디스크로 멈춤"""
import argparse, collections, datetime, os, shutil, sys, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import origin_store as st, guard

DAILY_CAP = 9000        # 개발계정 하루 10,000회에서 남겨 두는 여유
GIVE_UP = 3             # 처음부터 이만큼 잇달아 연결되지 않으면 그만둔다(HTTP 오류는 연결은 된 것). 2026-12-31 원천에 닿지 못한 GitHub 컴퓨터가 시장마다 7분씩 2시간 넘게 기다려 다음 실행까지 막았다
PAGE = 10000            # 2026-12-25 실측으로 확인한 크기


class Budget:
    """호출 횟수·시간·디스크 한계. 하루 호출 수는 파일에 남겨 여러 번 실행해도 합산한다."""
    def __init__(self, source, max_calls, max_seconds, min_free_gb):
        self.path = st.ROOT / "checkpoints" / "budget.json"
        self.source, self.max_calls, self.t0 = source, max_calls, time.time()
        self.max_seconds, self.min_free, self.calls = max_seconds, min_free_gb * 1e9, 0
        self.log = st.read_json(self.path) or {}

    def used_today(self):
        return self.log.get(st.now().strftime("%Y-%m-%d"), {}).get(self.source, 0)

    def spend(self):
        self.log = st.read_json(self.path) or {}      # 함께 도는 다른 수집기가 더한 수를 지우지 않게 다시 읽는다
        if self.calls >= self.max_calls: raise st.Stop(f"이번 실행 호출 한도 {self.max_calls}회")
        if self.used_today() >= DAILY_CAP: raise st.Stop(f"하루 안전 한도 {DAILY_CAP}회")
        if time.time() - self.t0 > self.max_seconds: raise st.Stop(f"실행 시간 한도 {self.max_seconds}초")
        if shutil.disk_usage(st.ROOT).free < self.min_free: raise st.Stop("디스크 여유 공간 부족")
        day = self.log.setdefault(st.now().strftime("%Y-%m-%d"), {})
        day[self.source] = day.get(self.source, 0) + 1
        self.calls += 1
        st.write_json(self.path, self.log)


def call_page(source, day, market, page, budget, fetch=st.http_page, tries=4, sleep=time.sleep):
    for i in range(tries):
        budget.spend()
        try:
            return fetch(source, day, market, page, PAGE)
        except st.ApiError:                  # RateLimited·Fatal·Stop은 그대로 위로 올라간다
            if i == tries - 1: raise
            sleep(5 * 2 ** i)

def fetch_market(source, day, market, budget, **kw):
    """totalCount와 받은 행이 맞을 때만 돌려준다. 받는 도중 자료가 바뀌면 처음부터 한 번 더 받는다."""
    why, first = "", None
    for _ in range(2):
        rows, total, page = [], None, 1
        while True:
            t, items = call_page(source, day, market, page, budget, **kw)
            if total is not None and t != total:
                why = "받는 도중 totalCount 변경"; break
            total = t; rows += items
            if len(rows) >= total or not items:
                why = "" if len(rows) == total else f"행 수 불일치 {len(rows)}/{total}"; break
            page += 1
        if not why and page > 1:
            c = collections.Counter(tuple(sorted((k, str(v)) for k, v in r.items())) for r in rows)
            # 쪽이 겹쳤을 수 있어 한 번 더 받는다. 두 번 똑같으면 원천에 원래 같은 행이 있는 것이다
            if max(c.values(), default=0) > 1 and c != first: why, first = "쪽 사이 같은 행 중복", c
        if not why and any(r.get("trd_clcln_ymd") != day or r.get("whsl_mrkt_cd") != market for r in rows):
            why = "요청과 다른 날짜·시장 행"
        if not why:
            return rows
    raise st.ApiError(why)


def corps_of(rows):
    out = {}
    for r in rows: v = out.setdefault(f'{r.get("whsl_mrkt_cd")}|{r.get("corp_nm")}', [0.0, 0]); v[0] += float(r.get("totprc") or 0); v[1] += 1
    return out

def content_sha(rows):
    """날짜를 뺀 내용. 다른 날 자료가 잘못 돌아온 것을 찾는다"""
    return st.sha("\n".join(sorted(st.json.dumps({k: v for k, v in r.items() if k != "trd_clcln_ymd"}, ensure_ascii=False, sort_keys=True) for r in rows)).encode("utf-8"))

def trades(rows):
    """줄 순서와 mdfcn_dt를 뺀 내용. 원천은 거래를 고치지 않고도 밤마다 수정 시각을 새로 찍는다(2026-12-31: 다시 저장된 724개 중 576개가 내용은 같았다)"""
    return collections.Counter(st.json.dumps({k: v for k, v in r.items() if k != "mdfcn_dt"}, ensure_ascii=False, sort_keys=True) for r in rows)

def quarantine_path(source, day, market, sha): return st.ROOT / "quarantine" / source / day / f"{market}_{sha[:12]}.jsonl.gz"

def save_market(source, day, market, rows, calls=0, approve=""):
    """상태 기록을 돌려준다. 바뀐 행은 예전 내용까지 history에 남긴다.
    중대한 이상 응답은 격리하고 기존 정상본을 지킨다. 몇 번을 반복해도 approve(승인 이유) 없이는 반영하지 않는다."""
    m = st.manifest(source, day); old = m["markets"].get(market, {}); at = st.now().isoformat(timespec="seconds")
    rec = {**old, "checked_at": at, "attempts": old.get("attempts", 0) + 1, "calls": old.get("calls", 0) + calls}
    had, path, files = old.get("rows", 0), st.raw_path(source, day, market), {}
    before = st.read_raw(source, day, market) if had else []
    if before and trades(before) == trades(rows): rows, data = before, path.read_bytes()      # 다시 압축하면 컴퓨터마다 바이트가 달라 지문이 바뀌므로 파일을 그대로 쓴다
    else: data = st.encode(rows)
    sig = st.sha(data); same_as = content_sha(rows) if len(rows) > 5 else ""
    level, why = guard.risk(corps_of(before), corps_of(rows)) if had else ("first", [])
    if had and rows and len(rows) <= had * 0.5: level = "major"; why = why + [f"행 수 {had}→{len(rows)}"]
    twin = next((d for n in range(1, 8) if same_as and st.manifest(source, d := (datetime.date.fromisoformat(day) - datetime.timedelta(n)).isoformat())["markets"].get(market, {}).get("content_sha") == same_as), None)
    if twin: level = "major"; why = why + [f"{twin}과 내용이 같음"]
    if level == "major" and not approve:
        s = old.get("quarantine", {}); s = s if s.get("sha256") == sig else {"sha256": sig, "first_at": at, "seen": []}
        rec.update(state="suspect", note="; ".join(why[:5]) + ". 격리하고 기존 자료 유지", quarantine={**s, "last_at": at, "rows": len(rows), "reasons": why, "seen": sorted({*s["seen"], at[:10]})})
        files[quarantine_path(source, day, market, sig).relative_to(st.ROOT)] = data
    else:
        if approve: rec["approved"] = old.get("approved", []) + [{"at": at, "sha256": sig, "reason": approve, "risk": why}]
        if sig != old.get("sha256") and before:
            line = lambda r: st.json.dumps(r, ensure_ascii=False, sort_keys=True)
            a, b = (collections.Counter(map(line, x)) for x in (before, rows))
            gone, new = list((a - b).elements()), list((b - a).elements())
            if gone or new:                           # 순서만 바뀐 경우는 정정이 아니다
                diff = [{"op": "-", "row": st.json.loads(x)} for x in gone] + [{"op": "+", "row": st.json.loads(x)} for x in new]
                files[st.history_path(source, day, market, at).relative_to(st.ROOT)] = st.encode(diff)
                rec["changes"] = old.get("changes", []) + [{"at": at, "level": level, "removed": len(gone), "added": len(new), "previous_sha256": old.get("sha256"), "source_modified_before": old.get("source_modified_max")}]
        if sig != old.get("sha256") and (rows or before): files[path.relative_to(st.ROOT)] = data; rec["changed_at"] = at
        rec.update(state="ok" if rows else "empty", rows=len(rows))
        if rows or before:
            rec.update(sha256=sig, content_sha=same_as, bytes=len(data), last_at=at, first_at=old.get("first_at", at),
                       source_modified_max=max((r.get("mdfcn_dt") or "" for r in rows), default=""), fields=sorted({k for r in rows for k in r}))
        rec.pop("note", None); rec.pop("quarantine", None)
    m["markets"][market] = rec
    files[st.manifest_path(source, day).relative_to(st.ROOT)] = st.json.dumps(m, ensure_ascii=False, indent=1, sort_keys=True).encode("utf-8")
    st.commit_files(st.ROOT, files)                   # 원본·이력·상태를 한 묶음으로 바꾼다
    return rec

def approve(source, day, market, reason, budget, fetch=st.http_page, sleep=time.sleep):
    """격리한 응답을 사람이 승인한다. 지금 다시 받아 격리본과 똑같을 때만 반영한다. 이전 자료는 history에 남는다."""
    q = st.manifest(source, day)["markets"].get(market, {}).get("quarantine")
    if not q: return "격리된 응답이 없습니다"
    if not reason.strip(): return "승인 이유(--reason)를 적어야 합니다"
    n = budget.calls; rows = fetch_market(source, day, market, budget, fetch=fetch, sleep=sleep)
    if st.sha(st.encode(rows)) != q["sha256"]: return "지금 다시 받은 응답이 격리본과 다릅니다. 승인하지 않았습니다"
    save_market(source, day, market, rows, budget.calls - n, reason); return ""

def quarantined(source):
    return [(p.stem, c, v["quarantine"]) for p in sorted((st.ROOT / "metadata" / source).glob("*.json")) for c, v in st.read_json(p)["markets"].items() if v.get("quarantine")]

def mark(source, day, market, state, note):
    """실패 기록. 예전에 받은 행 수·해시는 그대로 둔다."""
    m = st.manifest(source, day)
    old = m["markets"].get(market, {})
    m["markets"][market] = {**old, "attempts": old.get("attempts", 0) + 1, "failures": old.get("failures", 0) + 1, "state": state, "note": note, "checked_at": st.now().isoformat(timespec="seconds")}
    st.write_json(st.manifest_path(source, day), m)


def is_done(source, day, market, recheck, man=None):
    rec = (man or st.manifest(source, day))["markets"].get(market, {})
    if rec.get("state") not in ("ok", "empty", "closed"):
        return False
    if rec["checked_at"][:10] == st.now().strftime("%Y-%m-%d"):
        return True
    return not recheck and st.settled(day, rec["checked_at"])

def dates_between(a, b):
    a, b = datetime.date.fromisoformat(a), datetime.date.fromisoformat(b)
    return [(b - datetime.timedelta(n)).isoformat() for n in range((b - a).days + 1)]     # 최근 날짜부터

def plan(args):
    today = st.now().date()
    if args.retry_failed:
        out = []
        for p in sorted((st.ROOT / "metadata" / args.source).glob("*.json"), reverse=True):
            out += [(p.stem, c) for c, v in st.read_json(p)["markets"].items() if v["state"] not in ("ok", "empty", "closed")]
        return [t for t in out if not args.market or t[1] in args.market]
    if args.recent: days = dates_between((today - datetime.timedelta(args.recent)).isoformat(), (today - datetime.timedelta(1)).isoformat())
    elif args.start: days = dates_between(args.start, args.end or args.start)
    else: days = args.date or []
    out = []
    for d in days:
        man = st.manifest(args.source, d)
        out += [(d, c) for c in args.market or st.MARKETS
                if args.force or not is_done(args.source, d, c, bool(args.recent) or args.recheck, man)]
    return out


def verify(source):
    bad = n = 0
    for p in sorted((st.ROOT / "metadata" / source).glob("*.json")):
        for c, v in st.read_json(p)["markets"].items():
            if not v.get("rows"): continue
            n += 1; f = st.raw_path(source, p.stem, c)
            if not f.exists() or st.sha(f.read_bytes()) != v["sha256"] or len(st.read_raw(source, p.stem, c)) != v["rows"]:
                bad += 1; print("손상:", p.stem, c)
    print(f"무결성 검사 {n}개 파일, 손상 {bad}개")
    return bad

def acquire_lock():
    return st.lock(st.ROOT / "checkpoints" / "collect.lock")

def run(tasks, source, budget, fetch=st.http_page, sleep=time.sleep):
    failed, stop, i = [], "", 0
    by_day = collections.Counter(d for d, _ in tasks); seen = collections.Counter()
    for i, (day, mk) in enumerate(tasks):
        try:
            n = budget.calls; got = fetch_market(source, day, mk, budget, fetch=fetch, sleep=sleep)
            rec = save_market(source, day, mk, got, budget.calls - n)
            if rec["state"] == "suspect": failed.append((day, mk, rec["note"]))
        except st.RateLimited as e:
            mark(source, day, mk, "rate_limited", str(e)); stop = str(e); break
        except (st.Stop, st.Fatal) as e:
            stop = str(e); break
        except st.ApiError as e:
            mark(source, day, mk, "api_error", str(e)); failed.append((day, mk, str(e)))
            if len(failed) == i + 1 == GIVE_UP and not any(x[2].startswith("HTTP") for x in failed): stop = f"처음 {GIVE_UP}곳을 모두 받지 못해 원천에 연결되지 않는 것으로 봄"; break
        seen[day] += 1
        if seen[day] == by_day[day]:
            m = st.manifest(source, day)["markets"]
            print(f"{day} {st.STATES[st.day_state(st.manifest(source, day))]} 행 {sum(v.get('rows', 0) for v in m.values()):,} "
                  f"| 호출 {budget.calls} | {i + 1}/{len(tasks)} 작업 | {int(time.time() - budget.t0)}초", flush=True)
    else:
        i = len(tasks)
    left = tasks[i:]
    st.write_json(st.ROOT / "checkpoints" / f"{source}_last_run.json",
                  {"at": st.now().isoformat(timespec="seconds"), "calls": budget.calls, "used_today": budget.used_today(), "stopped": stop,
                   "failed": failed, "remaining": len(left), "remaining_dates": sorted({d for d, _ in left})})
    log = st.ROOT / "checkpoints" / "runs.jsonl"
    with open(log, "a", encoding="utf-8") as f:       # 실행마다 한 줄. 지우지 않고 쌓는다
        f.write(st.json.dumps({"at": st.now().isoformat(timespec="seconds"), "source": source, "tasks": len(tasks), "calls": budget.calls, "seconds": int(time.time() - budget.t0), "failed": len(failed), "remaining": len(left), "stopped": stop}, ensure_ascii=False) + "\n")
    if failed: print("실패", len(failed), failed[:10])
    if stop: print(f"멈춤: {stop}. 남은 작업 {len(left)}개. 같은 명령을 다시 실행하면 이어서 받습니다.")
    return 3 if stop else 1 if failed else 0

def main(argv=None):
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("--source", choices=st.SERVICES, default="origin")
    a.add_argument("--date", nargs="+"); a.add_argument("--from", dest="start"); a.add_argument("--to", dest="end")
    a.add_argument("--recent", type=int); a.add_argument("--market", nargs="+", choices=st.MARKETS)
    for x in ("--retry-failed", "--recheck", "--force", "--dry-run", "--verify"): a.add_argument(x, action="store_true")
    a.add_argument("--max-calls", type=int, default=2000); a.add_argument("--max-seconds", type=int, default=3600)
    a.add_argument("--min-free-gb", type=float, default=5)
    a.add_argument("--quarantine", action="store_true", help="격리된 응답 목록"); a.add_argument("--approve", nargs=2, metavar=("날짜", "시장코드")); a.add_argument("--reason", default="")
    args = a.parse_args(argv)
    st.ROOT.mkdir(parents=True, exist_ok=True)
    if args.verify: return 1 if verify(args.source) else 0
    if args.quarantine:
        for d, c, q in quarantined(args.source): print(d, st.MARKETS[c], c, f"{q['rows']}행, 같은 응답 {len(q['seen'])}일 ({q['first_at'][:10]}부터):", "; ".join(q["reasons"][:3]))
        return 0
    if args.approve:
        lock = acquire_lock()
        if not lock: print("다른 수집이 실행 중입니다."); return 2
        try: msg = approve(args.source, *args.approve, args.reason, Budget(args.source, 50, 600, args.min_free_gb))
        except (st.RateLimited, st.ApiError, st.Fatal, st.Stop) as e: msg = f"다시 받지 못했습니다: {e}"
        finally: lock.close()
        print(msg or "승인해 반영했습니다. 이전 자료는 history에 있습니다"); return 1 if msg else 0
    try: tasks = plan(args)
    except ValueError as e: print("날짜 형식 오류:", e); return 2
    budget = Budget(args.source, args.max_calls, args.max_seconds, args.min_free_gb)
    days = len({d for d, _ in tasks})
    print(f"남은 작업 {len(tasks)}개 ({days}일), 예상 호출 약 {len(tasks) + 2 * days}회, 오늘 사용 {budget.used_today()}/{DAILY_CAP}회")
    if args.dry_run or not tasks: return 0
    lock = acquire_lock()
    if not lock: print("다른 수집이 실행 중입니다 (checkpoints/collect.lock)."); return 2
    try:
        if fixed := st.recover(st.ROOT): print("지난 실행이 저장 도중 끊긴 것을 정리함:", fixed)
        return run(tasks, args.source, budget)
    finally: lock.close()

if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
