"""품목 목록(data/catalog.json)을 표준코드와 실제 거래 이력으로 만든다. 가격 자료는 건드리지 않는다.

  python scripts/build_catalog.py                    저장된 자료만으로 다시 만든다 (API 호출 없음)
  python scripts/build_catalog.py --refresh-master   표준코드(katCode/goods)를 새로 받아 data/master/goods.json 갱신 후 만든다

- data/master/goods.json : 공식 기준정보 전체(약 1만 5천 건). 화면은 읽지 않는다.
- data/catalog.json      : data/items/ 에 거래 이력이 있는 품목만. 품목마다 처음·마지막 거래일과 거래일 수를 넣는다.
키는 DATAGO_KEY 환경변수, 없으면 로컬 키 파일에서 읽는다. 키는 출력하지 않는다."""
import datetime, json, os, sys, urllib.parse, urllib.request
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import origin_store as st

KEYFILE = Path.home() / "datago_key" / "datago_key.txt"
OUT = Path(__file__).resolve().parent.parent / "data"

# 정산정보로 모으는 시장. 표준코드의 210005(부산국제수산)는 빠져 있다: 넣으면 그날부터 수산 합계가 뛰므로 과거분과 함께 넣어야 한다.
MARKETS = "320101 240004 380401 350301 110001 360301 250001 370101 220001 240001 110008 371501 370401 350402 380303 380101 350101 380201 310401 210001 230001 310101 330101 320301 250003 210009 230003 310901 340101 311201 320201 330201".split()

# 큰 묶음 → 공식 대분류 코드. 표시용일 뿐, 저장 데이터에는 공식 코드를 그대로 둔다.
BUNDLES = [
    ("fruit",   "과일",      ["06", "07"]),
    ("veg",     "채소",      ["09", "10", "11", "12", "13", "14"]),
    ("mushroom","버섯",      ["17"]),
    ("grain",   "서류·곡물", ["05", "01", "02", "03", "04", "16"]),
    ("herb",    "약용·인삼", ["19", "18"]),
    ("seafood", "수산",      ["61","62","63","64","65","66","67","71","72","73","74","75","76","77","78","81","82","83","84","85","86","87","89","93"]),
    ("livestock","축산",     []),   # 다른 출처(축산물품질평가원). 아래에서 손으로 채운다.
    ("etc",     "기타",      ["15", "21", "22", "26", "29", "34", "43", "47", "52", "91"]),
]
# 과일과채류(08)는 중분류 이름으로 나눈다: 딸기·수박·멜론 → 과일, 나머지(토마토류) → 채소
FRUIT_FROM_08 = {"딸기", "수박", "멜론", "참외"}

LIVESTOCK = [   # 출처·단위가 달라 손으로 정의한다
    {"code": "cattle", "name": "소", "items": [{"id": "cattle-han", "name": "한우"}, {"id": "cattle-yuk", "name": "육우"}]},
    {"code": "pig", "name": "돼지", "items": [{"id": "pig-skin", "name": "박피"}, {"id": "pig-tang", "name": "탕박"}]},
]

def call(params, path="katSale/trades"):
    key = os.environ.get("DATAGO_KEY") or KEYFILE.read_text(encoding="utf-8").strip()
    q = urllib.parse.urlencode({"serviceKey": key, **params}, safe="[]:")
    with urllib.request.urlopen(f"https://apis.data.go.kr/B552845/{path}?{q}", timeout=60) as r:
        return json.loads(r.read().decode("utf-8", "replace"))["response"]["body"]

def bundle_of(lcd, mnm):
    """묶음 id. 정해 두지 않은 대분류는 None (버리지 않고 '기타'에 넣되 unclassified로 알린다)"""
    if lcd == "08":
        return "fruit" if mnm in FRUIT_FROM_08 else "veg"
    return next((bid for bid, _, codes in BUNDLES if lcd in codes), None)

def merge_master(old, new, today):
    """코드표를 합친다. new = {코드: 이름}. 사라진 코드는 지우지 않고 gone 날짜만 적고, 이름이 바뀌면 예전 이름을 was에 남긴다."""
    for k, name in new.items():
        cur = old.setdefault(k, {"n": name, "since": today})
        if cur["n"] != name:
            cur.setdefault("was", []).append([today, cur["n"]]); cur["n"] = name
        cur.pop("gone", None)
    for k in old.keys() - new.keys():
        old[k].setdefault("gone", today)
    return old

def fetch_codes(kind):
    rows, page = [], 1
    while True:
        b = call({"pageNo": page, "numOfRows": 10000, "returnType": "json"}, "katCode/" + kind)
        it = (b.get("items") or {}).get("item") or []
        rows += it
        if len(rows) >= int(b["totalCount"]) or not it:
            break
        page += 1
    if len(rows) != int(b["totalCount"]):
        raise ValueError(f"표준코드 {kind} 행 수 불일치")
    return rows

def refresh_master():
    p = OUT / "master" / "goods.json"; p.parent.mkdir(parents=True, exist_ok=True)
    old = json.loads(p.read_text(encoding="utf-8"))["goods"] if p.exists() else {}
    new = {"|".join((x["gds_lclsf_cd"], x["gds_mclsf_cd"], x["gds_sclsf_cd"])): [x["gds_lclsf_nm"].strip(), x["gds_mclsf_nm"].strip(), x["gds_sclsf_nm"].strip()]
           for x in fetch_codes("goods")}
    goods = merge_master(old, new, datetime.date.today().isoformat())
    p.write_text(json.dumps({"source": "katCode/goods", "goods": goods}, ensure_ascii=False, separators=(",", ":"), sort_keys=True), encoding="utf-8")
    print("표준코드", len(new))

def build(goods, traded, old=None):
    """goods: 표준코드, traded: {품목id: 거래일 목록}, old: 예전 catalog (코드가 폐지돼도 이름을 잃지 않게)"""
    names, subs, was = {}, {}, {}
    for b in (old or {}).get("bundles", []):
        for g in b["groups"]:
            for i in g["items"]:
                was[i["id"]] = (g["name"], i["name"], {s["code"]: s["name"] for s in i.get("subs", [])})
    for k, v in goods.items():
        l, m, s = k.split("|")
        names[f"{l}-{m}"] = v["n"][:2]; subs.setdefault(f"{l}-{m}", {})[s] = v["n"][2]
    groups, odd = {bid: {} for bid, _, _ in BUNDLES}, []
    for item, days in sorted(traded.items()):
        l, m = item.split("-")
        lnm, mnm = names.get(item) or was.get(item, (f"대분류 {l}", f"미등록 {item}"))[:2]
        bid = bundle_of(l, mnm)
        if bid is None or item not in names:
            odd.append(item)
        g = groups[bid or "etc"].setdefault(l, {"code": l, "name": lnm, "items": []})
        g["items"].append({"id": item, "code": m, "name": mnm, "first": min(days), "last": max(days), "n": len(days),
                           "subs": [{"code": c, "name": n} for c, n in sorted({**was.get(item, ("", "", {}))[2], **subs.get(item, {})}.items())]})
    groups["livestock"] = {g["code"]: g for g in LIVESTOCK}
    out = []
    for bid, nm, _ in BUNDLES:
        b = {"id": bid, "name": nm, "groups": list(groups[bid].values())}
        if bid == "livestock":
            b.update(source="축산물품질평가원", unit="도체 kg당 원, 두수")
        out.append(b)
    return {"basis": "거래 이력 + 표준코드", "basis_date": max((max(d) for d in traded.values()), default=""), "items": len(traded),
            "unclassified": odd, "bundles": out}

def write():
    """collect.py가 저장을 마칠 때마다 부른다. API를 부르지 않는다."""
    load = lambda p: json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}
    traded = {p.stem: d for p in (OUT / "items").glob("*.json") if (d := list(load(p)["days"]))}
    cat = build(load(OUT / "master" / "goods.json").get("goods", {}), traded, load(OUT / "catalog.json"))
    text = json.dumps(cat, ensure_ascii=False, separators=(",", ":"))
    st.write_bytes(OUT / "catalog.json", text.encode("utf-8"))
    print("품목 목록", cat["items"], "미분류", cat["unclassified"])
    return cat

if __name__ == "__main__":
    if "--refresh-master" in sys.argv:
        refresh_master()
    write()
