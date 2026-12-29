"""Cloudflare R2(S3 방식 저장소)를 표준 라이브러리만으로 읽고 쓴다. 서명은 AWS Signature V4이고 공식 예제 값과 맞는지 tests/test_cloud.py가 확인한다.
오류 글에는 주소·키를 넣지 않는다."""
import concurrent.futures, datetime, hashlib, hmac, http.client, os, time, urllib.error, urllib.parse, urllib.request
import xml.etree.ElementTree as ET

class StoreError(Exception): """저장소와 이야기하지 못했다. 다시 해 볼 만하다"""
class Exists(Exception): """이미 있는 이름이라 쓰지 않았다(only_new)"""

def sign(method, url, headers, payload_sha, key, secret, region, at):
    """Authorization 머리글 값. at = datetime(UTC)"""
    u = urllib.parse.urlsplit(url); stamp = at.strftime("%Y%m%dT%H%M%SZ"); day = stamp[:8]; h = {"host": u.netloc, "x-amz-content-sha256": payload_sha, "x-amz-date": stamp, **{k.lower(): str(v).strip() for k, v in headers.items()}}
    names = ";".join(sorted(h)); query = "&".join(sorted(p if "=" in p else p + "=" for p in u.query.split("&") if p))
    text = "\n".join([method, u.path or "/", query, *(f"{k}:{h[k]}" for k in sorted(h)), "", names, payload_sha]); scope = f"{day}/{region}/s3/aws4_request"
    k = ("AWS4" + secret).encode()
    for x in (day, region, "s3", "aws4_request"): k = hmac.new(k, x.encode(), hashlib.sha256).digest()
    sig = hmac.new(k, "\n".join(["AWS4-HMAC-SHA256", stamp, scope, hashlib.sha256(text.encode()).hexdigest()]).encode(), hashlib.sha256).hexdigest()
    return {"x-amz-content-sha256": payload_sha, "x-amz-date": stamp, "Authorization": f"AWS4-HMAC-SHA256 Credential={key}/{scope},SignedHeaders={names},Signature={sig}"}

class Bucket:
    # 화면에 붙여 넣은 값에는 줄바꿈이 따라오기 쉽다(2026-12-29 Render). 그대로 쓰면 InvalidURL이나 서명 오류가 난다
    def __init__(self, name, endpoint=None, key=None, secret=None, tries=4, sleep=time.sleep):
        env = os.environ; self.name = name; self.endpoint = (endpoint or env["R2_ENDPOINT"]).strip().rstrip("/"); self.key = (key or env["R2_ACCESS_KEY_ID"]).strip(); self.secret = (secret or env["R2_SECRET_ACCESS_KEY"]).strip(); self.tries, self.sleep = tries, sleep; self.ops = {"쓰기": 0, "읽기": 0}
        if not self.endpoint.startswith(("https://", "http://127.0.0.1:")): raise ValueError("R2 주소는 https여야 합니다")

    def _call(self, method, key="", query="", data=b"", headers=None, ok404=False):
        url = f"{self.endpoint}/{self.name}/{urllib.parse.quote(key, safe='/-_.~')}" + (f"?{query}" if query else ""); headers = headers or {}; why = ""
        for i in range(self.tries):
            self.ops["읽기" if method in ("GET", "HEAD") and "list-type" not in query else "쓰기"] += 1
            auth = sign(method, url, headers, hashlib.sha256(data).hexdigest(), self.key, self.secret, "auto", datetime.datetime.now(datetime.timezone.utc))
            try:
                with urllib.request.urlopen(urllib.request.Request(url, data if method == "PUT" else None, {**headers, **auth}, method=method), timeout=120) as r: return r.read()
            except urllib.error.HTTPError as e:
                e.read(); e.close()
                if e.code == 404 and ok404: return None
                if e.code == 412: raise Exists(key) from None
                why = f"HTTP {e.code}"
                if e.code in (400, 401, 403, 404): break                      # 다시 해도 같은 오류
            except (OSError, http.client.HTTPException) as e: why = type(e).__name__
            if i < self.tries - 1: self.sleep(2 ** i)
        raise StoreError(f"{self.name} {method} {key[:60]}: {why}") from None

    def get(self, key): return self._call("GET", key, ok404=True)
    def put(self, key, data, kind="application/octet-stream", cache=None, only_new=False):
        self._call("PUT", key, data=data, headers={"Content-Type": kind, **({"Cache-Control": cache} if cache else {}), **({"If-None-Match": "*"} if only_new else {})})
    def delete(self, key): self._call("DELETE", key, ok404=True)
    def list(self, prefix=""):
        """{이름: 크기}"""
        out, token = {}, ""
        while True:
            q = {"list-type": "2", "prefix": prefix, **({"continuation-token": token} if token else {})}
            root = ET.fromstring(self._call("GET", query="&".join(f"{k}={urllib.parse.quote(v, safe='-_.~')}" for k, v in sorted(q.items())))); t = lambda e, k: e.findtext(f"{{*}}{k}") or ""
            for c in root.iterfind("{*}Contents"): out[t(c, "Key")] = int(t(c, "Size"))
            token = t(root, "NextContinuationToken")
            if not token: return out

def many(f, items, workers=16):
    """여러 개를 한꺼번에. 하나라도 실패하면 그 오류를 올린다"""
    with concurrent.futures.ThreadPoolExecutor(workers) as ex: return list(ex.map(f, items))
