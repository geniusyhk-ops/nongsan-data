"""화면 자료를 나누는 방식별 용량·파일 수·한 화면이 내려받는 양을 실제 자료로 잰다. 임시 폴더에만 쓴다.
사용: python scripts/measure_layouts.py 결과.csv     12월에 이어서 받은 날로 재고, 1년치는 장이 선 날 평균 × 300일로 어림한다(실측이 아니라 추정)"""
import collections, csv, gzip, json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_public as bp
YEAR, dump = 300, lambda o: json.dumps(o, ensure_ascii=False, separators=(",", ":")).encode()

def table(o):
    """칸 이름표를 뺀 줄 단위 값. 여러 날을 한 파일로 묶을 때 이름표를 한 번만 쓰려고 푼다"""
    c = o["c"]; return [[*(c[k][0][c[k][2][i] if c[k][2] else 0] for k in c), o["p"][i], o["k"][i], o["n"][i], o["q"][i], o["a"].get(str(i))] for i in range(len(o["p"]))]

def merge(days):
    """{날짜: 파일} → 한 파일. 열마다 사전 하나, 줄마다 번호"""
    keys = list(next(iter(days.values()))["c"]); dic = [{} for _ in keys]; out = {}
    for d, o in days.items():
        r = table(o); out[d] = [[dic[j].setdefault(json.dumps(x[j]), len(dic[j])) for x in r] for j in range(len(keys))] + [[x[len(keys) + j] for x in r] for j in range(5)]
    return {"keys": keys, "dic": [[json.loads(v) for v in m] for m in dic], "days": out}

def summary(o, drop):
    """가격을 지우고 조건별 건수·물량·금액만 남긴다. drop이면 산지·출하 구분도 합친다"""
    c = [k for k in o["c"] if not (drop and k in ("sido", "gu", "ship", "kind"))]; g = collections.defaultdict(lambda: [0, 0, 0.0, 9e15, 0])
    for i, p in enumerate(o["p"]):
        x = g[tuple(o["c"][k][0][o["c"][k][2][i] if o["c"][k][2] else 0] for k in c) + (o["k"][i],)]; x[0] += o["n"][i]; x[1] += o["q"][i]; x[2] += o["a"].get(str(i), (p or 0) * o["q"][i]); x[3] = min(x[3], p or 0); x[4] = max(x[4], p or 0)
    dic = [{} for _ in range(len(c) + 1)]; cols = [[dic[j].setdefault(k[j], len(dic[j])) for k in g] for j in range(len(c) + 1)]
    return {"dic": [list(m) for m in dic], "cols": cols, "v": [[round(v[j], 2) for v in g.values()] for j in range(5)]}

def main(path):
    ix = json.loads((bp.OUT / "index.json").read_text(encoding="utf-8")); days = [d for d in sorted(ix["days"]) if d[:7] == "2026-12"]; raw = {(p.parent.name, p.stem): p.read_bytes() for d in days for p in (bp.OUT / "d").glob(f"*/{d}.json")}
    data = {k: json.loads(v) for k, v in raw.items()}; items = sorted({i for i, _ in data}); traded = sum(sum(sum(o["n"]) for (i, x), o in data.items() if x == d) > 20000 for d in days); berry = [k for k in raw if k[0] == "08-04"]
    by = lambda i: {d: data[i, d] for d in days if (i, d) in data}
    L = {"지금 방식: 품목×하루 (JSON)": ({f"{i}/{d}": b for (i, d), b in raw.items()}, [f"{i}/{d}" for i, d in berry]),
         "하루 한 파일 (전 품목)": ({d: dump({i: data[i, d] for i in items if (i, d) in data}) for d in days}, days),
         "품목×달 한 파일": ({i: dump(merge(by(i))) for i in items}, ["08-04"]),
         "요약만 (가격 분포 없음)": ({i: dump({d: summary(o, False) for d, o in by(i).items()}) for i in items}, ["08-04"]),
         "요약만, 산지·출하 구분 합침": ({i: dump({d: summary(o, True) for d, o in by(i).items()}) for i in items}, ["08-04"])}
    rows = []
    for name, (files, need) in L.items():
        z = {k: len(gzip.compress(v, 6)) for k, v in files.items()}; mb, gz = sum(map(len, files.values())) / 1e6, sum(z.values()) / 1e6; per = gz / traded; months = "달" in name or "요약" in name
        count = len(files) * (12 if months else YEAR / traded); rows.append([name, len(files), round(mb, 1), round(gz, 1), round(sum(z[k] for k in need) / 1000), len(need), round(mb / traded * YEAR), round(per * YEAR), round(count)])
    r = {x[0]: x for x in rows}; now, month, slim = (rows[i] for i in (0, 2, 4)); a = lambda x, j, n: x[j] / traded * n
    rows.append(["최근 90일 상세 + 그 전은 요약 (계산값)", "", "", "", "", "", round(a(month, 2, 75) + a(slim, 2, YEAR - 75)), round(a(month, 3, 75) + a(slim, 3, YEAR - 75)), round(len(items) * 12)])
    with open(path, "w", encoding="utf-8-sig", newline="") as o: w = csv.writer(o); w.writerow(["방식", "파일 수", "크기(MB)", "gzip(MB)", "딸기 화면이 받는 양(KB, gzip)", "딸기 화면 요청 수", "1년 추정(MB)", "1년 추정 gzip(MB)", "1년 추정 파일 수"]); w.writerows(rows)
    print(f"{days[0]}~{days[-1]} {len(days)}일, 거래가 많은 날 {traded}일, 품목 {len(items)}개"); [print(x) for x in rows]

if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8"); main(sys.argv[1])
