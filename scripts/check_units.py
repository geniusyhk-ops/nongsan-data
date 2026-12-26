"""사이트 저장본에서 단위가 g으로 남은 기록을 점검한다. 아무 파일도 고치지 않고 보정안만 CSV로 낸다.
사용: python scripts/check_units.py 결과.csv

예전 수집기는 상자 무게가 g이면 단위를 'g'으로 적었지만 물량은 이미 kg이었다. 그래서
- 단위 이름과 물량은 g → kg으로 이름만 바꾸면 된다(확실).
- 금액은 그대로 맞다.
- 최고·최저는 '원/g'을 정수로 반올림한 값이라 1000을 곱해도 ±500원/kg 오차가 남는다. 원천자료가 있는 날만 정확히 되살린다.
- kg 단위 거래가 함께 있던 날은 금액이 작은 쪽이 저장에서 빠졌다. 이것도 원천자료로만 확인된다."""
import csv, glob, json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import origin_store as st, normalize_origin as no, quality as ql

def main(out):
    rows = []; have = {p.stem for p in (st.ROOT / "metadata" / "origin").glob("*.json")}
    for p in sorted(glob.glob(str(Path(__file__).resolve().parent.parent / "data/items/*.json"))):
        for day, v in sorted(json.loads(Path(p).read_text(encoding="utf-8"))["days"].items()):
            if v.get("u") != "g": continue
            r = {"품목코드": Path(p).stem, "거래일": day, "저장 단위": "g", "저장 물량": v["q"], "금액": v["a"], "저장 최고(원/g)": v["hi"], "저장 최저(원/g)": v["lo"], "보정 단위": "kg", "보정 물량(kg)": v["q"], "어림 최고(원/kg)": v["hi"] * 1000, "어림 최저(원/kg)": v["lo"] * 1000}
            if day in have:
                g = [x for x in no.load(day, r["품목코드"]) if x["unit_name"] in ("g", "kg")]; small = [x for x in g if x["unit_name"] == "g"]; p2 = [x["price"] / x["pack_kg"] for x in ql.valid(small) if x["pack_kg"]]
                r.update({"원천 g행 물량(kg)": round(float(sum(x["weight_kg"] or 0 for x in small)), 3), "원천 g행 금액": round(float(sum(x["amount"] for x in small))), "원천 최고(원/kg)": p2 and round(float(max(p2))), "원천 최저(원/kg)": p2 and round(float(min(p2))), "빠진 kg행 금액": round(float(sum(x["amount"] for x in g if x["unit_name"] == "kg")))})
                same = small and abs(r["원천 g행 금액"] - v["a"]) <= 1 and abs(r["원천 g행 물량(kg)"] - v["q"]) <= 0.051
                r["판정"] = "원천으로 정확히 보정 가능" if same else "원천과 금액·물량이 달라 재수집 뒤 판단"
            else: r["판정"] = "단위·물량만 확실. 최고·최저는 재수집 필요"
            rows.append(r)
    keys = list(dict.fromkeys(k for r in rows for k in r))
    with open(out, "w", encoding="utf-8-sig", newline="") as f: w = csv.DictWriter(f, keys); w.writeheader(); w.writerows(rows)
    import collections; print(len(rows), dict(collections.Counter(r["판정"] for r in rows)))

if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8"); main(sys.argv[1])
