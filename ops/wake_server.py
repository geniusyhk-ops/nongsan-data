"""Render 무료 웹 서비스. 누가 이 주소를 열면(Cloudflare 예약 ops/cloudflare_wake.js가 10분마다) 때가 됐을 때만 scripts/live.py를 돌린다.
주소는 누구나 열 수 있으므로 받는 때는 여기서 정한다: 월~토 정해진 시간에, 마지막 공개가 28분 넘게 지났을 때만. 이 컴퓨터(live_pc.py)나 GitHub가 방금 받았으면 쉰다.
필요한 환경변수: DATAGO_KEY DATA_URL R2_ENDPOINT R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY R2_PUBLIC_BUCKET"""
import datetime, http.server, os, subprocess, sys, threading
from pathlib import Path
CODE = Path(__file__).resolve().parent.parent; sys.path.insert(0, str(CODE / "scripts"))
import live, origin_store as st

WINDOWS = (("06:35", "11:40"), ("14:00", "14:40"))          # live.yml과 같은 때
EVERY, RETRY = 28, 9                                      # 분. 앞 공개에서 이만큼 지나면 다시 받고, 실패했으면 다음에 깨울 때 다시 한다
busy, tried, looked, last = threading.Lock(), None, None, "아직 없음"

def due(now, published, tried):
    """지금 받을지. published = 오늘 자료를 마지막으로 공개한 때(없으면 None), tried = 이 서버가 마지막으로 시작한 때"""
    old = lambda t, m: t is None or now - t >= datetime.timedelta(minutes=m)
    return now.weekday() < 6 and any(a <= f"{now:%H:%M}" <= b for a, b in WINDOWS) and old(published, EVERY) and old(tried, RETRY)

def work():
    """한 번에 하나만"""
    global tried, looked, last
    if not busy.acquire(blocking=False): return
    try:
        now = st.now()
        if not due(now, None, tried) or looked and now - looked < datetime.timedelta(minutes=1): return               # 받을 때가 아니거나 방금 봤으면 자료 주소도 부르지 않는다(누가 /wake를 계속 불러도 1분에 한 번)
        looked = now
        o = live.read(os.environ["DATA_URL"], f"live/now.json?t={now:%H%M%S}"); at = datetime.datetime.fromisoformat(o["at"]).replace(tzinfo=now.tzinfo) if o else None
        if not due(now, at, tried): return
        tried = now; code = subprocess.run([sys.executable, "-X", "utf8", str(CODE / "scripts" / "live.py")], timeout=1380).returncode; last = f"{now:%m-%d %H:%M} 시작, 끝난 코드 {code}"
    except Exception as e: last = f"{st.now():%m-%d %H:%M} 오류 {type(e).__name__}"          # 오류 글에 주소가 들어갈 수 있어 종류만 적는다
    finally: busy.release(); print(last, flush=True)

class Page(http.server.BaseHTTPRequestHandler):
    timeout = 10                                           # 요청을 끝내지 않고 연결만 붙잡는 것을 끊는다
    server_version, sys_version = "nongsan", ""
    def do_GET(self):
        if self.path == "/wake" and not busy.locked(): threading.Thread(target=work).start()
        body = f"{'받는 중' if busy.locked() else '쉬는 중'}. 마지막 수집: {last}\n".encode(); self.send_response(200); self.send_header("Content-Type", "text/plain; charset=utf-8"); self.send_header("X-Robots-Tag", "noindex"); self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
    def log_message(self, *a): pass

if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8"); http.server.ThreadingHTTPServer(("0.0.0.0", int(os.environ.get("PORT", 10000))), Page).serve_forever()
