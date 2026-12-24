"""분류 목록(catalog.json)과 시장 목록(markets.json)을 하루치 정산정보에서 만든다.
키는 DATAGO_KEY 환경변수, 없으면 로컬 키 파일에서 읽는다. 키는 출력하지 않는다."""
import json, os, sys, urllib.parse, urllib.request, collections
from pathlib import Path

KEYFILE = Path.home() / "datago_key" / "datago_key.txt"
KEY = os.environ.get("DATAGO_KEY") or KEYFILE.read_text(encoding="utf-8").strip()
DAY = sys.argv[1] if len(sys.argv) > 1 else "2026-12-23"
OUT = Path(__file__).resolve().parent.parent / "data"

MARKETS = "320101 240004 380401 350301 110001 360301 250001 370101 220001 240001 110008 371501 370401 350402 380303 380101 350101 380201 310401 210001 230001 310101 330101 320301 250003 210009 230003 310901 340101 311201 320201 330201".split()

# 큰 묶음 → 공식 대분류 코드. 표시용일 뿐, 저장 데이터에는 공식 코드를 그대로 둔다.
BUNDLES = [
    ("fruit",   "과일",      ["06", "07"]),
    ("veg",     "채소",      ["09", "10", "11", "12", "13", "14"]),
    ("mushroom","버섯",      ["17"]),
    ("grain",   "서류·곡물", ["05", "03", "04", "02", "16"]),
    ("herb",    "약용·인삼", ["19", "18"]),
    ("seafood", "수산",      ["61","62","63","64","65","66","67","71","72","73","74","75","81","82","83","84","85","76","89","93"]),
    ("livestock","축산",     []),   # 다른 출처(축산물품질평가원). 아래에서 손으로 채운다.
    ("etc",     "기타",      ["15", "22", "26", "29", "91"]),
]
# 과일과채류(08)는 중분류 이름으로 나눈다: 딸기·수박·멜론 → 과일, 나머지(토마토류) → 채소
FRUIT_FROM_08 = {"딸기", "수박", "멜론", "참외"}

# 하루치에 자료가 없던 시장도 목록에 남기려는 이름표 (휴장·미정산일 대비)
KNOWN = {"350101": "전주"}

def call(params):
    q = urllib.parse.urlencode({"serviceKey": KEY, **params}, safe="[]:")
    url = "https://apis.data.go.kr/B552845/katSale/trades?" + q
    with urllib.request.urlopen(url, timeout=60) as r:
        return json.loads(r.read().decode("utf-8", "replace"))["response"]["body"]

def fetch(market):
    rows, page = [], 1
    while True:
        b = call({"pageNo": page, "numOfRows": 1000, "returnType": "json",
                  "cond[trd_clcln_ymd::EQ]": DAY, "cond[whsl_mrkt_cd::EQ]": market,
                  "selectable": "whsl_mrkt_cd,whsl_mrkt_nm,gds_lclsf_cd,gds_lclsf_nm,gds_mclsf_cd,gds_mclsf_nm,gds_sclsf_cd,gds_sclsf_nm"})
        it = (b.get("items") or {}).get("item") or []
        rows += [it] if isinstance(it, dict) else it
        if page * 1000 >= int(b["totalCount"]) or not it:
            return rows
        page += 1

def bundle_of(lcd, mnm):
    if lcd == "08":
        return "fruit" if mnm in FRUIT_FROM_08 else "veg"
    for bid, _, codes in BUNDLES:
        if lcd in codes:
            return bid
    return "etc"

def main():
    tree = collections.OrderedDict()   # (l_cd,l_nm) -> (m_cd,m_nm) -> {s_cd: s_nm}
    mk = {}
    for cd in MARKETS:
        for x in fetch(cd):
            mk[x["whsl_mrkt_cd"]] = x["whsl_mrkt_nm"]
            l = (x["gds_lclsf_cd"], x["gds_lclsf_nm"]); m = (x["gds_mclsf_cd"], x["gds_mclsf_nm"])
            tree.setdefault(l, {}).setdefault(m, {})[x["gds_sclsf_cd"]] = x["gds_sclsf_nm"]
    bundles = {bid: {"id": bid, "name": nm, "groups": {}} for bid, nm, _ in BUNDLES}
    for (lcd, lnm), ms in sorted(tree.items()):
        for (mcd, mnm), ss in sorted(ms.items()):
            b = bundles[bundle_of(lcd, mnm)]
            g = b["groups"].setdefault(lcd, {"code": lcd, "name": lnm, "items": []})
            g["items"].append({"id": f"{lcd}-{mcd}", "code": mcd, "name": mnm,
                               "subs": [{"code": c, "name": n} for c, n in sorted(ss.items())]})
    out = []
    for bid, nm, _ in BUNDLES:
        b = bundles[bid]
        b["groups"] = list(b["groups"].values())
        out.append(b)
    # 축산: 출처·단위가 달라 손으로 정의한다 (축산물품질평가원 API)
    for b in out:
        if b["id"] == "livestock":
            b["source"] = "축산물품질평가원"
            b["unit"] = "도체 kg당 원, 두수"
            b["groups"] = [
                {"code": "cattle", "name": "소", "items": [{"id": "cattle-han", "name": "한우"}, {"id": "cattle-yuk", "name": "육우"}]},
                {"code": "pig", "name": "돼지", "items": [{"id": "pig-skin", "name": "박피"}, {"id": "pig-tang", "name": "탕박"}]},
            ]
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "catalog.json").write_text(json.dumps({"basis_date": DAY, "bundles": out}, ensure_ascii=False, indent=1), encoding="utf-8")
    (OUT / "markets.json").write_text(json.dumps([{"code": c, "name": mk.get(c) or KNOWN.get(c, c)} for c in MARKETS], ensure_ascii=False, indent=1), encoding="utf-8")
    for b in out:
        n_items = sum(len(g["items"]) for g in b["groups"])
        print(f'{b["name"]}: 대분류 {len(b["groups"])}, 품목(중분류) {n_items}')
    print("시장", len(mk))

if __name__ == "__main__":
    main()
