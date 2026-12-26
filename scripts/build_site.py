"""배포할 정적 사이트를 dist/에 모은다. 시세 자료는 넣지 않는다(화면이 자료 저장소에서 읽는다).
사용: python scripts/build_site.py --data https://data.antspring.com/ --site https://antspring.com/ [--out dist]
- next/ 화면이 맨 위 주소(/)가 된다. /next/… 로 온 주소는 조건까지 그대로 / 로 넘긴다. 출하일지는 /journal/ 그대로다.
- 원래 글꼴, 시험, 시안, 연구 자료, 기존 루트 화면은 넣지 않는다."""
import argparse, json, re, shutil, sys, urllib.request
from pathlib import Path
R = Path(__file__).resolve().parent.parent; OLD = "https://geniusyhk-ops.github.io/nongsan-data/"
WEB = (".js", ".css", ".html", ".svg", ".woff2", ".txt")

def build(data, site, out):
    if not re.fullmatch(r"(https://[\w.-]+|http://127\.0\.0\.1:\d+)(/[\w-]+)*/", data): raise ValueError("자료 주소는 https://로 시작하고 /로 끝나야 합니다")
    out = Path(out); shutil.rmtree(out, ignore_errors=True); out.mkdir(parents=True)
    def put(src, dst):
        p = out / dst; p.parent.mkdir(parents=True, exist_ok=True); p.write_bytes(src if isinstance(src, bytes) else (R / src).read_bytes())
    for d in ("next", "journal"):
        for p in sorted((R / d).rglob("*")):
            if p.is_file() and p.suffix in WEB: put(p.relative_to(R), p.relative_to(R))
    for p in sorted((R / "fonts").glob("ui*")): put(p.relative_to(R), p.relative_to(R))
    put("precise/calc.js", "precise/calc.js"); js = (R / "precise/source.js").read_text(encoding="utf-8"); assert js.count('const BASE = "",') == 1
    put(js.replace('const BASE = "",', f"const BASE = {json.dumps(data)},").encode(), "precise/source.js")
    host = "/".join(data.split("/")[:3]); hint = f'<link rel="preconnect" href="{host}" crossorigin><link rel="preload" href="{data}current.json" as="fetch" crossorigin>'
    page = (R / "next/index.html").read_text(encoding="utf-8"); page, n = re.subn(r'<link rel="preload" href="\.\./precise/data/index\.json".*?crossorigin>(<link rel="preload"[^>]*crossorigin>)?', hint, page); assert n == 1
    assert page.count('href="../"') == 1; page = page.replace('href="../"', f'href="{OLD}"').replace('="style.css"', '="next/style.css"')
    for f in ("core", "app", "mine", "pages", "views"): assert page.count(f'src="{f}.js"') == 1; page = page.replace(f'src="{f}.js"', f'src="next/{f}.js"')
    page = page.replace('"../', '"'); put(page.encode(), "index.html"); (out / "next/index.html").unlink()
    j = (R / "journal/index.html").read_text(encoding="utf-8"); assert j.count("connect-src 'self'") == 1; put(j.replace("connect-src 'self'", f"connect-src 'self' {host}").encode(), "journal/index.html")   # 출하일지는 자체 보안 정책이 따로 있다
    put('<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>없는 주소 | 농산물 시세</title><link rel="stylesheet" href="/fonts/ui.css"><link rel="stylesheet" href="/next/style.css"><main class="wrap"><section class="empty"><h1>없는 주소입니다</h1><p><a href="/">농산물 시세 홈으로 가기</a></p></section></main></html>'.encode(), "404.html")
    put(b"/next / 301\n/next/ / 301\n/next/index.html / 301\n", "_redirects")
    csp = f"default-src 'self'; connect-src 'self' {host}; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"
    put(f"/*\n  Content-Security-Policy: {csp}\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n/fonts/*.woff2\n  Cache-Control: public, max-age=604800\nhttps://:project.pages.dev/*\n  X-Robots-Tag: noindex\n".encode(), "_headers")
    put(f"User-agent: *\nAllow: /\nSitemap: {site}sitemap.xml\n".encode(), "robots.txt")
    return out

def sitemap(data, site, out):
    """공개된 자료에서 주소 목록을 만든다. 자료를 못 읽으면 빼고 배포는 계속한다(화면이 더 중요하다)"""
    import build_sitemap as bs; get = lambda k: json.loads(urllib.request.urlopen(urllib.request.Request(data + k, headers={"User-Agent": "nongsan-build"}), timeout=60).read())
    try: r = get("current.json")["release"]; ix, home = (get(f"releases/{r}/{n}.json") for n in ("index", "home"))
    except (OSError, ValueError, KeyError) as e: print("사이트맵을 만들지 못함", type(e).__name__); return 0
    lost = []; n = bs.write(site, ix, home, out / "sitemap.xml", lost)
    if lost: print(f"목록에 없어 뺀 품목 {len(lost)}개:", ", ".join(lost))
    return n

if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8"); sys.path.insert(0, str(Path(__file__).resolve().parent)); a = argparse.ArgumentParser(); a.add_argument("--data", required=True); a.add_argument("--site", required=True); a.add_argument("--out", default=str(R / "dist")); o = a.parse_args()
    out = build(o.data, o.site, o.out); n = sitemap(o.data, o.site, out); L = [p for p in out.rglob("*") if p.is_file()]; print(f"{out}: 파일 {len(L)}개, {sum(p.stat().st_size for p in L) / 1e6:.1f}MB, 사이트맵 {n}개")
