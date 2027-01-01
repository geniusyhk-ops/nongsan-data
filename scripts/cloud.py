"""컴퓨터 없이 도는 하루 작업. GitHub Actions가 부르고, 이 컴퓨터에서도 같은 명령을 쓸 수 있다.

  python scripts/cloud.py run [--days N]     상태 내려받기 → 수집·검증·집계·화면 자료(daily_origin) → 원본·상태 올리기 → 공개
  python scripts/cloud.py publish            지금 있는 화면 자료만 다시 공개
  python scripts/cloud.py seed               처음 한 번: 이 컴퓨터의 저장소를 비공개 저장소로 올린다
  python scripts/cloud.py add 저장소폴더      그 폴더에는 있고 비공개 저장소에는 없는 날짜만 더한다(이미 있는 날은 건드리지 않는다). 빈 폴더(NONGSAN_STORAGE)에서 돈다
  python scripts/cloud.py history 폴더        build_history.py가 만든 지난 자료를 공개한다. 빈 폴더에서 돈다
  python scripts/cloud.py restore 빈폴더      비공개 저장소를 통째로 내려받아 체크섬을 확인한다(복구, 컴퓨터 사본)
  python scripts/cloud.py releases           공개한 판 목록      rollback [판]   앞선 판으로 되돌린다
  python scripts/cloud.py health             공개된 자료가 오래됐는지 바깥에서 확인한다(키 필요 없음)

환경변수: R2_ENDPOINT R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY R2_PRIVATE_BUCKET R2_PUBLIC_BUCKET, 읽기 확인용 DATA_URL(예: https://data.antspring.com)

비공개 저장소: raw/origin/YYYY/MM/DD/<시장>.<sha 12자>.jsonl.gz  내용이 이름이라 정정돼도 앞 판이 남는다
              history/ quarantine/  정정 이력과 격리본.   state/<때>.tar.gz  상태 파일과 화면 자료 한 묶음.   state/current.json  지금 쓰는 묶음
공개 저장소:   d/<품목>/<날짜>.<판>.json  s/<판>/<품목>.json  releases/<판>/{index,home,codes,flow,retail}.json   한 번 쓰면 바뀌지 않는다.   current.json  지금 보여 줄 판
어디서 끊겨도 current.json을 바꾸기 전이면 앞선 정상 판이 그대로 쓰인다."""
import datetime, gzip, io, json, os, sys, tarfile, tempfile, urllib.request, uuid
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import origin_store as st, build_public as bp, r2

SALE = Path(__file__).resolve().parent.parent / "data" / "items"
STATE = ("metadata", "validation", "aggregates/origin/corps"); FOREVER = "public, max-age=31536000, immutable"
LOCK_HOURS, KEEP_STATES, KEEP_RELEASES = 3, 10, 30          # 상태 묶음은 날마다 마지막 것으로 열흘 치
RECHECK = 10            # 며칠 앞까지 다시 볼지. 이레 뒤·여드레 뒤에 고쳐진 줄이 실제로 있다(12-10, 12-16)
STALE_HOURS = 30          # 하루 세 번 도는데 이만큼 새 판이 없으면 멈춘 것으로 본다

private = lambda: r2.Bucket(os.environ["R2_PRIVATE_BUCKET"])
public = lambda: r2.Bucket(os.environ["R2_PUBLIC_BUCKET"])
js = lambda o: json.dumps(o, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
read = lambda b, k: json.loads(v) if (v := b.get(k)) else None
stamp = lambda: st.now().strftime("%Y%m%dT%H%M%S%f")[:18]

# ── 동시 실행 방지 ──
def lock(b):
    me = {"id": uuid.uuid4().hex, "at": st.now().isoformat(timespec="seconds"), "run": os.environ.get("GITHUB_RUN_ID", "")}
    for _ in range(2):
        try: b.put("state/lock.json", js(me), only_new=True); return me["id"]
        except r2.Exists:
            old = read(b, "state/lock.json")
            if old and (st.now() - datetime.datetime.fromisoformat(old["at"])).total_seconds() < LOCK_HOURS * 3600: return None
            b.delete("state/lock.json")                          # 강제로 끊긴 실행이 남긴 잠금
    return None
def unlock(b, me):
    if (read(b, "state/lock.json") or {}).get("id") == me: b.delete("state/lock.json")

# ── 비공개 저장소 ──
def raw_key(source, day, m, sha): return f"raw/{source}/{day[:4]}/{day[5:7]}/{day[8:]}/{m}.{sha[:12]}.jsonl.gz"
def raws(root=None):
    """상태 파일이 말하는 모든 원본: (자료, 날짜, 시장, sha256)"""
    for p in sorted((Path(root or st.ROOT) / "metadata").glob("*/????-??-??.json")):
        for m, v in st.read_json(p)["markets"].items():
            if v.get("rows") and v.get("sha256"): yield p.parent.name, p.stem, m, v["sha256"]

def fetch_raw(b, source, day, m, sha, root=None):
    p = Path(root or st.ROOT) / st.raw_path(source, day, m).relative_to(st.ROOT); data = b.get(raw_key(source, day, m, sha))
    if data is None or st.sha(data) != sha: raise r2.StoreError(f"원본이 없거나 깨짐 {source} {day} {m}")
    st.write_bytes(p, data)

def pack_state():
    out = io.BytesIO(); files = [p for k in STATE for p in sorted((st.ROOT / k).rglob("*")) if p.is_file() and p.suffix not in (".tmp", ".lock")] + [p for p in sorted((st.ROOT / "checkpoints").glob("*.json*")) if p.is_file()]
    with tarfile.open(fileobj=out, mode="w:gz", compresslevel=6) as t:
        for p in files: t.add(p, "storage/" + p.relative_to(st.ROOT).as_posix())
        for p in sorted(bp.OUT.rglob("*.json")): t.add(p, "public/" + p.relative_to(bp.OUT).as_posix())
    return out.getvalue()

def pull_state(b, root=None, out=None):
    """지금 쓰는 상태 묶음을 푼다. 깨졌으면 멈춘다(빈 상태로 새로 시작해 앞선 자료를 잃지 않게)"""
    cur = read(b, "state/current.json")
    if not cur: return None
    data = b.get(cur["key"])
    if data is None or st.sha(data) != cur["sha256"]: raise r2.StoreError(f"상태 묶음이 깨짐 {cur['key']}")
    with tempfile.TemporaryDirectory() as t:
        with tarfile.open(fileobj=io.BytesIO(data)) as z: z.extractall(t, filter="data")
        for name, dest in (("storage", Path(root or st.ROOT)), ("public", Path(out or bp.OUT))):
            for p in (Path(t) / name).rglob("*"):
                if p.is_file(): q = dest / p.relative_to(Path(t) / name); q.parent.mkdir(parents=True, exist_ok=True); os.replace(p, q) if p.stat().st_dev == q.parent.stat().st_dev else q.write_bytes(p.read_bytes())
    return cur

def push(b):
    """원본·이력을 먼저, 상태를 나중에 올린다. 중간에 끊기면 앞선 상태가 그대로 쓰이고 다음 실행이 다시 받는다"""
    have = {k for p in ("raw/", "history/", "quarantine/") for k in b.list(p)}
    todo = [(raw_key(*x), st.raw_path(*x[:3])) for x in raws()] + [(p.relative_to(st.ROOT).as_posix(), p) for k in ("history", "quarantine") for p in (st.ROOT / k).rglob("*") if p.is_file()]
    todo = [(k, p) for k, p in todo if k not in have]; gone = [k for k, p in todo if not p.exists()]
    if gone: raise r2.StoreError(f"올릴 원본이 이 컴퓨터에도 저장소에도 없음 {gone[:3]}")
    def up(x):
        data = x[1].read_bytes()
        if x[0].startswith("raw/") and st.sha(data)[:12] != x[0].split(".")[-3]: raise r2.StoreError(f"원본이 상태 기록과 다름 {x[0]}")
        b.put(x[0], data, "application/gzip")
    r2.many(up, todo); data = pack_state(); at = stamp(); key = f"state/{at}.tar.gz"; b.put(key, data, "application/gzip")
    if b.list(key).get(key) != len(data): raise r2.StoreError("올린 상태 묶음의 크기가 다름")
    b.put("state/current.json", js({"key": key, "sha256": st.sha(data), "bytes": len(data), "at": st.now().isoformat(timespec="seconds")}), "application/json")
    old = sorted(k for k in b.list("state/") if k.endswith(".tar.gz")); keep = {*{k[:12]: k for k in reversed(old)}.values(), *list({k[:14]: k for k in old}.values())[-KEEP_STATES:]}      # 달마다 첫 묶음도 남긴다
    for k in old:
        if k not in keep: b.delete(k)
    return len(todo), len(data)

# ── 공개 저장소 ──
def longs(ix): return [(i, y, x) for k in ("items", "past") for i, v in ix.get(k, {}).items() for y, x in v.get("h", {}).items()]

def release():
    """(판 이름, {이름: 내용}, 요약). 이름에 내용의 지문이 들어 있어 같은 이름이면 언제나 같은 내용이다"""
    ix, home, codes = (json.loads((bp.OUT / f"{n}.json").read_text(encoding="utf-8")) for n in ("index", "home", "codes")); files = {}
    for d in ix["days"]:
        day = {i: (bp.OUT / "d" / i / f"{d}.json").read_bytes() for i, v in ix["items"].items() if d in v["days"]}
        v = ix["days"][d]["v"] = st.sha("".join(i + st.sha(x) for i, x in sorted(day.items())).encode())[:10]; files.update({f"d/{i}/{d}.{v}.json": x for i, x in day.items()})
    sale = {p.stem: p.read_bytes() for p in sorted(SALE.glob("*.json"))}; ix["sale"] = st.sha("".join(i + st.sha(x) for i, x in sale.items()).encode())[:10]; files.update({f"s/{ix['sale']}/{i}.json": x for i, x in sale.items()})
    old = st.read_json(bp.OUT / "old.json")
    if old: ix["old"] = old["v"]; ix["past"] = {i: v for i, v in old.get("items", {}).items() if i not in ix["items"]}          # 지난 날짜 상세(o/<판>/)와 요즘 거래가 없는 품목(이름과 마지막 거래일만). cloud.py history가 올린다
    import build_history as bh; bh.stamp(bp.OUT, ix); files.update({f"h/{i}/{y}.{x}.json": (bp.OUT / "h" / i / f"{y}.json").read_bytes() for i, y, x in longs(ix)})          # 긴 흐름. 해마다 한 파일이라 지난해 것은 다시 올리지 않는다
    body = {"index.json": js(ix), "home.json": js(home), "codes.json": js(codes), "flow.json": js(bh.flow(bp.OUT, ix)), **({"retail.json": x.read_bytes()} if (x := bp.OUT / "retail.json").exists() else {})}; rid = ix["built"].replace("-", "").replace(":", "") + "-" + st.sha(b"".join(body.values()))[:8]
    return rid, {**files, **{f"releases/{rid}/{k}": x for k, x in body.items()}}, {"release": rid, "built": ix["built"], "day": home["day"]}

def outside(cur, base):
    """이용자와 같은 길로 받아 본다. 문제를 글로 돌려준다"""
    def g(k):
        with urllib.request.urlopen(urllib.request.Request(f"{base.rstrip('/')}/{k}", headers={"User-Agent": "nongsan-check"}), timeout=60) as r: return json.loads(r.read())
    try:
        ix, home = (g(f"releases/{cur['release']}/{n}.json") for n in ("index", "home")); i = next(i for i, v in ix["items"].items() if home["day"] in v["days"]); g(f"d/{i}/{home['day']}.{ix['days'][home['day']]['v']}.json")
        return "" if ix["built"] == home["built"] == cur["built"] else "만든 때가 다름"
    except Exception as e: return f"바깥에서 읽지 못함 {type(e).__name__}"

def publish(b):
    import ops; base = os.environ.get("DATA_URL")
    if bad := ops.check_public(bp.OUT): raise ValueError(f"화면 자료 점검 실패 {bad[:3]}")
    rid, files, cur = release(); before = read(b, "current.json") or {}
    if before.get("release") == rid: return {**cur, "올린 파일": 0, "바뀜": False}
    if before.get("day", "") > cur["day"]: raise ValueError(f"공개된 기준일 {before['day']}보다 오래된 자료 {cur['day']}라 공개하지 않음")
    have = {k: n for p in ("d/", "s/", "h/", "releases/") for k, n in b.list(p).items()}; todo = [k for k, x in files.items() if have.get(k) != len(x)]
    r2.many(lambda k: b.put(k, files[k], "application/json; charset=utf-8", FOREVER), todo)
    have = {k: n for p in ("d/", "s/", "h/", "releases/") for k, n in b.list(p).items()}; miss = [k for k, x in files.items() if have.get(k) != len(x)]
    if miss: raise r2.StoreError(f"올라가지 않은 화면 자료 {len(miss)}개 {miss[:2]}")
    if base and (why := outside(cur, base)): raise ValueError(f"새 판을 공개하지 않음: {why}")      # 가리키기 전에 확인하므로 이용자는 앞선 판을 계속 본다
    point(b, {**cur, "at": st.now().isoformat(timespec="seconds"), "prev": before.get("release")}); prune(b, have, cur["release"])
    return {**cur, "올린 파일": len(todo), "MB": round(sum(len(files[k]) for k in todo) / 1e6, 1), "바뀜": True}

def point(b, cur): b.put("current.json", js(cur), "application/json; charset=utf-8", "public, max-age=60")
def releases(b): return sorted({k.split("/")[1] for k in b.list("releases/")})

def prune(b, have, now):
    """최근 KEEP_RELEASES판이 가리키지 않는 화면 자료만 지운다. 모두 원본에서 다시 만들 수 있는 파생 자료다"""
    all_ = sorted({k.split("/")[1] for k in have if k.startswith("releases/")}); keep = set(all_[-KEEP_RELEASES:]) | {now}
    if len(all_) <= KEEP_RELEASES: return
    used, olds = set(), set()
    for r in keep:
        ix = read(b, f"releases/{r}/index.json")
        if not ix: return                                        # 하나라도 못 읽으면 아무것도 지우지 않는다
        olds.add(ix.get("old")); used |= {f"d/{i}/{d}.{ix['days'][d]['v']}.json" for i, v in ix["items"].items() for d in v["days"]} | {f"s/{ix['sale']}/"} | {f"h/{i}/{y}.{x}.json" for i, y, x in longs(ix)}
    gone = {(read(b, f"releases/{r}/index.json") or {}).get("old") for r in set(all_) - keep} - olds - {None}          # 남긴 판이 모두 새 지난 자료를 쓰게 된 뒤에만 앞 벌을 지운다
    r2.many(b.delete, [k for v in gone for k in b.list(f"o/{v}/")])          # 판보다 먼저 지운다. 끊기면 다음 실행이 다시 찾는다
    dead = [k for k in have if (k.startswith("releases/") and k.split("/")[1] not in keep) or (k.startswith(("d/", "h/")) and k not in used) or (k.startswith("s/") and k[:k.index("/", 2) + 1] not in used)]
    r2.many(b.delete, dead); print("오래된 판 정리", len(dead), "개")

def rollback(b, to=None):
    all_, cur = releases(b), read(b, "current.json") or {}; to = to or cur.get("prev") or next((r for r in reversed(all_) if r < cur.get("release", "")), None)
    if to not in all_: raise ValueError(f"그런 판이 없음 {to}")
    ix, home = (read(b, f"releases/{to}/{n}.json") for n in ("index", "home")); point(b, {"release": to, "built": ix["built"], "day": home["day"], "at": st.now().isoformat(timespec="seconds"), "prev": None, "rolled_back_from": cur.get("release")}); return to

def health(base):
    try:
        with urllib.request.urlopen(urllib.request.Request(f"{base.rstrip('/')}/current.json?t={stamp()}", headers={"User-Agent": "nongsan-check"}), timeout=60) as r: cur = json.loads(r.read())
    except Exception as e: return f"공개 자료를 읽지 못함 {type(e).__name__}"
    age = (st.now() - datetime.datetime.fromisoformat(cur.get("checked", cur["at"]))).total_seconds() / 3600
    return outside(cur, base) or (f"{age:.0f}시간째 갱신이 없음(마지막 기준일 {cur['day']})" if age > STALE_HOURS else "")

# ── 한 바퀴 ──
def run(argv):
    if (st.ROOT / "metadata").exists() or (bp.OUT / "index.json").exists(): print("이미 자료가 있는 폴더입니다. 덮어쓰지 않도록 빈 폴더(NONGSAN_STORAGE, NONGSAN_PUBLIC)에서만 돕니다"); return 2
    b, p = private(), public(); me = lock(b)
    if not me: print("다른 실행이 진행 중이라 하지 않음"); return 0
    code, note = 9, {}
    try:
        if not pull_state(b): print("비공개 저장소가 비어 있습니다. 먼저 seed를 실행해 주세요"); return 2
        sha = lambda s, d, m: st.manifest(s, d)["markets"].get(m, {})
        def lazy(s, d, m):                                        # 필요한 원본만 그때 받는다. 상태에는 있는데 없으면 빈 날로 넘기지 않고 멈춘다
            v = sha(s, d, m)
            if v.get("rows") and v.get("sha256"): fetch_raw(b, s, d, m, v["sha256"])
        st.FETCH = lazy; import daily_origin
        since = (st.now().date() - datetime.timedelta(25)).isoformat(); r2.many(lambda x: fetch_raw(b, *x), [x for x in raws() if x[1] >= since and not st.raw_path(*x[:3]).exists()])
        if "--days" not in argv: argv = ["--days", str(max(RECHECK, daily_origin.span(st.now().date()))), *argv]
        try: code = daily_origin.main(["--partial", *argv]); import retail; note["소매가격"] = retail.update()
        finally: note["올린 원본"], note["상태 바이트"] = push(b)      # 일부만 받았어도 받은 것은 남긴다
        # 화면 자료를 새로 만들지 못한 날에는 daily_origin이 앞선 것을 그대로 둔다. 그때는 판이 같아 아무것도 바뀌지 않는다
        note["공개"] = publish(p); cur = read(p, "current.json")
        if code == 0: point(p, {**cur, "checked": st.now().isoformat(timespec="seconds")})       # 새 거래가 없는 날에도 '확인은 했다'를 남긴다
    except Exception as e: note["오류"] = f"{type(e).__name__}: {e}"; code = code or 9
    finally: st.FETCH = None; unlock(b, me)
    print(json.dumps({"끝난 코드": code, **note, "저장소 호출": {"비공개": b.ops, "공개": p.ops}}, ensure_ascii=False)); return code

def seed():
    b = private(); me = lock(b)
    if not me: print("다른 실행이 진행 중입니다"); return 1
    try:
        if read(b, "state/current.json"): print("이미 자료가 있습니다. 덮어쓰지 않았습니다"); return 1
        n, size = push(b); print(f"올림: 원본 {n}개, 상태 {size / 1e6:.1f}MB"); return 0
    finally: unlock(b, me)

def add(src):
    src = Path(src)
    if (st.ROOT / "metadata").exists() or (bp.OUT / "index.json").exists(): print("빈 폴더(NONGSAN_STORAGE, NONGSAN_PUBLIC)에서만 돕니다"); return 2          # 상태를 풀면서 이 컴퓨터의 화면 자료를 덮지 않게
    b = private(); me = lock(b)
    if not me: print("다른 실행이 진행 중입니다. 끝난 뒤 다시 해 주세요"); return 1
    try:
        if not pull_state(b): print("비공개 저장소가 비어 있습니다. seed를 쓰세요"); return 2
        name = lambda root: {p.stem for p in (root / "metadata" / "origin").glob("????-??-??.json")}; days = name(src) - name(st.ROOT)
        for top in ("metadata", "validation", "aggregates/origin/corps", "raw", "history", "quarantine"):
            for p in (src / top).rglob("*"):
                rel = p.relative_to(src).as_posix()
                if p.is_file() and p.suffix not in (".tmp", ".lock") and any(d in rel.replace("/", "-") for d in days) and not (st.ROOT / rel).exists(): st.write_bytes(st.ROOT / rel, p.read_bytes())
        if days: n, size = push(b); print(f"더한 날짜 {len(days)}일({min(days)}~{max(days)}), 올린 파일 {n}개, 상태 {size / 1e6:.1f}MB")
        else: print("더할 날짜가 없습니다")
        return 0
    finally: unlock(b, me)

def history(src):
    """build_history.py가 만든 지난 자료를 공개한다. 상세를 먼저 올리고, 상태에 긴 흐름을 더한 뒤 새 판을 가리킨다. 이미 공개된 날과 원본은 바꾸지 않는다"""
    import build_history as bh; src = Path(src)
    if (st.ROOT / "metadata").exists() or (bp.OUT / "index.json").exists(): print("빈 폴더(NONGSAN_STORAGE, NONGSAN_PUBLIC)에서만 돕니다"); return 2
    b, p = private(), public(); me = lock(b)
    if not me: print("다른 실행이 진행 중입니다. 끝난 뒤 다시 해 주세요"); return 1
    try:
        if not pull_state(b): print("비공개 저장소가 비어 있습니다"); return 2
        L = {f.relative_to(src / "o").as_posix(): f for f in (src / "o").rglob("*.json")}; ver = st.sha("".join(k + st.sha(f.read_bytes()) for k, f in sorted(L.items())).encode())[:10]; have = p.list(f"o/{ver}/"); todo = [k for k, f in L.items() if have.get(f"o/{ver}/{k}") != f.stat().st_size]
        r2.many(lambda k: p.put(f"o/{ver}/{k}", L[k].read_bytes(), "application/json; charset=utf-8", FOREVER), todo); have = p.list(f"o/{ver}/")
        if miss := [k for k, f in L.items() if have.get(f"o/{ver}/{k}") != f.stat().st_size]: raise r2.StoreError(f"올라가지 않은 지난 자료 {len(miss)}개")
        for f in (src / "h").glob("*/*.json"): st.write_bytes(bp.OUT / "h" / f.parent.name / f.name, f.read_bytes())
        ix = st.read_json(bp.OUT / "index.json"); bh.merge(bp.OUT, {d: {i: bh.cells(bp.OUT / "d" / i / f"{d}.json") for i, v in ix["items"].items() if d in v["days"]} for d in ix["days"]})
        st.write_json(bp.OUT / "old.json", {"v": ver, "items": {i: {"name": v["name"], "cat": v["cat"], "last": v["days"][-1]} for i, v in st.read_json(src / "o" / "days.json")["items"].items()}}); push(b); out = publish(p); print(f"지난 자료 {len(L)}개 중 {len(todo)}개 올림", out); return 0
    finally: unlock(b, me)

def restore(dest):
    dest = Path(dest); b = private()
    if dest.exists() and any(dest.iterdir()): print("비어 있는 폴더를 적어 주세요"); return 1
    cur = pull_state(b, dest, dest / "화면자료"); L = list(raws(dest)); r2.many(lambda x: fetch_raw(b, *x, root=dest), L)
    extra = [k for p in ("history/", "quarantine/") for k in b.list(p)]; r2.many(lambda k: st.write_bytes(dest / k, b.get(k)), extra)
    print(f"되살림: {cur['at'][:16]} 상태, 원본 {len(L)}개(체크섬 모두 맞음), 이력 {len(extra)}개 → {dest}"); return 0

def main(a):
    c = a[0] if a else ""
    if c == "run": return run(a[1:])
    if c == "seed": return seed()
    if c == "add" and len(a) == 2: return add(a[1])
    if c == "history" and len(a) == 2: return history(a[1])
    if c == "restore" and len(a) == 2: return restore(a[1])
    if c == "publish": print(publish(public())); return 0
    if c == "releases": print("\n".join(releases(public())), "\n지금:", read(public(), "current.json")); return 0
    if c == "rollback": print("되돌림:", rollback(public(), *a[1:2])); return 0
    if c == "health": why = health(os.environ["DATA_URL"]); print(why or "정상"); return 1 if why else 0
    print(__doc__); return 2

if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    try: sys.exit(main(sys.argv[1:]))
    except (r2.StoreError, ValueError, OSError, KeyError) as e: print("실패:", type(e).__name__, e); sys.exit(1)
