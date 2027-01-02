// 검색엔진과 자바스크립트를 끈 사람도 읽을 수 있는 쪽을 만든다. build_site.py가 만든 dist/에 이어서 돈다.
//   node scripts/build_pages.cjs --data https://data.antspring.com/ --site https://antspring.com/ [--out dist] [--prev https://…/pages.json] [--cache 폴더]
// 화면의 그리기 함수(next/*.js)를 가짜 문서 위에서 그대로 돌려 나온 HTML을 굳힌다. 따로 만든 계산이 없으므로 화면과 쪽의 숫자가 갈라지지 않는다.
//   node scripts/build_pages.cjs --data … --check https://…/pages.json [--hours 3]      배포된 쪽이 지금 자료 판과 같은지 본다. --hours를 주면 그 시간 넘게 뒤처졌을 때 실패한다
// 쪽을 만드는 조건은 RULE. 거래가 적은 조건은 쪽을 만들지 않으므로 404가 되고 사이트맵에도 없다.
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm"), { createHash } = require("node:crypto"), R = path.join(__dirname, "..");
const Calc = require("../precise/calc.js"), Core = require("../next/core.js");
// 최근 DAYS거래일 안에 거래된 날이 5일 이상이고 유효 경매 건수가 이만큼인 것. 한 번 낸 쪽은 절반까지 지킨다(날마다 생겼다 없어지지 않게)
const RULE = { DAYS: 10, MINDAYS: 5, item: 100, variety: 200, pair: 300, market: 500, share: 0.9, list: 3 };
const SORTS = ["up", "down", "swing", "volup", "voldn", "amount"], NAME = "시세밭", esc = (x) => String(x).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`), shift = (d, n) => new Date(Date.parse(d) + 864e5 * n).toISOString().slice(0, 10);

async function pool(list, n, f) { const q = [...list]; await Promise.all(Array.from({ length: n }, async () => { while (q.length) await f(q.shift()); })); }
function reader(base, cache) {
  const get = async (k, optional) => {
    const f = cache && path.join(cache, k); if (f && fs.existsSync(f)) return JSON.parse(fs.readFileSync(f)); let e;
    for (let i = 0; i < 4; i++) { try { const r = await fetch(base + k, { signal: AbortSignal.timeout(30000) }); if (r.status === 404 && optional) return null; if (!r.ok) throw Error(`${k} ${r.status}`); const t = await r.text(); get.bytes += t.length; get.n++; if (f && k !== "current.json") { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); } return JSON.parse(t); } catch (x) { e = x; await new Promise((s) => setTimeout(s, 500 * 2 ** i)); } }
    throw e;
  }; get.bytes = get.n = 0; return get;
}

// ── 어떤 쪽을 낼 것인가 ──
function choose(counts, ix, home, days, prev = new Set()) {
  const out = [], pass = (p, n, d, min) => { const k = prev.has(p) ? 0.5 : 1; return n >= min * k && d >= RULE.MINDAYS * k && out.push(p); }, cats = {}, mk = {};
  const twin = new Set();          // 이름까지 같은 품목·품종은 거래가 많은 쪽 하나만 낸다(제목이 겹치지 않게)
  for (const [i, c] of Object.entries(counts).sort((a, b) => b[1].n - a[1].n)) {
    const id = `${ix.items[i].cat}|${ix.items[i].name}`; if (ix.items[i].name === "기타" || twin.has(id)) continue; twin.add(id); if (!pass(`item/${i}/`, c.n, c.d, RULE.item)) continue; const it = ix.items[i]; (cats[i.split("-")[0]] ||= []).push(it.cat);
    const kin = new Set(); for (const [v, x] of Object.entries(c.variety).sort((a, b) => b[1].n - a[1].n)) if (!kin.has(x.name) && kin.add(x.name) && !["기타", "품종 미구분", "표시 없음"].includes(x.name) && x.name !== it.name && x.n / c.n < RULE.share) pass(`item/${i}/variety/${v}/`, x.n, x.d, RULE.variety);          // 거의 전부가 한 품종이면 품목 쪽과 같은 내용이다
    for (const [m, x] of Object.entries(c.market)) if (x.n / c.n < RULE.share) pass(`item/${i}/market/${m}/`, x.n, x.d, RULE.pair);
  }
  for (const c of Object.values(counts)) for (const [m, x] of Object.entries(c.market)) { const o = (mk[m] ||= { n: 0, d: new Set() }); o.n += x.n; x.days.forEach((d) => o.d.add(d)); }
  for (const [m, o] of Object.entries(mk)) pass(`market/${m}/`, o.n, o.d.size, RULE.market);
  const CATS = Object.fromEntries(Object.entries(cats).filter(([, l]) => l.length >= RULE.list && Object.values(home.items).some((v) => v.cat === l[0] && !v.fish)).map(([k, l]) => [k, l[0]]));
  return { PAGES: ["list/", "markets/", "stats/", ...SORTS.map((s) => `rank/${s}/`), ...Object.keys(CATS).map((c) => `list/${c}/`), ...out], CATS };
}
function count(tables) {
  const c = { n: 0, d: 0, variety: {}, market: {} };
  for (const t of tables) { let n = 0; for (const dim of ["variety", "market"]) for (const [k, o] of Calc.options([t], { trade: ["경매"] }, dim)) if (o.trades) { const x = (c[dim][k] ||= { name: o.name, n: 0, d: 0, days: [] }); x.n += o.trades; x.d++; x.days.push(t.day); if (dim === "market") n += o.trades; } c.n += n; c.d += n > 0; }
  return c;
}

// ── 화면 코드를 돌릴 가짜 문서. 칸(id)마다 넣은 HTML만 기억한다 ──
function browser(site, PAGES, CATS, ix, home, paths) {
  let boxes = new Map(); const node = () => { const o = { html: null, dataset: {}, style: {}, hidden: false, classList: { toggle() {}, add() {}, remove() {}, contains: () => false }, clientWidth: 0, offsetHeight: 0, offsetWidth: 0, value: "", textContent: "", setAttribute() {}, getAttribute: () => null, querySelector: () => null, querySelectorAll: () => [], insertAdjacentHTML(w, h) { o.html = w === "afterbegin" ? h + (o.html || "") : (o.html || "") + h; }, remove() {}, append() {}, after() {}, scrollIntoView() {}, focus() {}, getBoundingClientRect: () => ({}), get firstChild() { return node(); }, get innerHTML() { return o.html || ""; }, set innerHTML(h) { o.html = String(h); } }; return o; };
  const $ = (s) => { if (s === "#extra" || s === "#myship") return null; if (!boxes.has(s)) boxes.set(s, node()); return boxes.get(s); }, never = new Promise(() => {}), document = { querySelector: $, querySelectorAll: () => [], getElementById: () => null, addEventListener() {}, createElement: node, head: node(), body: node(), title: "", baseURI: site, documentElement: node() };
  const c = vm.createContext({ document, console, URL, URLSearchParams, AbortController, AbortSignal, setTimeout: () => 0, setInterval: () => 0, clearTimeout() {}, fetch: () => never, addEventListener() {}, history: {}, location: { hash: "", search: "", pathname: "/", origin: site }, innerWidth: 1366, innerHeight: 768, scrollY: 0, scrollTo() {}, getSelection: () => "", localStorage: { getItem: () => null, setItem() {} }, IntersectionObserver: class { observe() {} disconnect() {} }, Source: { remote: true, site, file: () => never } });
  const run = (code, name) => vm.runInContext(code, c, { filename: name }); run(paths, "paths.js");
  for (const f of ["precise/calc.js", "next/core.js", "next/app.js", "next/live.js", "next/mine.js", "next/pages.js", "next/views.js", "next/nation.js", "next/board.js", "next/ledger.js", "next/compare.js", "next/direct.js"]) run(fs.readFileSync(path.join(R, f), "utf8").replace(/if \(typeof module[^\n]*/, ""), f);
  const app = run(`({ data(a, b) { ix = a; home = b; }, retail(r) { drData = r; }, clear() { tables.clear(); longs.clear(); }, table(k, t) { tables.set(k, t); }, long(i, d) { longs.set(i, d); }, need: (i) => need(fresh(i)),
    draw(q) { mem = Core.blank(); T = {}; M = null; dests = []; chart = { on: new Set(["avg", "nat"]), own: false, mk: [], zoom: null, table: true, big: false, day: null }; S = fromURL(q); if (!S || nice(pageURL(S)).replace("./", "") !== nice(q || "./").replace("./", "")) throw Error("화면이 다른 주소를 엽니다 " + q); drawMenu(); if (S.view === "item") render(); else drawPage(); return { view: S.view, name: S.view === "item" ? shortName() : "", day: M?.day, trades: M?.head?.trades }; } })`, "driver"); app.data(ix, home);
  return { ...app, page(q) { boxes = new Map(); const info = app.draw(q), html = Object.fromEntries([...boxes].filter(([k, o]) => /^#[\w-]+$/.test(k) && o.html !== null).map(([k, o]) => [k.slice(1), o.html])); return { ...info, html, title: document.title, desc: $("meta[name=description]").content, robots: $("meta[name=robots]").content, canonical: $("link[rel=canonical]").href }; } };
}
// 빈 칸 <x id="…"></x>에 내용을 넣는다. 넣은 내용 안의 칸도 이어서 채운다
function fill(html, parts) {
  const left = new Map(Object.entries(parts)); for (let again = true; again; ) { again = false; for (const [id, h] of left) { const re = new RegExp(`(<(\\w+)\\b[^>]*\\bid="${id}"[^>]*>)[\\s\\S]*?(</\\2>)`); if (re.test(html)) { html = html.replace(re, (_, a, __, z) => a + h + z); left.delete(id); again = true; } } } return html;
}
const ld = (o) => `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", ...o }).replace(/</g, "\\u003c")}</script>`;
function head(html, { title, desc, url, robots = "index,follow", site, crumbs }) {
  const tags = `<meta property="og:type" content="website"><meta property="og:site_name" content="${NAME}"><meta property="og:locale" content="ko_KR"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${site + url}"><meta property="og:image" content="${site}next/og.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image">` + (crumbs ? ld({ "@type": "BreadcrumbList", itemListElement: crumbs.map(([name, u], i) => ({ "@type": "ListItem", position: i + 1, name, item: site + u })) }) : url ? "" : ld({ "@type": "WebSite", name: NAME, url: site, inLanguage: "ko" }));
  const put = (re, to) => { if (!re.test(html)) throw Error("틀에 없음 " + re); html = html.replace(re, () => to); };
  put(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`); put(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${esc(desc)}">`); put(/<meta name="robots" content="[^"]*">/, `<meta name="robots" content="${robots}">`); put(/<link rel="canonical" href="[^"]*">/, `<link rel="canonical" href="${site + url}">${tags}`); return html;
}

// ── 안내 쪽. 글은 info/에 있고, 운영자 이름과 연락처는 info/operator.json에 넣는다. 비어 있으면 지어내지 않고 초안으로 두며 색인하지 않는다 ──
function info(site) {
  const who = JSON.parse(fs.readFileSync(path.join(R, "info/operator.json"), "utf8")), ready = !!(who.name && who.contact), out = [];
  for (const f of fs.readdirSync(path.join(R, "info")).filter((x) => x.endsWith(".html")).sort()) {
    const t = fs.readFileSync(path.join(R, "info", f), "utf8").replace(/\r/g, ""), [, title, desc, draft] = /^<!-- (.*?) \| (.*?)( \| 운영자)? -->\n/.exec(t); const body = t.slice(t.indexOf("\n") + 1).replace(/\{\{(\w+)\}\}/g, (_, k) => { if (!(k in who)) throw Error(`${f} ${k}`); return who[k] ? esc(who[k]) : `<b class="warn">[아직 정하지 않음]</b>`; });
    out.push({ url: f.replace(".html", "/"), title, desc, robots: draft && !ready ? "noindex,follow" : "index,follow", body: (draft && !ready ? '<p class="alert"><b>초안입니다.</b> 운영자 정보가 정해지고 확인을 마치기 전까지는 효력이 없습니다.</p>' : "") + body });
  }
  return out;
}

// 시장 쪽 아래에 붙이는 최근 거래일별 표. 하루치만 보여 주는 화면과 달리 쉬는 날에도 내용이 남는다. 품목 쪽은 그날 거래된 시장만 연결하므로, 쪽이 있는 품목은 여기서 모두 연결한다
function marketExtra(m, sums, home, ix) {
  const days = Object.entries(sums.days).sort().reverse(), won = (a) => (a >= 1e8 ? (a / 1e8).toFixed(1) + "억원" : Math.round(a / 1e4).toLocaleString("ko") + "만원"), ton = (k) => (k / 1000).toLocaleString("ko", { maximumFractionDigits: 1 }) + "톤", top = Object.entries(sums.items).sort((a, b) => b[1] - a[1]), all = days.reduce((a, [, x]) => a + x.a, 0), dow = (d) => "일월화수목금토"[new Date(d).getUTCDay()], n = esc(ix.market_names[m]);
  return { html: (link, known) => `<div id="extra" data-built="${home.built}"><section style="margin-top:12px"><h2>${n} 최근 ${days.length}거래일</h2><p class="sub">자주 거래되는 농산물의 경매만 더한 값입니다.</p><div class="scroll"><table class="tight"><thead><tr><th>거래일<th class="n">경매금액<th class="n">거래량<th class="n">건수</tr></thead><tbody>${days.map(([d, x]) => `<tr><td><time datetime="${d}">${+d.slice(5, 7)}/${+d.slice(8)}(${dow(d)})</time><td class="n">${won(x.a)}<td class="n">${ton(x.kg)}<td class="n">${x.n.toLocaleString("ko")}</tr>`).join("")}</tbody></table></div><h3 style="margin-top:12px">이 기간에 많이 거래된 품목</h3><p>${top.filter(([i], k) => k < 10 || known.has(`item/${i}/market/${m}/`)).map(([i, a]) => `${link(i, m)} ${((a / all) * 100).toFixed(1)}%`).join(", ")} <span class="sub">(경매금액 비중)</span></p></section></div>` };
}

async function build(o) {
  const t0 = Date.now(), get = reader(o.data, o.cache), cur = await get("current.json"), rel = `releases/${cur.release}/`, [ix, home] = await Promise.all([get(rel + "index.json"), get(rel + "home.json")]); if (ix.built !== home.built) throw Error("판이 섞임"); const retail = (await get(rel + "retail.json", true))?.rows || null;
  let old = null; if (o.prev) { try { const r = await fetch(o.prev, { cache: "no-store", signal: AbortSignal.timeout(20000) }); if (r.ok) old = await r.json(); } catch {} } old = old?.pages ? old : { pages: {} };
  const farm = new Set(Object.entries(ix.items).filter(([i, v]) => v.auc && +i.slice(0, 2) < 20).map(([i]) => i)), last = Object.keys(ix.days).sort().at(-1), recent = [...new Set([...farm].flatMap((i) => Object.keys(ix.items[i].days)))].filter((d) => d <= home.day).sort().slice(-RULE.DAYS);
  // 화면이 여는 날과 같은 날을 받는다. 이어진 구간 밖의 옛 날짜는 전년 비교에 쓰일 때만 필요하다
  const daysOf = (i) => { const all = Object.keys(ix.items[i].days).sort(), end = all.at(-1); return all.filter((d) => d >= shift(end, -30) || Math.abs(Date.parse(d) - Date.parse(shift(end, -365))) <= 4 * 864e5 || all.length <= 40); };
  const file = (i, d) => `d/${i}/${d}.${ix.days[d].v}.json`, raw = new Map(), counts = {}, sums = {};
  await pool([...farm].flatMap((i) => recent.filter((d) => ix.items[i].days[d]).map((d) => [i, d])), 24, async ([i, d]) => { const r = await get(file(i, d)); if (!raw.has(i)) raw.set(i, new Map()); raw.get(i).set(d, r); });
  const table = (i, d) => Calc.decode(raw.get(i).get(d), d, ix.market_names);
  for (const [i, m] of raw) {
    const T = [...m.keys()].sort().map((d) => table(i, d)); counts[i] = count(T);
    for (const t of T) for (const g of Calc.group(Calc.pick([t], { trade: ["경매"] }), ["market"])) { const s = Calc.stats(g.sel, true), x = (sums[g.key.market] ||= { days: {}, items: {} }), y = (x.days[t.day] ||= { a: 0, kg: 0, n: 0 }); if (!s.trades) continue; y.a += s.amount; y.kg += s.kg; y.n += s.trades; x.items[i] = (x.items[i] || 0) + s.amount; }
  }
  const docs = info(o.site), { PAGES: views, CATS } = choose(counts, ix, home, recent, new Set(Object.keys(old.pages))), PAGES = [...views, ...docs.map((d) => d.url)], known = new Set(PAGES);
  const paths = `// scripts/build_pages.cjs가 만들었다(자료 판 ${cur.release})\nconst PAGES = new Set(${JSON.stringify(PAGES)}), CATS = ${JSON.stringify(CATS)};\n`, app = browser(o.site, PAGES, CATS, ix, home, paths); app.retail(retail);
  const out = path.resolve(o.out), tpl = fs.readFileSync(path.join(out, "index.html"), "utf8").replace(/\r/g, ""), foot = `<nav class="foot" aria-label="안내">${docs.map((d) => `<a href="${d.url}">${d.title}</a>`).join("")}</nav></footer>`, base = tpl.replace("</footer>", () => foot); if (base === tpl) throw Error("틀에 footer 없음");
  const result = {}, write = (url, html) => { const f = path.join(out, url, "index.html"); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, html); const h = createHash("sha256").update(html.replaceAll(ix.built, "").replaceAll(ix.built.replace("T", " "), "").replaceAll(cur.release, "")).digest("hex").slice(0, 12), was = old.pages[url || "/"]; result[url || "/"] = [h, was?.[0] === h ? was[1] : home.built.slice(0, 10)]; };
  // 쪽이 없는 조건으로 가는 연결은 사람은 쓰고 검색 로봇은 따라가지 않게 한다
  const links = (h) => h.replace(/<a ([^>]*?)href="\?/g, '<a rel="nofollow" $1href="?'), crumbsOf = (url, p) => { const [a, b, k] = url.split("/"), H = ["홈", ""]; if (!url) return null; if (a === "item") { const L = [H, ["농산물 시세", "list/"]], c = b.split("-")[0]; if (CATS[c]) L.push([CATS[c], `list/${c}/`]); L.push([ix.items[b].name, `item/${b}/`]); if (k) L.push([p.name.replace(ix.items[b].name + " ", "") + (k === "market" ? " " + ix.market_names[url.split("/")[3]] : ""), url]); return L; } if (a === "market") return [H, ["시장별 시세", "markets/"], [ix.market_names[b], url]]; const N = { list: "농산물 시세", markets: "시장별 시세", stats: "시세 분석", rank: "시세 순위" }; return a === "list" && b ? [H, [N.list, "list/"], [CATS[b], url]] : [H, [N[a], url]]; };
  const seen = { title: new Map(), desc: new Map() };
  const emit = (url, extra = "") => {
    const q = url ? Core.toQuery("/" + url, CATS) : "", p = app.page(q), item = p.view === "item"; if (p.canonical !== o.site + url) throw Error(`대표 주소가 다름 ${url} ${p.canonical}`); if (p.robots !== "index,follow") throw Error(`색인 제외 화면 ${url}`); if (item && !p.trades) throw Error(`거래 없는 쪽 ${url}`);
    for (const k of ["title", "desc"]) { const was = seen[k].get(p[k]); if (was !== undefined) throw Error(`${k} 겹침 ${was} ${url}: ${p[k]}`); seen[k].set(p[k], url); }
    const h = p.html; for (const k of ["fresh", "plot", "lplot", ...(item ? ["page"] : [])]) if (k !== "plot") delete h[k];
    let html = base.replace('<main id="main"', () => `<main id="main" data-path="${url}" data-day="${home.day}"`); if (item) html = html.replace('<div id="item" hidden>', '<div id="item">').replace('<section id="long"', '<section id="long" data-baked="1"');
    html = links(fill(html, h)); if (extra) html = html.replace('<div id="item" hidden>', () => extra + '<div id="item" hidden>'); write(url, head(html, { title: p.title, desc: p.desc, url, site: o.site, crumbs: crumbsOf(url, p) }));
  };
  const link = (i, m) => { const n = esc(ix.items[i].name), u = [`item/${i}/market/${m}/`, `item/${i}/`].find((x) => known.has(x)); return u ? `<a href="${u}">${n}</a>` : n; };
  emit(""); for (const u of views.filter((x) => !x.startsWith("item/"))) emit(u, u.startsWith("market/") ? marketExtra(u.split("/")[1], sums[u.split("/")[1]], home, ix).html(link, known) : "");
  const byItem = new Map(); for (const u of views) if (u.startsWith("item/")) { const i = u.split("/")[1]; byItem.set(i, [...(byItem.get(i) || []), u]); }
  await pool(byItem, 4, async ([i, urls]) => {
    const D = daysOf(i), m = raw.get(i); await pool(D.filter((d) => !m.has(d)), 12, async (d) => m.set(d, await get(file(i, d)))); const long = Object.assign({}, ...(await Promise.all(Object.entries(ix.items[i].h || {}).map(([y, v]) => get(`h/${i}/${y}.${v}.json`)))));
    app.clear(); for (const d of D) app.table(i + "/" + d, table(i, d)); app.long(i, long); for (const u of urls) emit(u); raw.delete(i); app.clear();          // 여기서부터는 기다리는 곳이 없어 다른 품목과 섞이지 않는다
  });
  for (const d of docs) { let h = base.replace('<div id="page"></div>', () => `<section class="doc"><p class="crumb"><a href="./">홈</a> › ${d.title}</p><h1>${d.title}</h1>${d.body}</section>`).replace(/<form id="find"[\s\S]*?<\/form>/, "<span></span>").replace(/<script src=[\s\S]*?<\/script>/g, "").replace(/<noscript>[\s\S]*?<\/noscript>/, "").replace(/<div id="item" hidden>[\s\S]*?\n {2}<\/div>\n/, "").replace(/<link rel="preload"[^>]*current\.json[^>]*>/, "").replace(/<link rel="preconnect"[^>]*>/, ""); h = links(fill(h, { menu: menu(app) })); write(d.url, head(h, { title: `${d.title} | ${NAME}`, desc: d.desc, url: d.url, robots: d.robots, site: o.site, crumbs: [["홈", ""], [d.title, d.url]] })); }
  fs.writeFileSync(path.join(out, "next/paths.js"), paths);
  const map = Object.entries(result).filter(([u]) => docs.every((d) => d.url !== u || d.robots.startsWith("index"))); fs.writeFileSync(path.join(out, "sitemap.xml"), '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + map.map(([u, [, d]]) => `<url><loc>${o.site + (u === "/" ? "" : u)}</loc><lastmod>${d}</lastmod></url>\n`).join("") + "</urlset>\n");
  fs.writeFileSync(path.join(out, "pages.json"), JSON.stringify({ release: cur.release, built: home.built, day: home.day, pages: result }));
  const list = Object.keys(result), n = (re) => list.filter((u) => re.test(u)).length, size = list.reduce((a, u) => a + fs.statSync(path.join(out, u === "/" ? "" : u, "index.html")).size, 0);
  return { release: cur.release, day: home.day, last, pages: list.length, item: n(/^item\/[^/]+\/$/), variety: n(/variety/), pair: n(/item.*market/), market: n(/^market\//), changed: list.filter((u) => old.pages[u]?.[0] !== result[u][0]).length, gone: Object.keys(old.pages).filter((u) => !result[u]).length, mb: +(size / 1e6).toFixed(1), requests: get.n, downloaded_mb: +(get.bytes / 1e6).toFixed(1), seconds: +((Date.now() - t0) / 1000).toFixed(1) };
}
const menu = (app) => app.page("").html.menu.replace(/ aria-current="page"/, "");

// 배포된 쪽(mark)이 지금 판(cur)보다 뒤처졌는가. 새 판이 나온 지 hours시간이 안 됐으면 배포 중일 수 있어 기다린다
const same = (cur, mark) => !!mark && mark.release === cur.release, behind = (cur, mark, hours, now = Date.now()) => !same(cur, mark) && now - Date.parse(cur.built + ":00+09:00") > hours * 36e5;

module.exports = { choose, count, fill, build, same, behind, RULE };
if (require.main === module) {
  const a = process.argv.slice(2), v = (k, d) => { const i = a.indexOf("--" + k); return i < 0 ? d : a[i + 1]; };
  if (v("check")) (async () => {
    const get = async (u) => (await fetch(u, { cache: "no-store", signal: AbortSignal.timeout(30000) })).json(), cur = await get(v("data") + "current.json"), mark = await get(v("check")).catch(() => null), ok = same(cur, mark); console.log(`자료 ${cur.release}, 쪽 ${mark?.release || "없음"}`); if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `same=${ok}\n`); if (v("hours") && behind(cur, mark, +v("hours"))) { console.log("쪽이 자료보다 뒤처져 있습니다"); process.exit(1); }
  })().catch((e) => { console.error(e); process.exit(1); });
  else build({ data: v("data"), site: v("site"), out: v("out", path.join(R, "dist")), prev: v("prev"), cache: v("cache") }).then((r) => console.log(JSON.stringify(r, null, 1))).catch((e) => { console.error(e); process.exit(1); });
}
