"""원천정보 하루 작업 한 묶음: 최근 7일(일요일 30일) 다시 받기 → 실패분 재시도 → 검증 → 집계 → 정산정보와 비교 → 화면 자료 → 백업.
사용: python scripts/daily_origin.py [--with-sale] [--days N]
  정산정보는 GitHub Actions(collect.yml)가 이미 날마다 받는다. 같은 자료를 두 번 부르지 않도록 여기서는 기본으로 받지 않는다.
  --with-sale: 원본까지 비교해야 할 때만 손으로. 400회로 제한    --days: 다시 볼 날 수를 직접 정함(시험용)
  --partial: 몇 시장을 못 받았거나 격리된 때에도 화면 자료를 만든다(cloud.py가 쓴다). 못 받은 시장은 화면에 그대로 적힌다. 끝난 코드는 실패로 남아 알림이 간다
컴퓨터 없이 돌릴 때는 cloud.py가 저장소를 내려받아 이 파일을 부르고 다시 올린다."""
import datetime, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import origin_store as st, collect_origin as co, validate_origin, aggregate_origin, compare_sources, backup

def span(today):
    """며칠 앞까지 다시 볼지. 평소 7일, 일요일 30일. 컴퓨터가 꺼져 있었으면 마지막으로 온전히 받은 날까지 늘린다(최대 45일)."""
    whole = lambda d: {v.get("state") for v in st.manifest("origin", d)["markets"].values()} <= {"ok", "empty", "closed", "suspect"} and len(st.manifest("origin", d)["markets"]) == len(st.MARKETS)
    gap = next((i for i in range(1, 46) if whole((today - datetime.timedelta(i)).isoformat())), 0)
    return max(30 if today.weekday() == 6 else 7, gap)

MAX_MISSING = 3        # --partial일 때 최신 날에 못 받은 시장이 이보다 많으면 화면 자료를 만들지 않고 앞선 자료를 둔다(33곳 중). 근거 있는 경계가 아니라 정한 값
def usable(days):
    got = st.manifest("origin", max(days))["markets"] if days else {}
    return sum(got.get(m, {}).get("state") not in ("ok", "empty", "closed") for m in st.MARKETS) <= MAX_MISSING

def work(argv):
    n = argv[argv.index("--days") + 1] if "--days" in argv else str(span(st.now().date()))
    code = [co.main(["--recent", n, "--max-calls", "1500", "--max-seconds", "7800"])]      # GitHub에서는 30일치에 2시간쯤 걸린다(하루치 230초, 2026-12-26 실측)
    if code[0] == 1: code[0] = co.main(["--retry-failed", "--max-calls", "200"])
    if "--with-sale" in argv: code.append(co.main(["--source", "sale", "--recent", n, "--max-calls", "400"]))
    since = st.now().date().toordinal() - int(n) - 4          # 며칠 앞까지 넣어 직전 거래일과 이어지는 취소를 찾는다
    days = [p.stem for p in sorted((st.ROOT / "metadata" / "origin").glob("*.json")) if datetime.date.fromisoformat(p.stem).toordinal() >= since]
    code.append(validate_origin.main(days))
    for d in days: aggregate_origin.build(d)
    compare_sources.main(days)
    trust = {d: aggregate_origin.trust(d) for d in days}
    for d, a in trust.items():
        st.write_json(st.ROOT / "validation" / "completeness" / f"{d}.json", a)
        print(d, "전국", a["text"], f"({a['baseline']})", {st.MARKETS[m]: v["reasons"] for m, v in a["markets"].items() if v["state"] not in ("OK", "PENDING")})
    if not max(code) or "--partial" in argv and code[0] in (1, 3) and not any(code[1:]) and usable(days):                                 # 화면용 자료는 받기·검증이 모두 성공한 때만 새로 만든다(--partial은 위 설명)
        import build_public, ops; code.append(build_public.main([])); bad = ops.check_public(build_public.OUT)
        if bad: print("화면 자료 점검 실패", bad); code.append(4)
    where = backup.folder()                            # 정하지 않았으면 백업하지 않고 그 사실을 적는다
    print("백업", backup.save(where) if where else "안 함 (백업 폴더를 정하지 않음)")
    return max(code), {"days": {d: a["national"] for d, a in trust.items()}, "quarantined": [q[:2] for q in co.quarantined("origin")]}

def main(argv=None):
    """실패해도 언제 어떻게 실패했는지 남긴다. 상태 화면(ops.py status)이 이 기록을 읽는다"""
    at, code, more = st.now().isoformat(timespec="seconds"), 9, {}
    try: code, more = work(sys.argv[1:] if argv is None else argv)
    except Exception as e: more = {"error": f"{type(e).__name__}: {e}"}; raise
    finally:
        rec = {"start": at, "at": st.now().isoformat(timespec="seconds"), "exit": code, **more}; st.write_json(st.ROOT / "checkpoints" / "daily_last.json", rec)
        p = st.ROOT / "logs" / "daily_runs.jsonl"; p.parent.mkdir(parents=True, exist_ok=True)
        with open(p, "a", encoding="utf-8") as o: o.write(st.json.dumps(rec, ensure_ascii=False) + "\n")
    return code

if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
