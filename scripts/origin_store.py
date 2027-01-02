"""원본 저장소 공통 부분: 위치, 상태 이름, API 호출, 원자적 저장, 원본 읽기.
저장 위치는 저장소 밖 ~/nongsan-storage (환경변수 NONGSAN_STORAGE로 바꿀 수 있음). 원본은 Git에 올리지 않는다."""
import collections, datetime, gzip, hashlib, http.client, json, os, re, shutil, time, urllib.error, urllib.parse, urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(os.environ.get("NONGSAN_STORAGE") or Path.home() / "nongsan-storage")
KST = datetime.timezone(datetime.timedelta(hours=9))
SCHEMA = 1
SERVICES = {"origin": "katOrigin/trades", "sale": "katSale/trades"}

# 표준코드 wholesaleMarkets 33곳 (2026-12-25 확인). 정산정보 수집(build_catalog.MARKETS)은 부산국제수산을 뺀 32곳이다.
MARKETS = {"110001": "서울가락", "110008": "서울강서", "210001": "부산엄궁", "210005": "부산국제수산", "210009": "부산반여",
           "220001": "대구북부", "230001": "인천남촌", "230003": "인천삼산", "240001": "광주각화", "240004": "광주서부",
           "250001": "대전오정", "250003": "대전노은", "310101": "수원", "310401": "안양", "310901": "안산", "311201": "구리",
           "320101": "춘천", "320201": "원주", "320301": "강릉", "330101": "청주", "330201": "충주", "340101": "천안",
           "350101": "전주", "350301": "익산", "350402": "정읍", "360301": "순천", "370101": "포항", "370401": "안동",
           "371501": "구미", "380101": "창원팔용", "380201": "울산", "380303": "창원내서", "380401": "진주"}

# 저장하는 상태는 앞의 6개. 뒤의 2개는 day_state()가 날짜를 보고 붙인다.
STATES = {"ok": "정상 수집", "empty": "거래 없음(휴장 여부 미확인)", "closed": "공식 휴장", "api_error": "API 응답 실패",
          "rate_limited": "호출 제한", "suspect": "미확인(기존 자료 유지)", "partial": "일부 시장 누락", "pending": "정정 대기",
          "sparse": "거래 적음(휴장 여부 미확인)"}
SETTLE_DAYS = 8          # 정산일에서 이만큼 지나 확인한 자료만 확정으로 본다 (며칠 뒤까지 고쳐지는 사례가 있음)


class ApiError(Exception):
    """다시 시도해 볼 만한 오류. 메시지에 주소나 키를 넣지 않는다."""

class RateLimited(Exception):
    """일일 한도 초과. 다시 시도하지 않는다."""

class Fatal(Exception):
    """키·승인 문제처럼 다시 해도 같은 오류."""

class Stop(Exception):
    """정해 둔 호출 횟수·시간·디스크 한계에 닿음."""


def now():
    return datetime.datetime.now(KST)

def key():
    return os.environ.get("DATAGO_KEY", "").strip() or (Path.home() / "datago_key" / "datago_key.txt").read_text(encoding="utf-8").strip()

def raise_reason(code, name=""):
    code = str(code or "").strip()
    if code == "22":
        raise RateLimited("일일 한도 초과")
    if code in ("10", "11", "12", "20", "30", "31", "32"):
        raise Fatal(f"오류 코드 {code}")
    raise ApiError(f"오류 코드 {code or '없음'} {name}")

def parse_body(text):
    """(totalCount, 행 목록). 숫자가 문자열이 아니어도 원문 그대로 남기려고 parse_float=str을 쓴다."""
    t = text.lstrip()
    if t.startswith("<"):
        try:
            root = ET.fromstring(t)
        except ET.ParseError:
            raise ApiError("XML/HTML 해석 실패") from None
        raise_reason(root.findtext(".//returnReasonCode") or root.findtext(".//resultCode"), "XML")
    try:
        d = json.loads(t, parse_float=str)
    except ValueError:
        raise ApiError("JSON 해석 실패") from None
    if "OpenAPI_ServiceResponse" in d:
        raise_reason(d["OpenAPI_ServiceResponse"].get("cmmMsgHeader", {}).get("returnReasonCode"))
    res = d.get("response") or {}
    code = str((res.get("header") or {}).get("resultCode", ""))
    if code not in ("0", "00", "000"):
        raise_reason(code)
    body = res.get("body") or {}
    if "totalCount" not in body:
        raise ApiError("totalCount 없음")
    it = (body.get("items") or {})
    it = it.get("item") if isinstance(it, dict) else it
    rows = [it] if isinstance(it, dict) else (it or [])
    # 코드값은 파일 이름이 된다. 다른 폴더를 가리키는 글자가 있으면 받지 않는다
    if any(k.endswith("_cd") and re.search(r"[/\\\0]|\.\.", str(v)) for x in rows for k, v in x.items()): raise ApiError("코드값에 경로 글자가 있음")
    return int(body["totalCount"]), rows

def note_limit(source, code, headers, body):
    """한도 응답의 머리글과 본문을 남긴다. 429의 원인을 짐작하지 않고 실제 응답으로 확인하려는 것이다. 주소와 키는 적지 않는다."""
    k = key(); clean = lambda s: str(s).replace(k, "(키)").replace(urllib.parse.quote(k, safe=""), "(키)") if k else str(s)
    p = ROOT / "logs" / "limits.jsonl"; p.parent.mkdir(parents=True, exist_ok=True)
    with open(p, "a", encoding="utf-8") as o: o.write(json.dumps({"at": now().isoformat(timespec="seconds"), "source": source, "http": code, "headers": {h: clean(v) for h, v in headers.items() if h.lower() != "set-cookie"}, "body": clean(body)[:600]}, ensure_ascii=False) + "\n")


def count_call(source):
    """호출 장부(checkpoints/budget.json)에 한 번을 더한다. 원천·정산 수집기가 같은 장부를 쓴다. 저장소가 없는 곳(GitHub Actions)에서는 적지 않는다"""
    if not ROOT.exists(): return
    p = ROOT / "checkpoints" / "budget.json"; log = read_json(p) or {}; day = log.setdefault(now().strftime("%Y-%m-%d"), {}); day[source] = day.get(source, 0) + 1; write_json(p, log)

def http_page(source, day, market, page, size, selectable=None):
    q = urllib.parse.urlencode({"serviceKey": key(), **({"selectable": selectable} if selectable else {}), "pageNo": page, "numOfRows": size, "returnType": "json",
                                "cond[trd_clcln_ymd::EQ]": day, "cond[whsl_mrkt_cd::EQ]": market}, safe="[]:")
    try:
        with urllib.request.urlopen(f"https://apis.data.go.kr/B552845/{SERVICES[source]}?{q}", timeout=90) as r:
            text = r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        text = e.read().decode("utf-8", "replace")
        if e.code == 429: note_limit(source, 429, e.headers or {}, text)
        if e.code == 429 and '"23"' not in text:     # 23은 초당 한도라 쉬었다 다시 하면 된다
            raise RateLimited("HTTP 429") from None
        if e.code in (401, 403):
            raise Fatal(f"HTTP {e.code}") from None
        raise ApiError(f"HTTP {e.code}") from None
    except (OSError, http.client.HTTPException) as e:
        raise ApiError(type(e).__name__) from None
    return parse_body(text)


def write_bytes(path, data):
    """임시 파일에 다 쓴 뒤 바꿔치기한다. 도중에 끊겨도 예전 파일이 남는다."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    with open(tmp, "wb") as f:
        f.write(data); f.flush(); os.fsync(f.fileno())
    os.replace(tmp, path)

def commit_files(base, files):
    """여러 파일을 한 묶음으로 바꾼다. files = {base 기준 경로: bytes 또는 None(삭제)}
    모두 임시 폴더에 쓴 뒤 목록(journal)을 남기고 바꿔치기한다. 목록 전에 끊기면 아무것도 안 바뀌고, 뒤에 끊기면 recover()가 끝까지 마친다."""
    stage = Path(base) / ".staging"; shutil.rmtree(stage, ignore_errors=True)
    try:
        plan = []
        for i, (rel, data) in enumerate(files.items()):
            if data is not None: write_bytes(stage / f"{i}", data)
            plan.append([None if data is None else f"{i}", str(rel).replace(os.sep, "/")])
        write_bytes(stage / "journal.json", json.dumps(plan).encode("utf-8"))
    except BaseException:                             # 디스크 부족 등. 원래 파일은 아직 그대로다
        shutil.rmtree(stage, ignore_errors=True); raise
    recover(base)

def recover(base):
    """끊긴 묶음을 정리한다. "완료"(남은 교체를 마침), "버림"(목록이 없어 임시 파일만 지움), ""(할 일 없음)"""
    base = Path(base); stage = base / ".staging"
    if not stage.exists(): return ""
    plan = read_json(stage / "journal.json")
    for tmp, rel in plan or []:
        dst = base / rel
        if tmp is None: dst.unlink(missing_ok=True)
        elif (stage / tmp).exists(): dst.parent.mkdir(parents=True, exist_ok=True); os.replace(stage / tmp, dst)
    if plan is not None: (stage / "journal.json").unlink()
    shutil.rmtree(stage, ignore_errors=True)
    return "버림" if plan is None else "완료"

def lock(path):
    """동시 실행을 막는다. 운영체제 잠금이라 강제 종료돼도 저절로 풀린다. 돌려받은 파일을 닫으면 풀린다. 이미 잠겨 있으면 None."""
    path.parent.mkdir(parents=True, exist_ok=True); f = open(path, "a+")
    try:
        if os.name == "nt":
            import msvcrt; f.seek(0); msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl; fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError: f.close(); return None
    return f

def write_json(path, obj):
    write_bytes(path, json.dumps(obj, ensure_ascii=False, indent=1, sort_keys=True).encode("utf-8"))

def read_json(path, default=None):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default

def raw_path(source, day, market):
    return ROOT / "raw" / source / day[:4] / day[5:7] / day[8:] / f"{market}.jsonl.gz"

def manifest_path(source, day):
    return ROOT / "metadata" / source / f"{day}.json"

def manifest(source, day):
    return read_json(manifest_path(source, day)) or {"date": day, "source": source, "schema": SCHEMA, "markets": {}}

def encode(rows):
    text = "".join(json.dumps(r, ensure_ascii=False, separators=(",", ":"), sort_keys=True) + "\n" for r in rows)
    return gzip.compress(text.encode("utf-8"), 9, mtime=0)

FETCH = None          # 클라우드 실행(cloud.py)이 넣는다. 이 컴퓨터에 없는 원본을 비공개 저장소에서 받아 온다

def read_raw(source, day, market):
    p = raw_path(source, day, market)
    if FETCH and not p.exists(): FETCH(source, day, market)
    if not p.exists():
        return []
    with gzip.open(p, "rt", encoding="utf-8", newline="\n") as f:
        return [json.loads(x) for x in f]

def history_path(source, day, market, at):
    return ROOT / "history" / source / day / f"{market}_{at[:19].replace(':', '')}.jsonl.gz"

def as_of(source, day, market, when):
    """when(한국시간 ISO) 시점에 우리가 갖고 있던 행. 그 뒤의 정정을 되돌린다. 아직 받지 않았던 때면 None.
    예측 모델을 과거로 시험할 때 나중에 고쳐진 값이 섞이지 않게 한다."""
    v = manifest(source, day)["markets"].get(market, {})
    if not v.get("first_at") or when < v["first_at"]: return None
    line = lambda r: json.dumps(r, ensure_ascii=False, sort_keys=True)
    rows = collections.Counter(map(line, read_raw(source, day, market)))
    for c in reversed(v.get("changes", [])):
        if c["at"] <= when: break
        for x in gzip.decompress(history_path(source, day, market, c["at"]).read_bytes()).decode("utf-8").split("\n"):
            if x: d = json.loads(x); rows[line(d["row"])] += 1 if d["op"] == "-" else -1
    return [json.loads(x) for x in rows.elements()]

def sha(data):
    return hashlib.sha256(data).hexdigest()

def trade_key(r):
    """후보 고유키. 영구 키로 확정하지 않는다: 충돌은 validate_origin.py가 따로 모은다."""
    return tuple(r.get(k) or "" for k in ("trd_clcln_ymd", "whsl_mrkt_cd", "corp_cd", "spm_no", "auctn_seq", "auctn_seq2"))

def settled(day, checked_at):
    return datetime.date.fromisoformat(checked_at[:10]) >= datetime.date.fromisoformat(day) + datetime.timedelta(SETTLE_DAYS)

def day_state(m, markets=MARKETS):
    """시장별 상태를 하루 상태로 요약한다."""
    got = {c: m["markets"].get(c, {}).get("state") for c in markets}
    vals = set(got.values())
    if "rate_limited" in vals: return "rate_limited"
    if vals <= {"api_error", None}: return "api_error"
    if vals & {"api_error", "suspect", None}: return "partial"
    if vals <= {"empty", "closed"}: return "closed" if vals == {"closed"} else "empty"
    if any(not settled(m["date"], v["checked_at"]) for v in m["markets"].values()): return "pending"
    return "ok"
