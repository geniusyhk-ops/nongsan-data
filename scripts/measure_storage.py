"""저장 형식별 용량·시간·메모리 실측. 임시 폴더에만 쓰고 지운다. 원본은 읽기만 한다.
사용: python scripts/measure_storage.py --csv 결과.csv 날짜 ...
형식마다 새 프로세스로 재서 메모리가 섞이지 않게 한다. Parquet·DuckDB는 pyarrow·duckdb가 있을 때만 잰다(없으면 '측정 못 함').
시간은 파일이 디스크 캐시에 올라온 상태(두 번째 읽기)다."""
import compression.zstd as zstd, csv, gzip, importlib.util, io, json, sqlite3, subprocess, sys, tempfile, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import origin_store as st

FORMATS = {"JSON": None, "JSON gzip": None, "JSON zstd": None, "CSV gzip": None, "SQLite": None, "SQLite+색인": None, "Parquet zstd": "pyarrow", "DuckDB": "duckdb"}
ASK = ("하루", "하루_품목", "전체기간_품종", "전체기간_품종_시장")
ITEM, VAR, MK = ("08", "04"), "13", "110001"      # 딸기, 설향, 서울가락

def peak_mb():
    if sys.platform != "win32":
        import resource; return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024
    import ctypes; from ctypes import wintypes as w
    class C(ctypes.Structure): _fields_ = [("cb", w.DWORD), ("f", w.DWORD)] + [(k, ctypes.c_size_t) for k in "peak ws a b c d page ppage".split()]
    c = C(); c.cb = ctypes.sizeof(c); g = ctypes.windll.kernel32; g.GetCurrentProcess.restype = w.HANDLE; h = ctypes.windll.psapi.GetProcessMemoryInfo; h.argtypes = [w.HANDLE, ctypes.c_void_p, w.DWORD]; h(g.GetCurrentProcess(), ctypes.byref(c), c.cb)
    return c.peak / 1e6

def files(fmt, d, day): return [d / f"{day}.{m}" for m in st.MARKETS if (d / f"{day}.{m}").exists()]
PACK = {"JSON": (lambda b: b, lambda b: b), "JSON gzip": (lambda b: gzip.compress(b, 9, mtime=0), gzip.decompress), "JSON zstd": (lambda b: zstd.compress(b, 19), zstd.decompress), "CSV gzip": (lambda b: gzip.compress(b, 9, mtime=0), gzip.decompress)}

def write(fmt, d, day, by, ks):
    if fmt in PACK:
        for m, rows in by.items():
            if fmt == "CSV gzip": s = io.StringIO(newline=""); w = csv.writer(s, lineterminator="\n"); w.writerow(ks); w.writerows([["\\N" if r.get(k) is None else r[k] for k in ks] for r in rows]); b = s.getvalue().encode()
            else: b = "".join(json.dumps(r, ensure_ascii=False, separators=(",", ":"), sort_keys=True) + "\n" for r in rows).encode()
            (d / f"{day}.{m}").write_bytes(PACK[fmt][0](b))
        return
    rows = [[r.get(k) for k in ks] for v in by.values() for r in v]
    if fmt.startswith("SQLite"):
        x = sqlite3.connect(d / "all.db"); x.execute(f"create table if not exists t({','.join(k + ' text' for k in ks)})"); x.executemany(f"insert into t values({','.join('?' * len(ks))})", rows); x.commit(); x.close()
    elif fmt == "DuckDB":
        import duckdb, pyarrow as pa; x = duckdb.connect(str(d / "all.duckdb")); t = pa.table({k: pa.array(c, pa.string()) for k, c in zip(ks, zip(*rows))})
        x.register("src", t); x.execute("create table if not exists t as select * from src limit 0"); x.execute("insert into t select * from src"); x.close()
    else:
        import pyarrow as pa, pyarrow.parquet as pq; pq.write_table(pa.table({k: pa.array(c, pa.string()) for k, c in zip(ks, zip(*rows))}), d / f"{day}.parquet", compression="zstd")

def query(fmt, d, days, item=None, var=None, mk=None):
    """조건에 맞는 행의 금액 합. 모든 형식이 같은 답을 내야 한다"""
    if fmt in PACK:
        tot = n = 0
        for day in days:
            for p in files(fmt, d, day):
                if mk and not p.name.endswith(mk): continue
                b = PACK[fmt][1](p.read_bytes()).decode()
                for r in csv.DictReader(io.StringIO(b, newline="")) if fmt == "CSV gzip" else map(json.loads, b.split("\n")[:-1]):
                    if item and (r["gds_lclsf_cd"], r["gds_mclsf_cd"]) != item or var and r["gds_sclsf_cd"] != var: continue
                    n += 1; tot += float(r["totprc"])
        return n, round(tot)
    cond = [f"trd_clcln_ymd in ({','.join(repr(x) for x in days)})"] + ([f"gds_lclsf_cd='{item[0]}' and gds_mclsf_cd='{item[1]}'"] if item else []) + ([f"gds_sclsf_cd='{var}'"] if var else []) + ([f"whsl_mrkt_cd='{mk}'"] if mk else [])
    q = "select count(*), sum(cast(totprc as double)) from {} where " + " and ".join(cond)
    if fmt.startswith("SQLite"): x = sqlite3.connect(d / "all.db"); r = x.execute(q.format("t")).fetchone(); x.close()
    elif fmt == "DuckDB": import duckdb; x = duckdb.connect(str(d / "all.duckdb"), read_only=True); r = x.execute(q.format("t")).fetchone(); x.close()
    else:
        import pyarrow.dataset as ds, pyarrow.compute as pc
        e = pc.field("trd_clcln_ymd").isin(days)
        for k, v in (("gds_lclsf_cd", item and item[0]), ("gds_mclsf_cd", item and item[1]), ("gds_sclsf_cd", var), ("whsl_mrkt_cd", mk)):
            if v: e = e & (pc.field(k) == v)
        t = ds.dataset([str(d / f"{x}.parquet") for x in days]).to_table(["totprc"], filter=e); r = (t.num_rows, sum(map(float, t["totprc"].to_pylist())))
    return r[0], round(r[1] or 0)

def child(fmt, d, days, mode):
    d = Path(d); t0 = time.time(); out = {}
    if mode == "write":
        for day in days:
            by = {m: r for m in st.MARKETS if (r := st.read_raw("origin", day, m))}; ks = sorted({k for v in by.values() for r in v for k in r}); t = time.time(); write(fmt, d, day, by, ks); out["write_s"] = out.get("write_s", 0) + time.time() - t
        if fmt == "SQLite+색인": x = sqlite3.connect(d / "all.db"); t = time.time(); x.execute("create index i on t(gds_lclsf_cd, gds_mclsf_cd, whsl_mrkt_cd, trd_clcln_ymd)"); x.commit(); x.close(); out["write_s"] += time.time() - t
        # 하루치 정정: 파일 형식은 그날을 다시 쓰고, DB는 지우고 넣는다
        day = days[-2]; by = {m: r for m in st.MARKETS if (r := st.read_raw("origin", day, m))}; ks = sorted({k for v in by.values() for r in v for k in r}); t = time.time()
        if fmt.startswith("SQLite"): x = sqlite3.connect(d / "all.db"); x.execute("delete from t where trd_clcln_ymd=?", (day,)); x.commit(); x.close()
        if fmt == "DuckDB": import duckdb; x = duckdb.connect(str(d / "all.duckdb")); x.execute("delete from t where trd_clcln_ymd=?", (day,)); x.close()
        write(fmt, d, day, by, ks); out["update_s"] = time.time() - t
        import shutil; t = time.time(); shutil.copytree(d, str(d) + "_bak"); out["copy_ok"] = all(st.sha(p.read_bytes()) == st.sha((Path(str(d) + "_bak") / p.name).read_bytes()) for p in d.iterdir()); out["copy_s"] = time.time() - t; shutil.rmtree(str(d) + "_bak"); assert out["copy_ok"]
        out["mb"] = sum(p.stat().st_size for p in d.iterdir()) / 1e6
    else:
        for name, a in (("하루", (days[-2:-1],)), ("하루_품목", (days[-2:-1], ITEM)), ("전체기간_품종", (days, ITEM, VAR)), ("전체기간_품종_시장", (days, ITEM, VAR, MK))):
            query(fmt, d, *a); t = time.time(); r = query(fmt, d, *a); out[name] = [time.time() - t, *r]
        out["peak_mb"] = peak_mb()
    print(json.dumps(out))

def main(argv):
    path = argv[argv.index("--csv") + 1] if "--csv" in argv else None; days = [a for a in argv if a[:2] == "20"]; res, ref = [], None
    for f, need in FORMATS.items():
        if need and any(importlib.util.find_spec(m) is None for m in ("pyarrow", need)): res.append({"형식": f, "비고": f"측정 못 함 ({need} 없음)"}); print(f, "측정 못 함"); continue
        with tempfile.TemporaryDirectory() as tmp:
            run = lambda mode: json.loads(subprocess.run([sys.executable, __file__, "--child", mode, f, tmp, *days], capture_output=True, text=True, encoding="utf-8", check=True).stdout)
            w, q = run("write"), run("read")
        ans = [q[k][1:] for k in ASK]; ref = ref or ans; assert ans == ref, (f, ans, ref)
        res.append({"형식": f, "일수": len(days), "MB": round(w["mb"], 2), "저장초": round(w["write_s"], 1), **{k + "_ms": round(q[k][0] * 1000) for k in ASK}, "하루갱신초": round(w["update_s"], 2), "복사와확인초": round(w["copy_s"], 2), "최대메모리MB": round(q["peak_mb"]), "비고": ""}); print(res[-1], flush=True)
    base = res[0]["MB"]
    for r in res:
        if "MB" in r: r["압축률"] = f"{base / r['MB']:.1f}배"
    size = lambda *p: sum(x.stat().st_size for d in p for x in (st.ROOT / d).rglob("*") if x.is_file()) / 1e6
    print("현재 저장소 MB", {k: round(size(k), 2) for k in ("raw/origin", "normalized", "aggregates/origin/cross", "aggregates/origin/items", "aggregates/origin/corps", "history", "metadata/master", "metadata/origin", "validation", "snapshots")})
    if path:
        with open(path, "w", encoding="utf-8-sig", newline="") as o: w = csv.DictWriter(o, ["형식", "일수", "MB", "압축률", "저장초", *(k + "_ms" for k in ASK), "하루갱신초", "복사와확인초", "최대메모리MB", "비고"]); w.writeheader(); w.writerows(res)

if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    child(sys.argv[3], sys.argv[4], sys.argv[5:], sys.argv[2]) if sys.argv[1:2] == ["--child"] else main(sys.argv[1:])
