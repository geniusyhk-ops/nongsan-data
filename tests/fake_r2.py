"""시험용 R2. 이 컴퓨터에서만 열리고 메모리에만 둔다. 서명을 다시 계산해 맞을 때만 받는다. 공개 버킷("public")은 서명 없이 읽을 수 있다.
고장 내기: fail(방법, 이름) → HTTP 코드 또는 None.  직접 켜기: python tests/fake_r2.py [포트] [폴더]  (폴더를 주면 내용을 거기서 읽고 끝날 때까지 쓴 것도 저장)"""
import datetime, hashlib, http.server, sys, threading, urllib.parse
from pathlib import Path
from xml.sax.saxutils import escape
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import r2
KEY, SECRET = "TESTKEY", "TESTSECRET"

class Fake:
    def __init__(self, port=0, page=1000, folder=None):
        self.data, self.meta, self.fail, self.page, self.log, self.folder, me = {}, {}, lambda m, k: None, page, [], folder and Path(folder), self
        if self.folder: self.data = {p.relative_to(self.folder).as_posix(): p.read_bytes() for p in self.folder.rglob("*") if p.is_file()}
        class H(http.server.BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"
            def log_message(self, *a): pass
            def out(self, code, body=b"", **h):
                self.send_response(code); [self.send_header(k.replace("_", "-"), v) for k, v in h.items()]; self.send_header("Content-Length", str(len(body))); self.send_header("Access-Control-Allow-Origin", "*"); self.end_headers(); self.wfile.write(body)
            def ok(self, body):
                a = self.headers.get("Authorization")
                if not a: return False
                names = a.split("SignedHeaders=")[1].split(",")[0].split(";"); sha = self.headers["x-amz-content-sha256"]; at = datetime.datetime.strptime(self.headers["x-amz-date"], "%Y%m%dT%H%M%SZ")
                extra = {n: self.headers[n] for n in names if n not in ("host", "x-amz-date", "x-amz-content-sha256")}
                return hashlib.sha256(body).hexdigest() == sha and r2.sign(self.command, f"http://{self.headers['Host']}{self.path}", extra, sha, KEY, SECRET, "auto", at)["Authorization"] == a
            def go(self):
                body = self.rfile.read(int(self.headers.get("Content-Length") or 0)); u = urllib.parse.urlsplit(self.path); k = urllib.parse.unquote(u.path[1:]); q = dict(urllib.parse.parse_qsl(u.query)); m = self.command; me.log.append((m, k))
                if code := me.fail(m, k): return self.out(code)
                if not self.ok(body) and not (m == "GET" and k.startswith("public/") and "list-type" not in q): return self.out(403)
                if "list-type" in q:
                    L = sorted(x for x in list(me.data) if x.startswith(k.rstrip("/") + "/" + q.get("prefix", "")) and x > q.get("continuation-token", "")); cut = L[:me.page]; n = len(k.rstrip("/")) + 1
                    x = "".join(f"<Contents><Key>{escape(i[n:])}</Key><Size>{len(me.data[i])}</Size></Contents>" for i in cut) + (f"<NextContinuationToken>{escape(cut[-1])}</NextContinuationToken>" if len(L) > len(cut) else "")
                    return self.out(200, f'<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">{x}</ListBucketResult>'.encode())
                if m == "PUT":
                    if self.headers.get("If-None-Match") == "*" and k in me.data: return self.out(412)
                    me.data[k] = body; me.meta[k] = {"Content_Type": self.headers["Content-Type"], **({"Cache_Control": self.headers["Cache-Control"]} if self.headers["Cache-Control"] else {})}
                    if me.folder: p = me.folder / k; p.parent.mkdir(parents=True, exist_ok=True); p.write_bytes(body)
                    return self.out(200)
                if m == "DELETE":
                    me.data.pop(k, None)
                    if me.folder: (me.folder / k).unlink(missing_ok=True)
                    return self.out(204)
                if k not in me.data: return self.out(404)
                h = me.meta.get(k, {"Content_Type": "application/json; charset=utf-8"}); b = me.data[k]
                if "gzip" in self.headers.get("Accept-Encoding", "") and "json" in h["Content_Type"]: import gzip; b = gzip.compress(b, 5); h = {**h, "Content_Encoding": "gzip"}
                self.out(200, b, **h)
            do_GET = do_PUT = do_DELETE = go
        class S(http.server.ThreadingHTTPServer): request_queue_size = 128
        self.s = S(("127.0.0.1", port), H); self.url = f"http://127.0.0.1:{self.s.server_port}"; threading.Thread(target=self.s.serve_forever, daemon=True).start()
    def env(self): return {"R2_ENDPOINT": self.url, "R2_ACCESS_KEY_ID": KEY, "R2_SECRET_ACCESS_KEY": SECRET, "R2_PRIVATE_BUCKET": "private", "R2_PUBLIC_BUCKET": "public", "DATA_URL": self.url + "/public/"}
    def close(self): self.s.shutdown(); self.s.server_close()

if __name__ == "__main__":
    import time; f = Fake(int((sys.argv[1:] or ["0"])[0]), folder=(sys.argv[2:] or [None])[0]); print(f.url, flush=True); time.sleep(1e9)
