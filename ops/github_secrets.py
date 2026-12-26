"""~/datago_key/r2.env의 비밀 값을 GitHub 저장소 Secrets에 넣는다. 값은 화면에 보이지 않는다. 사용자가 직접 돌린다.
사용: python ops/github_secrets.py"""
import subprocess, sys
from pathlib import Path
REPO = "geniusyhk-ops/nongsan-data"; NEED = ("R2_ENDPOINT", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID")
sys.stdout.reconfigure(encoding="utf-8")
v = {k.strip(): x.strip().strip('"') for k, eq, x in (l.partition("=") for l in (Path.home() / "datago_key" / "r2.env").read_text(encoding="utf-8-sig").splitlines()) if eq and not k.startswith("#")}
if miss := [k for k in NEED if not v.get(k)]: sys.exit("아직 비어 있는 줄: " + ", ".join(miss))
if v["CLOUDFLARE_API_TOKEN"].startswith("cfk_"): sys.exit("CLOUDFLARE_API_TOKEN에 계정 전체 권한 키(Global API Key)가 들어 있습니다. Pages 전용 토큰으로 바꿔 주세요")
for k in NEED:
    r = subprocess.run(["gh", "secret", "set", k, "-R", REPO], input=v[k].encode(), capture_output=True)
    print(k, "넣음" if r.returncode == 0 else "실패");
    if r.returncode: sys.exit(1)
