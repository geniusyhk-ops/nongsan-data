"""과거 날짜를 최근 쪽부터 거슬러 올라가며 채운다. 사용: python scripts/backfill.py 시작일 종료일 (예: 2026-12-22 2026-10-24)
이미 저장된 날은 건너뛰고, 실패한 날이 나오면 멈춘다(한도 초과 등) — 다음에 같은 명령으로 이어서 하면 된다."""
import sys, datetime, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import collect

def run(day):
    try:
        return collect.run_day(day)
    except (collect.st.RateLimited, collect.st.Fatal) as e:
        print(e); return False

def main():
    d = datetime.date.fromisoformat(sys.argv[1]); end = datetime.date.fromisoformat(sys.argv[2])
    t0 = time.time(); done = skipped = 0
    while d >= end:
        day = d.isoformat()
        if (collect.DATA / "daily" / f"{day}.json").exists():
            skipped += 1
        elif not run(day):
            print(f"{day} 실패 — 멈춤 (저장 {done}일, 건너뜀 {skipped}일, {int(time.time()-t0)}초)"); sys.exit(1)
        else:
            done += 1
        d -= datetime.timedelta(days=1)
    collect.bc.write()
    print(f"끝: 새로 저장 {done}일, 건너뜀 {skipped}일, {int(time.time()-t0)}초")

if __name__ == "__main__":
    main()
