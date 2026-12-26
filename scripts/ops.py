"""자동 수집의 상태 확인, 시험 실행, 백업, 복원 검증을 한곳에서 부른다. .bat 파일들이 이 파일을 쓴다.
  python scripts/ops.py status        상태를 글과 HTML(저장소 logs/status.html)로 보여 준다. API를 부르지 않는다
  python scripts/ops.py trial [일수]   저장소를 임시 폴더에 복사해 하루 작업 전체를 돌려 본다(기본 최근 1일, API 호출 있음). 실제 자료는 바뀌지 않는다
  python scripts/ops.py backup [폴더]  백업. 폴더를 적으면 기억한다
  python scripts/ops.py check-backup   백업의 체크섬을 확인하고 임시 폴더에 되살려 같은 질문의 답이 원본과 같은지 견준다"""
import datetime, html, json, os, shutil, subprocess, sys, tempfile, webbrowser
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import origin_store as st, backup

REPO = Path(__file__).resolve().parent.parent
TASK = "NongsanDaily"

def check_public(out):
    """화면 자료를 쓰기 전에 볼 것. 문제 목록을 돌려준다"""
    import build_public as bp
    ix, home, bad = st.read_json(out / "index.json"), st.read_json(out / "home.json"), []
    if not ix or not ix["days"]: return ["index.json이 비어 있음"]
    if not home or home["day"] not in ix["days"]: bad.append("home.json의 기준일이 index.json에 없음")
    elif home.get("built") != ix.get("built"): bad.append("home.json과 index.json을 만든 때가 다름(한쪽만 새 자료)")
    for i, v in ix["items"].items():
        for d in v["days"]:
            f = out / "d" / i / f"{d}.json"
            if not f.is_file(): bad.append(f"파일 없음 {i} {d}"); continue
            try: st.json.loads(f.read_bytes())
            except ValueError: bad.append(f"깨진 파일 {i} {d} (build_public.py --all 로 다시 만들기)")
    last = max(ix["days"]); names = [p for p in (out / "d").glob(f"*/{last}.json")]
    for p in names:
        t = p.read_text(encoding="utf-8", errors="replace"); bad += [f"공개하면 안 되는 칸 {k} {p.parent.name}" for k in bp.FORBIDDEN if f'"{k}"' in t]
    return bad[:10]

def task_state():
    """예약 작업이 등록돼 있는지와 다음 실행 시각. 등록 여부를 짐작하지 않고 윈도우에 묻는다"""
    if sys.platform != "win32": return {"registered": False}
    q = f"$t = Get-ScheduledTask -TaskName {TASK} -ErrorAction SilentlyContinue; if ($t) {{ $i = $t | Get-ScheduledTaskInfo; @{{state = [string]$t.State; next = [string]$i.NextRunTime; last = [string]$i.LastRunTime; result = $i.LastTaskResult}} | ConvertTo-Json -Compress }}"
    r = subprocess.run(["powershell", "-NoProfile", "-Command", q], capture_output=True, text=True, errors="replace").stdout.strip()
    return {"registered": True, **json.loads(r)} if r.startswith("{") else {"registered": False}

def status(today=None):
    today = today or st.now().date(); days = lambda n: [(today - datetime.timedelta(i)).isoformat() for i in range(1, n + 1)]
    GOOD = ("ok", "empty", "closed"); origin = {}
    for p in (st.ROOT / "metadata" / "origin").glob("????-??-??.json"):
        m = st.read_json(p)["markets"]; origin[p.stem] = "정상" if len(m) == len(st.MARKETS) and all(v["state"] in GOOD for v in m.values()) else "일부만"
    sale = sorted(p.stem for p in (REPO / "data" / "daily").glob("????-??-??.json")); s = st.read_json(REPO / "data" / "status.json") or {}; ran = st.read_json(REPO / "data" / "status_last_run.json") or {}
    last, budget = st.read_json(st.ROOT / "checkpoints" / "daily_last.json"), (st.read_json(st.ROOT / "checkpoints" / "budget.json") or {}).get(today.isoformat(), {})
    where = backup.folder(); snaps = backup.snaps(where) if where and Path(where).exists() else []
    good = [d for d, v in origin.items() if v == "정상"]
    return {"확인한 시각": st.now().isoformat(timespec="minutes")[:16].replace("T", " "),
            "원천정보(이 컴퓨터가 받음)": {"마지막으로 온전히 받은 날": max(good, default="없음"), "최근 14일 중 안 받은 날": [d for d in days(14) if d not in origin], "일부 시장만 받은 날": sorted(d for d, v in origin.items() if v != "정상"),
                "마지막 하루 작업": f"{last['at'][:16].replace('T', ' ')} {'성공' if last['exit'] == 0 else '실패(' + str(last.get('error') or last['exit']) + ')'}" if last else "실행한 적 없음", "격리된 응답": last.get("quarantined", []) if last else [], "오늘 API 호출": budget.get("origin", 0)},
            "정산정보(GitHub Actions가 받음)": {"마지막으로 받은 날": sale[-1] if sale else "없음", "마지막 수집 실행": s.get("run_at", "모름"), "최근 14일 중 없는 날": [d for d in days(14) if d not in sale], "참고": "이 컴퓨터에 내려받아 둔 사본 기준. 최신 상태는 git pull 뒤에 확인", "이 컴퓨터에서 오늘 부른 횟수": budget.get("sale", 0), "GitHub Actions 마지막 실행의 호출": ran.get("calls", "기록 없음(새 수집기를 배포하면 적힘)")},
            "오늘 API 호출 합계(이 컴퓨터)": {"원천": budget.get("origin", 0), "정산": budget.get("sale", 0), "합": budget.get("origin", 0) + budget.get("sale", 0), "안전 한도": "자료마다 9,000회. 두 API가 한도를 함께 쓰는지는 확인되지 않음(가정: 따로)"},
            "예약": task_state(), "백업": {"폴더": where or "정하지 않음", "시점 수": len(snaps), "마지막 백업": snaps[-1].stem[:13] if snaps else "없음"},
            "디스크 여유(GB)": round(shutil.disk_usage(st.ROOT).free / 1e9, 1)}

def show(s, page=False):
    text = lambda v: ", ".join(map(str, v)) or "없음" if isinstance(v, list) else ("예" if v else "아니요") if isinstance(v, bool) else str(v)
    NAME = {"registered": "윈도우 작업 스케줄러에 등록됨", "state": "상태", "next": "다음 실행", "last": "마지막 실행", "result": "마지막 결과 코드"}
    for k, v in s.items():
        if isinstance(v, dict): print(f"\n[{k}]"); [print(f"  {NAME.get(a, a)}: {text(b)}") for a, b in v.items()]
        else: print(f"{k}: {text(v)}")
    if page:
        row = lambda a, b: f"<tr><th>{html.escape(NAME.get(a, a))}<td>{html.escape(text(b))}"
        body = "".join(f"<h2>{html.escape(k)}</h2><table>{''.join(row(a, b) for a, b in v.items())}</table>" if isinstance(v, dict) else f"<p>{html.escape(k)}: <b>{html.escape(text(v))}</b></p>" for k, v in s.items())
        p = st.ROOT / "logs" / "status.html"; st.write_bytes(p, f'<!doctype html><html lang="ko"><meta charset="utf-8"><title>수집 상태</title><style>body{{font:16px/1.6 "Malgun Gothic",sans-serif;max-width:900px;margin:30px auto;color:#18221e}}h2{{font-size:20px;border-bottom:2px solid #116447}}th{{text-align:left;width:260px;font-weight:400;color:#52635c;vertical-align:top}}td,th{{padding:4px 0}}</style><h1>수집 상태</h1>{body}'.encode()); return p

def digest(root):
    """저장소 하나의 답: 날짜별 행 수·금액 합·딸기 설향 행 수. 백업을 되살린 것이 원본과 같은지 견주는 데 쓴다"""
    out = {}
    for p in sorted((Path(root) / "raw" / "origin").rglob("*.jsonl.gz")):
        d = "-".join(p.parts[-4:-1]); t = out.setdefault(d, [0, 0, 0])
        for x in st.gzip.decompress(p.read_bytes()).decode("utf-8").split("\n"):
            if x: r = json.loads(x); t[0] += 1; t[1] += round(float(r["totprc"] or 0)); t[2] += (r["gds_lclsf_cd"], r["gds_mclsf_cd"], r["gds_sclsf_cd"]) == ("08", "04", "13")
    return out

def check_backup(where):
    n, bad = backup.verify(where)
    if bad: return [f"체크섬 {len(bad)}개가 다름: {bad[:3]}"], n
    with tempfile.TemporaryDirectory(prefix="nongsan-restore-") as t:
        dest = Path(t) / "되살림"; backup.restore(where, dest); a, b = digest(dest), digest(st.ROOT)
        newer = [d for d in b if d not in a]; diff = [d for d in a if a[d] != b.get(d)]
        if newer: print("백업 뒤에 새로 받은 날:", newer)
        return ([f"되살린 자료의 답이 원본과 다른 날(백업 뒤 정정됐을 수 있음): {diff}"] if diff else []), n

def trial(n="1"):
    """실제 저장소의 복사본에서 하루 작업 전체를 돌린다"""
    with tempfile.TemporaryDirectory(prefix="nongsan-trial-") as t:
        root, out, bk = Path(t) / "저장소", Path(t) / "화면자료", Path(t) / "백업"; before = digest(st.ROOT)
        for k in ("raw", "history", "metadata", "checkpoints", "normalized", "aggregates", "validation"):
            if (st.ROOT / k).exists(): shutil.copytree(st.ROOT / k, root / k, ignore=shutil.ignore_patterns("*.lock"))
        env = {**os.environ, "NONGSAN_STORAGE": str(root), "NONGSAN_PUBLIC": str(out), "NONGSAN_BACKUP": str(bk), "PYTHONUTF8": "1"}; day = st.now().strftime("%Y-%m-%d"); path = st.ROOT / "checkpoints" / "budget.json"
        used = lambda p: (st.read_json(p) or {}).get(day, {}).get("origin", 0); had = used(root / "checkpoints" / "budget.json")
        run = lambda *a: subprocess.run([sys.executable, *a], env=env).returncode
        code = run(str(REPO / "scripts" / "daily_origin.py"), "--days", n); spent = used(root / "checkpoints" / "budget.json") - had
        real = st.read_json(path) or {}; real.setdefault(day, {})["origin"] = real.get(day, {}).get("origin", 0) + spent; st.write_json(path, real)       # 시험에 쓴 호출도 오늘 한도에 더한다
        ok = code == 0 and run(str(REPO / "scripts" / "ops.py"), "check-backup") == 0; same = digest(st.ROOT) == before
        print(f"\n시험 결과: 하루 작업 {'성공' if code == 0 else f'실패({code})'}, 백업·복원 {'성공' if ok else '실패 또는 안 함'}, API 호출 {spent}회, 실제 저장소 변화 {'없음' if same else '있음!'}")
        rec = {"at": st.now().isoformat(timespec="seconds"), "exit": code, "backup_ok": ok, "calls": spent, "real_unchanged": same}; st.write_json(st.ROOT / "logs" / "trial_last.json", rec)
        return 0 if ok and same else 1

def main(a):
    if a[:1] == ["status"]: p = show(status(), True); print(f"\n화면: {p}"); "--open" in a and webbrowser.open(p.as_uri()); return 0
    if a[:1] == ["trial"]: return trial(*a[1:2])
    if a[:1] in (["backup"], ["check-backup"]):
        where = a[1] if len(a) > 1 else backup.folder()
        if not where and a[0] == "backup" and sys.stdin.isatty(): where = input("백업할 폴더를 적어 주세요 (예: D:\\nongsan-backup): ").strip().strip('"')
        if not where: print("백업 폴더를 정하지 않았습니다. 데이터_백업.bat 을 먼저 실행해 주세요."); return 1
        try:
            if a[0] == "backup": r = backup.save(where); os.environ.get("NONGSAN_BACKUP") or st.write_json(st.ROOT / "settings.json", {**(st.read_json(st.ROOT / "settings.json") or {}), "backup": str(where)}); print(f"백업 완료: {where}\n  파일 {r['files']}개, 이번에 새로 담은 것 {r['new_files']}개({r['new_bytes'] / 1e6:.1f}MB)"); return 0
            bad, n = check_backup(where); print("문제:\n  " + "\n  ".join(bad) if bad else f"백업 확인 완료: 파일 {n}개의 체크섬이 맞고, 임시 폴더에 되살린 자료의 답이 원본과 같습니다."); return 1 if bad else 0
        except (OSError, ValueError) as e: print("실패:", e); return 1
    print(__doc__); return 2

if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8"); sys.exit(main(sys.argv[1:]))
