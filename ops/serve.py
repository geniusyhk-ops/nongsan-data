"""개발 화면을 이 컴퓨터에서만 연다. 8765부터 빈 포트를 찾고, GitHub Pages처럼 글자 파일은 압축해 보낸다.
사용: python ops/serve.py [--open next/|precise/|design/variants/a.html] [--no-browser] [--fixed]
--fixed: 출하 기록은 주소(포트 번호 포함)마다 따로 저장되므로 8765만 쓴다. 이미 켜져 있으면 그 화면을 열고, 남이 쓰고 있으면 옮기지 않고 멈춘다."""
import gzip, http.server, json, os, socket, sys, threading, urllib.error, urllib.parse, urllib.request, webbrowser
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "ops"))
import match_source

class H(http.server.SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def __init__(self, *a): super().__init__(*a, directory=str(ROOT))
    def local_trades(self):
        """출하일지 대조용. 이 컴퓨터의 이 화면에서 부른 것만 받는다(다른 사이트가 이름을 속여 부르는 것을 막음)"""
        if self.headers.get("Host", "").split(":")[0] not in ("127.0.0.1", "localhost") or self.headers.get("Sec-Fetch-Site", "same-origin") != "same-origin": return self.send_error(403)
        try: r = match_source.answer(urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query))
        except (OSError, ValueError, EOFError): return self.send_error(500)
        if r is None: return self.send_error(400)
        b = gzip.compress(json.dumps(r, ensure_ascii=False, separators=(",", ":")).encode(), 5); self.send_response(200); self.send_header("Content-Type", "application/json; charset=utf-8"); self.send_header("Content-Encoding", "gzip"); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self):
        if self.headers.get("Host", "").split(":")[0] not in ("127.0.0.1", "localhost"): return self.send_error(403)          # 다른 이름으로 이 컴퓨터를 가리키게 해 파일을 읽는 것을 막는다
        if urllib.parse.urlsplit(self.path).path == "/local/trades": return self.local_trades()
        p = Path(self.translate_path(self.path))
        if any(x.startswith(".") for x in p.relative_to(ROOT).parts if p.is_relative_to(ROOT)): return self.send_error(404)
        if p.suffix in (".json", ".js", ".css", ".svg") and p.is_file() and "gzip" in self.headers.get("Accept-Encoding", ""):
            b = gzip.compress(p.read_bytes(), 6); self.send_response(200); self.send_header("Content-Type", self.guess_type(str(p))); self.send_header("Content-Encoding", "gzip"); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
        else: super().do_GET()
    def end_headers(self): self.send_header("Cache-Control", "no-cache"); super().end_headers()
    def log_message(self, *a): pass

def free(port):
    with socket.socket() as s: return s.connect_ex(("127.0.0.1", port)) != 0

def ours(port):
    """그 포트에서 이 프로젝트가 이미 켜져 있나"""
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/journal/index.html", timeout=3) as r: return r.read() == (ROOT / "journal/index.html").read_bytes()
    except OSError: return False

def matches(port):
    """켜져 있는 창이 대조 자료를 줄 수 있는 판인가. 빈 요청에 400이면 그렇고 404면 옛 판이다"""
    try: urllib.request.urlopen(f"http://127.0.0.1:{port}/local/trades", timeout=3); return True
    except urllib.error.HTTPError as e: return e.code == 400
    except OSError: return False

if __name__ == "__main__":
    page = sys.argv[sys.argv.index("--open") + 1] if "--open" in sys.argv else "precise/"; fixed = "--fixed" in sys.argv
    if fixed and not free(8765):
        if ours(8765) and not matches(8765): print("예전 실행 창이 켜져 있어 자동 대조를 쓸 수 없습니다. 그 창을 닫고 다시 실행해 주세요. 기록은 지워지지 않습니다."); sys.exit(1)
        if ours(8765):
            print(f"이미 켜져 있습니다. 주소: http://127.0.0.1:8765/{page}")
            if "--no-browser" not in sys.argv: webbrowser.open(f"http://127.0.0.1:8765/{page}")
            sys.exit(0)
        print("다른 프로그램이 8765 번호를 쓰고 있어 열지 않았습니다.\n다른 번호로 열면 적어 둔 출하 기록이 보이지 않기 때문입니다. 그 프로그램을 끄고 다시 실행해 주세요. 기록은 지워지지 않았습니다."); sys.exit(1)
    port = next((p for p in range(8765, 8800) if free(p)), None)
    if not port: print("빈 포트가 없습니다. 다른 프로그램을 끄고 다시 실행해 주세요."); sys.exit(1)
    base = f"http://127.0.0.1:{port}/"; url = base + page; s = http.server.ThreadingHTTPServer(("127.0.0.1", port), H)
    print(f"개발 화면: {url}\n기존 화면: {base}\n최종 화면: {base}next/\n3단계 화면: {base}precise/\n시안 비교: {base}design/variants/a.html\n내 출하일지: {base}journal/\n이 창을 닫으면 꺼집니다.", flush=True)
    print("\n출하 기록은 이 컴퓨터의 이 브라우저, 이 주소(127.0.0.1:8765)에만 저장됩니다. 다른 브라우저나 다른 번호에서는 보이지 않습니다." if port == 8765 else f"\n주의: 8765 번호를 쓸 수 없어 {port}로 열었습니다. 관심 품목과 출하 기록은 8765에서만 보입니다(지워진 것이 아닙니다).", flush=True)
    if "--no-browser" not in sys.argv: threading.Timer(0.5, webbrowser.open, [url]).start()
    try: s.serve_forever()
    except KeyboardInterrupt: pass
