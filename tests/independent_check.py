"""프로그램의 계산 코드를 전혀 불러오지 않고 원본 파일에서 직접 다시 센 값과 case_table.py 결과 CSV를 견준다.
사용: python -X utf8 tests/independent_check.py 결과.csv 품목대분류 품목중분류 2026-12-23 [시장코드]
순액 평균은 모든 줄, 유효 평균·분포는 음수·취소 추정이 없는 줄만 견준다(취소 추정은 규칙 자체가 프로그램의 것이라 독립 검산 대상이 아니다)."""
import csv, glob, gzip, json, os, statistics, sys
from fractions import Fraction as F
from pathlib import Path
out, L, M, day, mk = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], (sys.argv + ["110001"])[5]
root = Path(os.environ.get("NONGSAN_STORAGE") or Path.home() / "nongsan-storage")
rows = [json.loads(x) for x in gzip.open(root / "raw/origin" / day[:4] / day[5:7] / day[8:] / f"{mk}.jsonl.gz", "rt", encoding="utf-8", newline="\n")]
rows = [r for r in rows if r["gds_lclsf_cd"] == L and r["gds_mclsf_cd"] == M]
near = lambda text, v: abs(float(text) - float(v)) < 0.006
n = full = 0; bad = []
for c in csv.DictReader(open(out, encoding="utf-8-sig")):
    g = [r for r in rows if (r["gds_sclsf_nm"], r["grd_nm"], r["pkg_nm"], r["corp_nm"], r["unit_nm"]) == (c["품종"], c["등급"], c["포장"], c["법인"], "kg") and F(r["unit_qty"]) == F(c["상자kg"])]
    n += 1; q = sum(F(r["qty"]) for r in g); a = sum(F(r["totprc"]) for r in g)
    if q > 0 and not near(c["순액평균"], a / q): bad.append((c["품종"], c["법인"], "순액평균", c["순액평균"], float(a / q)))
    if int(c["음수행"]) or int(c["뺀거래"]): continue
    v = [(F(r["scsbd_prc"]), F(r["qty"]), F(r["totprc"])) for r in g if F(r["qty"]) > 0 and F(r["scsbd_prc"]) > 0]; full += 1; p = [x[0] for x in v]; w = sum(x[1] for x in v)
    want = {"유효거래": len(v), "유효상자": w, "유효평균": sum(x[2] for x in v) / w, "중앙": statistics.median(p), "최저": min(p), "최고": max(p)}
    if len(p) > 1: q1, _, q3 = statistics.quantiles(p, n=4, method="inclusive"); want.update({"25%": q1, "75%": q3})
    if "내가격" in c:
        m = F(c["내가격"]); want.update({"더낮은거래%": F(100 * sum(x < m for x in p), len(p)), "같은거래%": F(100 * sum(x == m for x in p), len(p)), "더높은물량%": 100 * sum(x[1] for x in v if x[0] > m) / w, "평균대비": m - want["유효평균"], "중앙대비": m - want["중앙"]})
    bad += [(c["품종"], c["법인"], k, c[k], float(x)) for k, x in want.items() if not near(c[k], x)]
print(f"{Path(out).name}: 순액 {n}줄, 유효 거래 {full}줄 검산, 다른 값 {len(bad)}개", bad[:5]); sys.exit(bool(bad))
