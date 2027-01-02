"""배포할 정적 사이트를 dist/에 모은다. 시세 자료는 넣지 않는다(화면이 자료 저장소에서 읽는다).
사용: python scripts/build_site.py --data https://data.antspring.com/ --site https://antspring.com/ [--out dist]
- next/ 화면이 맨 위 주소(/)가 된다. /next/… 로 온 주소는 조건까지 그대로 / 로 넘긴다. 출하일지는 /journal/ 그대로다.
- 맨 위 화면이 모든 쪽의 틀이다. 품목·시장 쪽의 내용은 이어서 도는 scripts/build_pages.cjs가 채운다.
- 검색엔진에는 공식 주소에서만 보인다: *.pages.dev는 _headers가, 저장소의 개발 화면(next/)은 자기 noindex가 막는다.
- 원래 글꼴, 시험, 시안, 연구 자료, 기존 루트 화면은 넣지 않는다."""
import argparse, base64, hashlib, json, re, shutil, sys
from pathlib import Path
R = Path(__file__).resolve().parent.parent; OLD = "https://geniusyhk-ops.github.io/nongsan-data/"
WEB = (".js", ".css", ".html", ".svg", ".woff2", ".txt", ".png", ".gz", ".wasm", ".bcmap")

def build(data, site, out):
    if not re.fullmatch(r"(https://[\w.-]+|http://127\.0\.0\.1:\d+)(/[\w-]+)*/", data): raise ValueError("자료 주소는 https://로 시작하고 /로 끝나야 합니다")
    out = Path(out); shutil.rmtree(out, ignore_errors=True); out.mkdir(parents=True)
    def put(src, dst):
        p = out / dst; p.parent.mkdir(parents=True, exist_ok=True); p.write_bytes(src if isinstance(src, bytes) else (R / src).read_bytes())
    for d in ("next", "journal"):
        for p in sorted((R / d).rglob("*")):
            if p.is_file() and p.suffix in WEB: put(p.relative_to(R), p.relative_to(R))
    for p in sorted((R / "fonts").glob("ui*")): put(p.relative_to(R), p.relative_to(R))
    put("precise/calc.js", "precise/calc.js"); js = (R / "precise/source.js").read_text(encoding="utf-8"); assert js.count('const BASE = "", SITE = "",') == 1
    put(js.replace('const BASE = "", SITE = "",', f"const BASE = {json.dumps(data)}, SITE = {json.dumps(site)},").encode(), "precise/source.js")
    app = (R / "next/app.js").read_text(encoding="utf-8"); assert app.count('href="../" data-old') == 1; put(app.replace('href="../" data-old', f'href="{OLD}"').encode(), "next/app.js")
    host = "/".join(data.split("/")[:3]); hint = f'<link rel="preconnect" href="{host}" crossorigin><link rel="preload" href="{data}current.json" as="fetch" crossorigin>' + "".join(f'<link rel="preload" href="fonts/ui-core-{w}.woff2" as="font" type="font/woff2" crossorigin>' for w in ("regular", "bold"))
    page = (R / "next/index.html").read_text(encoding="utf-8"); page, n = re.subn(r'<link rel="preload" href="\.\./precise/data/index\.json".*?crossorigin>(<link rel="preload"[^>]*crossorigin>)?', hint, page); assert n == 1
    assert page.count('href="../"') == 1; page = page.replace('href="../"', f'href="{OLD}"').replace('="tokens.css"', '="next/tokens.css"').replace('="style.css"', '="next/style.css"')
    page, n = re.subn(r'src="(\w+)\.js"', r'src="next/\1.js"', page); assert n == len(list((R / "next").glob("*.js"))) and all((R / "next" / f"{x}.js").exists() for x in re.findall(r'src="next/(\w+)\.js"', page))          # next/의 화면 코드를 하나도 빠뜨리지 않는다
    page = page.replace('"../', '"'); assert page.count('content="noindex"') == 1 and page.count("<title>") == 1
    page = page.replace('content="noindex"', 'content="index,follow"').replace('rel="canonical" href="./"', f'rel="canonical" href="{site}"').replace("<title>", '<base href="/"><link rel="icon" href="next/icon.svg" type="image/svg+xml"><title>'); put(page.encode(), "index.html"); (out / "next/index.html").unlink()
    j = (R / "journal/index.html").read_text(encoding="utf-8"); own = "connect-src 'self' https://data.antspring.com"; assert j.count(own) == 1; put(j.replace(own, f"connect-src 'self' {host}").encode(), "journal/index.html")   # 출하일지는 자체 보안 정책이 따로 있다
    put('<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>없는 주소 | 시세밭</title><script src="/next/paths.js"></script><script src="/next/core.js"></script><script>{const q=Core.toQuery(location.pathname,CATS);if(q)location.replace("/"+q)}</script><link rel="stylesheet" href="/fonts/ui.css"><link rel="stylesheet" href="/next/tokens.css"><link rel="stylesheet" href="/next/style.css"><main class="wrap"><section class="empty"><h1>없는 주소입니다</h1><p><a href="/">시세밭 홈으로 가기</a></p></section></main></html>'.encode(), "404.html")
    # 화면 파일 주소에 내용의 지문을 붙인다. antspring.com은 Cloudflare가 js·css를 브라우저에 4시간 두게 해서, 붙이지 않으면 배포 뒤에도 옛 화면이 보인다(2026-12-31)
    mark = lambda f: hashlib.sha256(f.read_bytes()).hexdigest()[:8]
    def stamp(f, pat, target): s, n = re.subn(pat, lambda m: f"{m[1]}?v={mark(target(m))}{m[2]}", (out / f).read_text(encoding="utf-8")); assert n, (f, pat); put(s.encode(), f)
    stamp("journal/bring.js", r'(s\.src = "scan\.js)(")', lambda m: out / "journal/scan.js")
    lazy = hashlib.sha256(b"".join(p.read_bytes() for p in sorted((out / "journal").glob("*.js")))).hexdigest()[:8]; mine = (out / "next/mine.js").read_text(encoding="utf-8"); assert mine.count("../journal/${n}.js`") == 1; put(mine.replace("../journal/${n}.js`", "../journal/${n}.js?v=" + lazy + "`").encode(), "next/mine.js")
    for f in ("index.html", "404.html", "journal/index.html"): stamp(f, r'((?:src|href)="[\w./-]+\.(?:js|css))(")', lambda m, f=f: out / m[1].split('"')[1].lstrip("/") if m[1].split('"')[1][0] == "/" else (out / f).parent / m[1].split('"')[1])
    put(b"/next / 301\n/next/ / 301\n/next/index.html / 301\n", "_redirects")
    inline = {s for n in ("index.html", "404.html") for s in re.findall(r"<script>(.*?)</script>", (out / n).read_text(encoding="utf-8"), re.S)}; assert len(inline) == 2 and not any(re.search(r'\son[a-z]+="', p.read_text(encoding="utf-8")) for d in ("next", "journal") for p in (out / d).glob("*.js"))          # 틀에 적은 두 개만 실행된다. onclick 같은 속성은 막히므로 쓰지 않는다
    ok = " ".join(sorted("'sha256-" + base64.b64encode(hashlib.sha256(s.replace("\r\n", "\n").encode()).digest()).decode() + "'" for s in inline))
    csp = f"default-src 'self'; connect-src 'self' {host}; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' {ok} 'wasm-unsafe-eval'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
    put(f"/*\n  Content-Security-Policy: {csp}\n  X-Content-Type-Options: nosniff\n  Strict-Transport-Security: max-age=31536000\n  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()\n  Referrer-Policy: strict-origin-when-cross-origin\n/fonts/*.woff2\n  Cache-Control: public, max-age=604800\nhttps://:project.pages.dev/*\n  X-Robots-Tag: noindex\n".encode(), "_headers")
    put(f"User-agent: *\nAllow: /\nDisallow: /*?*item=\nDisallow: /*?*view=\nSitemap: {site}sitemap.xml\n".encode(), "robots.txt")
    return out

if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8"); a = argparse.ArgumentParser(); a.add_argument("--data", required=True); a.add_argument("--site", required=True); a.add_argument("--out", default=str(R / "dist")); o = a.parse_args()
    out = build(o.data, o.site, o.out); L = [p for p in out.rglob("*") if p.is_file()]; print(f"{out}: 파일 {len(L)}개, {sum(p.stat().st_size for p in L) / 1e6:.1f}MB")
