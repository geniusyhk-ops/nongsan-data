"""저장소를 다른 디스크(외장·동기화 폴더)에 백업하고 되살린다. 원본 저장소는 읽기만 한다.

  python scripts/backup.py save D:\\nongsan-backup              바뀐 파일만 더해 새 시점을 만든다
  python scripts/backup.py verify D:\\nongsan-backup            모든 파일의 체크섬 확인
  python scripts/backup.py restore D:\\nongsan-backup 빈폴더 [시점]   되살리며 체크섬 확인. 비어 있지 않은 폴더에는 쓰지 않는다

구조: objects/<앞 두 글자>/<sha256>  내용이 이름이라 한 번 쓰면 바뀌지 않는다. 원본이 나중에 망가져도 예전 백업을 덮어쓰지 않는다.
      snapshots/<시각>.json          그 시점의 {경로: [sha256, 크기]}
클라우드(R2 등)에는 이 폴더를 그대로 올리면 된다. objects는 추가만 되므로 새 파일만 보내면 되고, 업로드는 이 스크립트가 하지 않는다.
normalized·aggregates는 원본에서 다시 만들 수 있어 뺀다."""
import os, shutil, sys, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import origin_store as st

KEEP = ("raw", "history", "metadata", "quarantine", "snapshots", "checkpoints", "validation")

def folder():
    """백업 폴더. 환경변수 NONGSAN_BACKUP이 먼저이고, 없으면 저장소의 settings.json. 정하지 않았으면 None"""
    return os.environ.get("NONGSAN_BACKUP") or (st.read_json(st.ROOT / "settings.json") or {}).get("backup")

def obj(target, h): return Path(target) / "objects" / h[:2] / h
def snaps(target): return sorted((Path(target) / "snapshots").glob("*.json"))

def save(target, root=None):
    root, target = Path(root or st.ROOT), Path(target)
    if target.resolve().is_relative_to(root.resolve()): raise ValueError("백업 폴더가 저장소 안에 있습니다")
    # 상태 파일이 말하는 원본과 실제 원본이 다르면 백업하기 전에 멈춘다. 망가진 것을 정상 시점으로 남기지 않는다
    want = {f"raw/{p.parent.name}/{d[:4]}/{d[5:7]}/{d[8:]}/{m}.jsonl.gz": v["sha256"] for p in (root / "metadata").glob("*/????-??-??.json") for d in [p.stem] for m, v in st.read_json(p)["markets"].items() if v.get("sha256") and v.get("rows")}
    files, new, size = {}, 0, 0
    todo = [p for k in KEEP if (root / k).exists() for p in sorted((root / k).rglob("*")) if p.is_file() and p.suffix not in (".tmp", ".lock")]
    need = sum(p.stat().st_size for p in todo); target.mkdir(parents=True, exist_ok=True)
    if shutil.disk_usage(target).free < need * 1.1: raise OSError("백업 디스크의 남은 공간이 모자랍니다")
    for p in todo:
        b = p.read_bytes(); h = st.sha(b); rel = p.relative_to(root).as_posix()
        if want.pop(rel, h) != h: raise ValueError(f"원본이 상태 기록과 다릅니다: {rel}")
        files[rel] = [h, len(b)]; o = obj(target, h)
        if not o.exists(): st.write_bytes(o, b); new += 1; size += len(b)
    if want: raise ValueError(f"상태에는 있는데 파일이 없습니다: {list(want)[:3]}")
    name = st.now().strftime("%Y%m%dT%H%M%S%f"); st.write_json(target / "snapshots" / f"{name}.json", files)
    return {"snapshot": name, "files": len(files), "bytes": need, "new_files": new, "new_bytes": size}

def verify(target):
    """(확인한 파일 수, 문제 목록). 모든 시점이 가리키는 파일을 확인한다"""
    ref = {h: rel for s in snaps(target) for rel, (h, _) in st.read_json(s).items()}; bad = []
    for h, rel in ref.items():
        o = obj(target, h)
        if not o.exists(): bad.append(f"없음 {rel}")
        elif st.sha(o.read_bytes()) != h: bad.append(f"손상 {rel}")
    return len(ref), bad

def restore(target, dest, name=None):
    dest = Path(dest); s = snaps(target); s = [p for p in s if p.stem == name] if name else s[-1:]
    if not s: raise ValueError("그 시점의 백업이 없습니다")
    if dest.exists() and any(dest.iterdir()): raise ValueError("되살릴 폴더가 비어 있지 않습니다")
    files = st.read_json(s[0])
    for rel, (h, _) in files.items():
        b = obj(target, h).read_bytes()
        if st.sha(b) != h: raise ValueError(f"백업 파일 손상: {rel}")
        st.write_bytes(dest / rel, b)
    return len(files)

if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8"); a = sys.argv[1:]; t = time.time()
    if len(a) < 2 or a[0] not in ("save", "verify", "restore") or a[0] == "restore" and len(a) < 3: print(__doc__); sys.exit(2)
    try: r = save(a[1]) if a[0] == "save" else verify(a[1]) if a[0] == "verify" else restore(*a[1:4])
    except (OSError, ValueError) as e: print("실패:", e); sys.exit(1)
    print(a[0], r, f"{time.time() - t:.1f}초"); sys.exit(1 if a[0] == "verify" and r[1] else 0)
