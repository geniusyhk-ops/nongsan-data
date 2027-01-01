"""긴 기간 자료. 화면이 1년 넘는 흐름과 지난 날짜를 볼 때만 받는 파일을 만든다. API를 부르지 않는다.

  python scripts/build_history.py 폴더      이 컴퓨터의 원천으로 build_public.SINCE 앞의 모든 날을 만든다. 멈추면 같은 명령을 다시. 올리는 것은 cloud.py history 폴더

- h/<품목>/<해>.json   {날짜: {시장: {품종: [kg, 금액]}}}  경매의 유효 거래 중 kg으로 바꿀 수 있는 것(build_home.cells와 같은 기준). 새 날은 build_public이 날마다 더한다
- o/<품목>/<날짜>.json  지난 날의 상세. d/와 같은 형식이며 한 번 만들면 바뀌지 않는다
- o/days.json           지난 날의 상태와 품목별 거래일"""
import collections, json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import origin_store as st

def cells(path):
    import build_home
    out = {}
    for k, (kg, a, n) in build_home.cells(path, ("market", "variety")).items():
        if kg > 0: out.setdefault(k[0], {})[k[2]] = [round(kg, 1), round(a)]
    return out

def merge(root, days):
    """days = {날짜: {품목: cells}}. 그날 값은 통째로 바꾼다. 정정으로 사라진 품목의 옛 값도 지운다"""
    for year in {d[:4] for d in days}:
        new = {d: v for d, v in days.items() if d[:4] == year}
        for i in {p.parent.name for p in (root / "h").glob(f"*/{year}.json")} | {i for v in new.values() for i in v}:
            p = root / "h" / i / f"{year}.json"; was = st.read_json(p) or {}; now = {d: v for d, v in was.items() if d not in new} | {d: v[i] for d, v in new.items() if v.get(i)}
            if now != was: st.write_bytes(p, json.dumps(dict(sorted(now.items())), ensure_ascii=False, separators=(",", ":")).encode())

def stamp(root, ix):
    """품목마다 해별 파일의 지문을 index에 적는다"""
    for v in ix["items"].values(): v.pop("h", None)
    for p in sorted((root / "h").glob("*/*.json")):
        for k in ("items", "past"):
            if p.parent.name in ix.get(k, {}): ix[k][p.parent.name].setdefault("h", {})[p.stem] = st.sha(p.read_bytes())[:10]
    return ix

BASE, FARM = ("2025-07-01", "2026-06-30"), ("fruit", "veg", "mush", "grain")
def index(by, groups):
    """시세밭 지수. by = {품목: {날짜: [kg, 금액]}}, groups = {품목: 분류}. {"base": 기준 기간, "days": [날짜], "v": {all·분류: [값 또는 None]}}. 기준 기간을 덮지 못하면 None
    그날 가격으로 산 장바구니 값 ÷ 기준 기간 평균 가격으로 산 같은 장바구니 값 × 100. 장바구니는 기준 기간의 같은 철(달력 날짜 앞뒤 15일)에 거래된 물량이라, 그날 어떤 품목이 많이 나왔는지는 지수를 움직이지 않는다
    거래금액이 기준 기간 하루 중앙값의 절반이 안 되는 날(휴장·명절)은 값을 내지 않고, 그 가격을 쓰지도 않는다. 그날 거래가 없는 품목은 14일 안의 마지막 가격을 쓴다"""
    import datetime, statistics; day = datetime.date.fromisoformat; slot = lambda d: (day("2025" + ("-02-28" if d[4:] == "-02-29" else d[4:])) - day("2025-01-01")).days
    days = sorted({d for v in by.values() for d in v}); inside = [d for d in days if BASE[0] <= d <= BASE[1]]
    if len(inside) < 200 or (day(inside[0]) - day(BASE[0])).days > 7 or (day(BASE[1]) - day(inside[-1])).days > 7: return None
    base, basket = {}, {}
    for i, v in by.items():
        w = [(d, *v[d]) for d in v if BASE[0] <= d <= BASE[1] and v[d][0] > 0]
        if groups[i] not in FARM or len(w) < 20: continue
        base[i] = sum(x[2] for x in w) / sum(x[1] for x in w); kg = [0.0] * 365
        for d, k, _ in w: kg[slot(d)] += k
        basket[i] = [sum(kg[(c + j) % 365] for j in range(-15, 16)) for c in range(365)]
    total = {d: sum(by[i][d][1] for i in base if d in by[i]) for d in days}; least = statistics.median(total[d] for d in inside) / 2; last, out = {}, {g: [] for g in ("all", *FARM)}
    for d in days:
        if total[d] < least: [x.append(None) for x in out.values()]; continue
        for i in base:
            if by[i].get(d, [0])[0] > 0: last[i] = (day(d), by[i][d][1] / by[i][d][0])
        c, ok = slot(d), [i for i in last if (day(d) - last[i][0]).days <= 14]
        for g, x in out.items(): L = [i for i in ok if g in ("all", groups[i])]; z = sum(basket[i][c] * base[i] for i in L); x.append(round(sum(basket[i][c] * last[i][1] for i in L) / z * 100, 1) if z else None)
    return {"base": BASE, "days": days, "v": out}

def flow(root, ix, n=400):
    """시장 흐름 화면(next/flow.js)이 읽는 한 파일: 최근 n거래일의 품목별 하루 합계. {days: [날짜], items: {품목: {g 분류, k [kg], a [금액]}}, x: 시세밭 지수(days와 같은 차례)}. h/와 같은 기준이고 거래가 없는 날은 0"""
    import build_home; by = {}
    for p in (root / "h").glob("*/*.json"):
        i = p.parent.name
        if i in ix["items"] or i in ix.get("past", {}):
            for d, m in st.read_json(p).items(): v = [x for y in m.values() for x in y.values()]; by.setdefault(i, {})[d] = [sum(x[0] for x in v), sum(x[1] for x in v)]
    days = sorted({d for v in by.values() for d in v})[-n:]; kg = lambda x: round(x) if x >= 100 else round(x, 1); x = index(by, {i: build_home.group_of(i) for i in by})
    return {"days": days, **({"x": {"base": x["base"], "v": {g: v[-n:] for g, v in x["v"].items()}}} if x else {}), "items": {i: {"g": build_home.group_of(i), "k": [kg(v[d][0]) if d in v else 0 for d in days], "a": [v[d][1] if d in v else 0 for d in days]} for i, v in sorted(by.items()) if any(d in v for d in days)}}

def main(folder):
    import build_public as bp
    root = Path(folder); names = {"-".join(k.split("|")[:2]): n for k, n in bp.no.master("goods").items()}; skip = []
    def name(i, r):
        """[분류, 이름]. build_public과 같은 순서: 코드표, 없으면 원자료에 적힌 이름"""
        n, raw = names.get(i), next((x["item_name"].strip() for x in r if (x.get("item_name") or "").strip()), ""); return list(n[:2]) if n and n[1] else ["", raw] if raw and raw != i else None
    for d in [p.stem for p in sorted((st.ROOT / "metadata" / "origin").glob("*.json")) if p.stem < bp.SINCE]:
        done = root / "day" / f"{d}.json"; m = st.manifest("origin", d)["markets"]
        if any(m.get(c, {}).get("state") not in ("ok", "empty", "closed") for c in st.MARKETS): skip.append(d); continue
        sig = st.sha((bp.cl.signature(d) + bp.no.SORT_KEY).encode())[:16]
        if (st.read_json(done) or {}).get("sig") == sig: continue
        packed, rows = bp.day_files(d); called = {i: n for i in packed if (n := name(i, rows[i]))}; packed = {i: packed[i] for i in called}          # 이름을 모르는 품목은 내보내지 않는다
        for i, p in packed.items(): st.write_bytes(root / "o" / i / f"{d}.json", bp.dump(p))
        merge(root, {d: {i: cells(root / "o" / i / f"{d}.json") for i in packed}}); meta = bp.day_meta(d, m); meta.pop("sig")
        st.write_json(done, {"sig": sig, "meta": meta, "items": called}); print(d, len(packed), "품목", flush=True)
    days, items = {}, collections.defaultdict(lambda: {"days": []})
    for p in sorted((root / "day").glob("*.json")):
        o = st.read_json(p); days[p.stem] = o["meta"]
        for i, v in o["items"].items(): t = items[i]; t["cat"], t["name"] = v; t["days"].append(p.stem)
    st.write_bytes(root / "o" / "days.json", bp.dump({"days": days, "items": items}))
    print(f"지난 자료 {len(days)}일({min(days, default='')}~{max(days, default='')}), {len(items)}품목, 다 받지 않아 뺀 날 {skip}"); return 1 if skip else 0

if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8"); sys.exit(main(sys.argv[1]) if len(sys.argv) == 2 else print(__doc__) or 2)