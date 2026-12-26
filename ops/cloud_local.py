"""이 컴퓨터에서 저장소 명령을 쓸 때. 키는 ~/datago_key/r2.env에서 읽고 화면에 보이지 않는다.
사용: python ops/cloud_local.py seed | releases | rollback [판] | restore 빈폴더"""
import os, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts")); sys.stdout.reconfigure(encoding="utf-8")
NEED = ("R2_ENDPOINT", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_PRIVATE_BUCKET", "R2_PUBLIC_BUCKET")

def load(path):
    for l in path.read_text(encoding="utf-8-sig").splitlines():
        k, eq, v = l.partition("=")
        if eq and k.strip() in NEED: os.environ[k.strip()] = v.strip().strip('"')
    return [k for k in NEED if not os.environ.get(k)]

if __name__ == "__main__":
    f = Path(os.environ.get("NONGSAN_R2_ENV") or Path.home() / "datago_key" / "r2.env")
    if not f.exists(): print(f"키 파일이 없습니다: {f}\n16_MANUAL_ACTIONS_REQUIRED.md의 5번을 먼저 해 주세요."); sys.exit(1)
    if miss := load(f): print("키 파일에 빠진 줄:", ", ".join(miss)); sys.exit(1)
    if sys.argv[1:2] == ["run"]: print("이 컴퓨터에서는 run을 쓰지 않습니다. GitHub의 자동 작업이 합니다"); sys.exit(1)
    import cloud
    try: sys.exit(cloud.main(sys.argv[1:]))
    except (cloud.r2.StoreError, ValueError, OSError) as e: print("실패:", type(e).__name__, e); sys.exit(1)
