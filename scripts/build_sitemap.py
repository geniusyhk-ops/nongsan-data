"""검색엔진에 알릴 주소 목록(sitemap.xml)을 만든다. 거래가 충분한 품목·품종과 시장만 넣는다. 배포할 때 주소를 정해 한 번 돌린다.
9단계부터 배포본의 사이트맵은 scripts/build_pages.cjs가 실제로 만든 쪽만 적는다. 이 파일은 쪽을 만들지 않는 ?item=… 주소 방식에만 쓴다.
사용: python scripts/build_sitemap.py https://사이트주소/next/ 저장할파일.xml"""
import json, sys, urllib.parse
from pathlib import Path
from xml.sax.saxutils import escape
OUT = Path(__file__).resolve().parent.parent / "precise" / "data"

def urls(base, ix, home, lost=None):
    """lost: 순위에는 있는데 품목 목록(index.json)에 없는 품목을 여기에 모은다. 없는 품목은 빼고 계속한다"""
    q = lambda **k: base + "?" + urllib.parse.urlencode(k, quote_via=urllib.parse.quote); yield base; yield from (q(view=v) for v in ("list", "markets", "stats")); yield from (q(view="rank", sort=k) for k in ("up", "down", "swing", "volup", "voldn", "amount"))
    for m in sorted({home["corps"][c][1] for _, c, *_ in home["by"]}): yield q(view="market", market=m)
    for i, v in home["items"].items():
        if i not in ix["items"]:
            if lost is not None: lost.append(f"{i} {v['name']}")
            continue
        if v["trades"] < 30: continue                 # 거래가 적은 품목은 내용이 거의 같은 빈 페이지가 되므로 뺀다
        yield q(item=i, trade="경매")
        vars_ = ix["items"][i]["vars"]
        if v["trades"] >= 500: yield from (q(item=i, variety=k, trade="경매") for k, n in vars_.items() if n not in ("기타", "품종 미구분", v["name"]))

def write(base, ix, home, path, lost):
    L = list(dict.fromkeys(urls(base, ix, home, lost)))
    Path(path).write_text('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + "".join(f"<url><loc>{escape(u)}</loc><lastmod>{home['day']}</lastmod></url>\n" for u in L) + "</urlset>\n", encoding="utf-8"); return len(L)

if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8"); base, path = sys.argv[1:3]; ix, home = (json.loads((OUT / f).read_text(encoding="utf-8")) for f in ("index.json", "home.json")); lost = []
    print(write(base, ix, home, path, lost), "개 주소", path)
    if lost: print(f"목록에 없어 뺀 품목 {len(lost)}개:", ", ".join(lost), file=sys.stderr)
