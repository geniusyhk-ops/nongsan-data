// 주소, 시장 한 곳·관심 품목 화면, 통합 검색, 누르기와 입력 처리, 시작. 홈·목록·랭킹·분석 화면은 views.js
const fromURL = (q) => {
  const p = new URLSearchParams(q.split("#")[0]), v = p.get("view"), k = p.get("sort"), kind = p.get("kind") in KINDS ? p.get("kind") : "farm", cat = Object.values(home.items).some((x) => x.cat === p.get("cat")) ? p.get("cat") : ""; if (p.get("item")) return itemURL(p);
  if (v === "rank" || (v === "list" && k in RANKS && k !== "amount")) return { view: "rank", sort: k in RANKS ? k : "up", kind, cat };          // 7단계까지의 ?view=list&sort=up 주소도 같은 순위로 연다
  if (v === "list") { const s = COL[k]?.[3] ? k : k === "name" ? "item" : "amount"; return { view: "list", sort: s, dir: { up: 1, down: -1 }[p.get("dir")] || (COL[s][1] ? -1 : 1), kind, cat }; }
  if (v === "market" && ix.market_names[p.get("market")]) return { view: "market", market: p.get("market"), corp: home.corps[p.get("corp")] ? p.get("corp") : "" }; return { view: ["fav", "markets", "stats"].includes(v) ? v : "home" };
};
function pageURL(s) {
  if (s.view === "item") return toURL(s); if (s.view === "home") return "./"; const p = new URLSearchParams({ view: s.view }); if (s.view === "market") { p.set("market", s.market); if (s.corp) p.set("corp", s.corp); }
  if (s.view === "rank") p.set("sort", s.sort); if (s.view === "list") { if (s.sort !== "amount") p.set("sort", s.sort); if (s.dir !== (COL[s.sort][1] ? -1 : 1)) p.set("dir", s.dir > 0 ? "up" : "down"); } if (["rank", "list"].includes(s.view)) { if (s.kind !== "farm") p.set("kind", s.kind); if (s.cat) p.set("cat", s.cat); } return "?" + p;
}
// 주소가 따로 있는 화면이면 그 주소로, 아니면 그대로. 화면 안에서 옮겨 다닐 때는 data-go의 ?… 를 쓴다
const nice = (u) => { const p = Core.toPath(u, CATS); return p && PAGES.has(p.split("#")[0]) ? p : u; }, here = () => (PAGES.size && Core.toQuery(location.pathname, CATS)) || location.search;
const spark = (v, w = 104, h = 30) => { const p = v.map((y, i) => [i, y]).filter((x) => x[1] != null); if (p.length < 2) return '<small>자료 부족</small>'; const lo = Math.min(...p.map((x) => x[1])), hi = Math.max(...p.map((x) => x[1])), X = (i) => 4 + (i / (v.length - 1)) * (w - 8), Y = (y) => h - 5 - ((y - lo) / (hi - lo || 1)) * (h - 10); return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="최근 ${v.length}거래일 흐름"><polyline points="${p.map(([i, y]) => `${X(i).toFixed(1)},${Y(y).toFixed(1)}`).join(" ")}" fill="none" stroke="#52635c" stroke-width="1.7"/><circle cx="${X(p.at(-1)[0])}" cy="${Y(p.at(-1)[1])}" r="3" fill="#116447"/></svg>`; };
const eok = (a) => (a >= 1e8 ? (a / 1e8).toFixed(1) + "억원" : n0(a / 1e4) + "만원"), ton = (k) => (k >= 1e4 ? n1(k / 1000) + "톤" : n0(k) + "kg");
const itemLink = (i, text, cond = {}) => { const s = fresh(i, cond); return `<a href="${esc(nice(toURL(s)))}" data-go="${esc(toURL(s))}">${text}</a>`; }, dupName = (i, v) => (Object.values(home.items).filter((x) => x.name === v.name).length > 1 ? `${esc(v.name)} <small>${esc(v.cat)}</small>` : esc(v.name));

const drawPage = () => ({ home: drawHome, list: drawList, rank: drawRank, markets: drawMarkets, stats: drawStats, market: drawMarketPage, fav: drawFavPage })[S.view]();

// ── 관심 품목의 최신 시세 ──
// 최근 이틀을 먼저 받아 값과 거래일을 보이고(early), 7거래일 평균과 흐름은 그 뒤에 채운다
async function favNow(f, signal, early) {
  const days = Object.keys(ix.items[f.s.item].days).sort().reverse(), got = []; let d0 = days[0];
  for (let i = 0, n = 2; i < Math.min(12, days.length); i += n, n = 5) { const part = days.slice(i, i + n); await load(f.s.item, part, signal); for (const d of part) { const s = Calc.stats(Calc.pick([tables.get(f.s.item + "/" + d)], f.s.cond)); if (s.trades) got.push({ d, s }); } if (got.length >= 9) break; if (!i && got.length) early(got[0]); }
  if (!got.length) return { none: 1 }; const [a] = block(got[0].d), run = got.filter((x) => x.d >= a), pack = f.s.unit !== "kg" && new Set(run.flatMap((x) => x.s.packs)).size === 1, v = (s) => (pack ? s.perPack : s.perKg), day = got[0], prev = run[1], w = run.slice(0, 7), sum = (k) => w.reduce((x, y) => x + y.s[k], 0);
  const seen = f.cur || f.seen; let again = null; if (seen && ix.items[f.s.item].days[seen.day]) { await load(f.s.item, [seen.day], signal); const s = Calc.stats(Calc.pick([tables.get(f.s.item + "/" + seen.day)], f.s.cond)); again = s.trades ? (seen.per === "상자당" ? s.perPack : s.perKg) : null; }
  return { day: day.d, s: day.s, v: v(day.s), per: pack ? "상자당" : "kg당", prev: prev && v(prev.s), prevDay: prev?.d, same: prev && (day.s.packs.length > 1 || day.s.mixed.some((k) => Calc.SPEC[k])) ? Calc.matched(Calc.pick([tables.get(f.s.item + "/" + prev.d)], f.s.cond), Calc.pick([tables.get(f.s.item + "/" + day.d)], f.s.cond)) : null, avg7: w.length >= 3 ? sum("amount") / sum(pack ? "qty" : "kg") : null, n7: w.length, qty: pack ? day.s.qty : day.s.kg, series: run.slice(0, 8).reverse().map((x) => v(x.s)), notes: noticesOf(day.s, f.s.cond), again };
}
const favName = (f) => { const v = f.s.cond.variety?.map((x) => ix.items[f.s.item].vars[x] || x).join("·"), full = f.text.split(" / "); return { name: ix.items[f.s.item].name + (v ? " " + v : ""), rest: full.slice(v ? 2 : 1).join(" · ") }; };
const favURL = (f, x = {}) => toURL({ ...fresh(f.s.item), cond: f.s.cond, unit: f.s.unit, ...x });
// 표를 먼저 그리고 값은 도착하는 대로 채운다. edit이면 순서·삭제 단추를 보인다
async function drawFavs(el, edit, F = mem.favs) {
  const mine = F.every((f) => mem.favs.includes(f)), signal = leave.signal; el.innerHTML = `<div class="scroll"><table class="tight"><tr><th>품목과 규격<th class="n">최신 가격<th class="n">직전 거래일 대비<th class="n">7거래일 평균 대비<th class="n">거래량<th>최근 흐름<th>거래일과 자료 상태${edit ? "<th>순서와 편집" : ""}</tr>${F.map((f, i) => { const n = favName(f); return `<tr data-open="${esc(favURL(f))}"><td class="wraps" style="min-width:170px"><a href="${esc(favURL(f))}" data-go="${esc(favURL(f))}"><b>${esc(n.name)}</b></a>${mem.home === f.id ? ' <span class="st l0">시작 화면</span>' : ""}<br><span class="cond">${esc(n.rest)}</span><td class="n" data-f="${i}|v" style="height:62px"><small>확인 중</small><td class="n" data-f="${i}|p"><td class="n" data-f="${i}|a"><td class="n" data-f="${i}|q"><td data-f="${i}|s"><td><span data-f="${i}|d"></span><br><span data-f="${i}|n"></span>${edit ? `<td><span class="row" style="flex-wrap:nowrap">${btn("↑", "favup", i, "leg", (i ? "" : "disabled") + ` aria-label="${esc(n.name)} 위로"`)}${btn("↓", "favdown", i, "leg", (i < F.length - 1 ? "" : "disabled") + ` aria-label="${esc(n.name)} 아래로"`)}${btn("조건 편집", "favedit", i, "leg")}${btn("해제", "favdel", i, "leg")}</span>` : ""}</tr>`; }).join("")}</table></div>`;
  const at = new Date().toISOString(), who = S, out = await Promise.all(F.map(async (f, i) => {
    let r; const put = (k, h) => { const c = el.querySelector(`[data-f="${i}|${k}"]`); if (c) c.innerHTML = h; }; try { r = await favNow(f, signal, (a) => { const box = f.s.unit !== "kg" && a.s.perPack != null; put("v", `<span class="p">${won(box ? a.s.perPack : a.s.perKg)}</span><br><small>${box ? "상자당" : "kg당"}</small>`); put("d", md(a.d)); put("s", "<small>확인 중</small>"); }); } catch { r = { fail: 1 }; } if (S !== who) return null;
    if (r.fail || r.none) { put("v", `<small>${r.fail ? `불러오지 못함 ${btn("다시", "again", "", "link")}` : "최근 거래 없음"}</small>`); for (const k of ["s", "d"]) put(k, ""); return null; }
    put("v", `<span class="p">${won(r.v)}</span><br><small>${r.per}</small>`); put("d", `<span title="${r.day}">${md(r.day)}</span>${r.day < home.day ? " <small>그 뒤 거래 없음</small>" : ""}`); put("p", r.prev ? arrow(rate(r.v, r.prev)) + (r.same && r.same.cover < COVER ? `<br><small class="warn" title="두 날에 같은 규격이 함께 거래된 물량이 ${(r.same.cover * 100).toFixed(0)}%뿐입니다">규격 구성 달라짐</small>` : r.same ? `<br><small title="두 날에 모두 거래된 같은 규격끼리만 견준 값">같은 규격 ${arrow(r.same.pct)}</small>` : "") : "<small>자료 없음</small>"); put("a", r.avg7 ? arrow(rate(r.v, r.avg7)) + (r.n7 < 7 ? `<br><small>${r.n7}일 평균</small>` : "") : "<small>자료 부족</small>"); put("q", r.per === "상자당" ? n0(r.qty) + "상자" : ton(r.qty)); put("s", spark(r.series, 84));
    const w = r.notes.filter((x) => x.level !== 1)[0] || r.notes[0]; put("n", `<span class="st l${w.level}" title="${esc(r.notes.map((x) => x.title + ": " + x.text).join("\n"))}">${esc(w.title)}</span>`);
    const old = f.cur || f.seen, next = Core.visit(f, { day: r.day, v: r.v, per: r.per }, at), c = Core.change(next.seen, r, old === next.seen || next.seen?.day === old?.day ? r.again : null); return { f, r, c, next };
  }));
  if (S === who && mine) { out.forEach((o) => { const i = o && mem.favs.indexOf(o.f); if (o && i >= 0) mem.favs[i] = o.next; }); save(); } return S === who ? out.filter(Boolean) : null;
}
const when = (at) => { const d = new Date(Date.parse(at) + 9 * 36e5).toISOString(); return `${+d.slice(5, 7)}/${+d.slice(8, 10)} ${d.slice(11, 16)}`; };
// 많이 달라진 것부터. 새 거래가 없는 품목은 한 줄로 묶어 말한다
function changeLines(out) {
  const L = out.filter((o) => o.c), still = L.filter((o) => o.c.kind === "same"), big = (o) => Math.abs((o.c.diff || o.c.fixed) / o.c.base) || 0;
  return L.sort((a, b) => big(b) - big(a)).map(({ f, r, c }) => { const n = favName(f), t = `<b>${esc(n.name)}</b> <span class="cond">${esc(n.rest)}</span><br>`; if (c.kind === "new") return `<li>${t}마지막으로 확인한 ${md(c.from)} 거래 이후 ${r.per} ${Math.abs(c.diff) < 0.5 ? "가격이 그대로입니다" : `<b class="${c.diff > 0 ? "up" : "down"}">${n0(Math.abs(c.diff))}원 ${c.diff > 0 ? "올랐습니다" : "내렸습니다"}</b>`}.<small>${md(c.from)} ${won(c.base)} → ${md(c.to)} ${won(r.v)}${c.at ? ` · 지난 확인 ${when(c.at)}` : ""}${c.fixed ? ` · 그사이 ${md(c.from)} 자료가 정정돼 ${signed(c.fixed)}원 달라졌습니다` : ""}</small></li>`; if (c.kind === "fixed") return `<li>${t}새 거래는 없고 ${md(c.from)} 자료가 정정돼 ${r.per} ${signed(c.fixed)}원 달라졌습니다.</li>`; if (c.kind === "unit") return `<li>${t}비교 단위가 달라져 지난 가격과 견주지 않습니다.</li>`; return ""; }).concat(still.length ? `<li>${still.slice(0, 3).map((o) => `<b>${esc(favName(o.f).name)}</b>`).join(", ")}${still.length > 3 ? ` 등 ${still.length}개` : ""} 지난번에 확인한 뒤 새 거래 자료가 없습니다.<small>마지막 거래일 ${[...new Set(still.map((o) => md(o.c.to)))].join(", ")}</small></li>` : "").filter(Boolean);
}

const marketTotals = () => { const t = {}; for (const [, c, , a] of home.by) { const m = home.corps[c]?.[1]; if (m) t[m] = (t[m] || 0) + a; } return Object.entries(t).sort((a, b) => b[1] - a[1]); };
// ── 시장·법인 한 곳 ──
function drawMarketPage() {
  const { market: m, corp } = S, name = ix.market_names[m] + (corp ? " " + home.corps[corp][0] : ""), rows = home.by.filter(([, c]) => home.corps[c]?.[1] === m && (!corp || c === corp)), by = {}, C = {};
  for (const [i, c, kg, a, n, same] of rows) { const t = (by[i] ||= { kg: 0, a: 0, n: 0, best: 0, same: null, corps: 0 }); t.kg += kg; t.a += a; t.n += n; t.corps++; if (a > t.best) { t.best = a; t.same = same; t.lead = c; } }
  for (const [c, [n, x]] of Object.entries(home.corps)) if (x === m) C[c] = [n, home.by.filter((r) => r[1] === c).reduce((a, r) => a + r[3], 0)];
  const L = Object.entries(by).sort((a, b) => b[1].a - a[1].a), cond = { market: [m], ...(corp && { corp: [corp] }) }, gone = ix.days[home.day].absent[m] || []; meta(`${name}${corp ? "" : " 도매시장"} 경매 시세`, `${home.day} ${name}에서 경매된 품목 ${L.length}개의 평균가격과 거래량.`, pageURL(S), false);
  $("#page").innerHTML = `<section><p class="crumb">${goA("./", "홈")} › ${goA("?view=markets", "시장별 시세")} › ${corp ? goA("?view=market&market=" + m, esc(ix.market_names[m])) + " › " + esc(home.corps[corp][0]) : esc(name)}</p><div class="row"><h1>${esc(name)}${corp ? "" : " 도매시장"} 경매 시세</h1><span class="sub">${md(home.day)} 경매 · 품목 ${L.length}개 · ${eok(rows.reduce((a, r) => a + r[3], 0))}</span><span class="gap"></span><select id="mk" aria-label="다른 시장 보기">${opt(marketTotals().map(([x]) => [x, ix.market_names[x]]).concat(Object.keys(ix.market_names).filter((x) => !marketTotals().some(([y]) => y === x)).map((x) => [x, ix.market_names[x] + " (이날 경매 없음)"])), m)}</select></div>
  <div class="row chips" style="margin:12px 0">${[["", "법인 전체"], ...Object.entries(C).sort((a, b) => b[1][1] - a[1][1]).map(([c, [n]]) => [c, n])].map(([c, n]) => { const u = `?view=market&market=${m}${c ? "&corp=" + c : ""}`; return `<a href="${nice(u)}" data-go="${u}" ${c === corp ? 'aria-current="page" style="background:var(--soft);border-color:var(--brand);font-weight:700"' : ""}>${esc(n)}</a>`; }).join("")}</div>${gone.length ? `<p class="alert">평소 거래하던 ${esc(gone.join(", "))}의 이날 자료가 없습니다. 쉬는 날인지 누락인지 확인되지 않았습니다.</p>` : ""}
  ${L.length ? `<div class="scroll"><table class="tight"><tr><th>품목<th class="n">평균(kg당)<th class="n">같은 규격 등락${corp ? "" : "(거래가 가장 많은 법인)"}<th class="n">거래량<th class="n">경매금액<th class="n">건수${corp ? "" : '<th class="n">법인'}</tr>${L.map(([i, t]) => { const u = toURL(fresh(i, cond)); return `<tr data-open="${esc(u)}"><td><a href="${esc(nice(u))}" data-go="${esc(u)}"><b>${dupName(i, home.items[i])}</b></a><td class="n p">${won(t.a / t.kg)}<td class="n">${t.same == null ? '<span class="sub">—</span>' : arrow(t.same)}<td class="n">${ton(t.kg)}<td class="n">${eok(t.a)}<td class="n">${n0(t.n)}${corp ? "" : `<td class="n">${t.corps}곳`}</tr>`; }).join("")}</table></div>` : `<div class="empty"><p>${md(home.day)}에는 이곳의 경매 자료가 없습니다.</p></div>`}</section>`;
}

// ── 관심 품목 관리 ──
async function drawFavPage() {
  const F = mem.favs, C = Object.entries(mem.costs); meta("관심 품목", "저장한 품목의 최신 도매시장 시세.", "?view=fav", true);
  $("#page").innerHTML = `<section><div class="row"><h1>관심 품목 ${F.length}개</h1><span class="gap"></span>${btn("설정 내보내기", "export")}${btn("설정 가져오기", "import")}<input type="file" id="imp" accept=".json,application/json" hidden></div>${F.length ? '<div id="favbox" style="margin-top:10px"></div><ul class="say" id="since"></ul>' : `<div class="empty"><p>아직 저장한 품목이 없습니다. 품목을 고르고 품종·시장·중량·등급을 정한 뒤 <b>관심 등록</b>을 누르세요.</p><div class="chips">${ranked("amount").slice(0, 8).map(([i, v]) => itemLink(i, esc(v.name))).join("")}</div></div>`}</section>
  <section><h2>기본 설정</h2><div class="form" style="margin-top:8px"><label>품목을 새로 열 때의 거래 방식<select id="pt">${opt([["경매", "경매"], ["all", "전체 거래"]], mem.prefs.trade)}</select></label><label>사이트를 열 때 먼저 볼 화면<select id="ph">${opt([["", "홈"], ...F.map((f) => [f.id, f.text.replaceAll(" / ", " · ")])], mem.home || "")}</select></label></div>${mem.marks.length ? `<p class="row chips" style="margin-top:12px"><span class="sub">자주 보는 시장</span>${mem.marks.filter((m) => ix.market_names[m]).map((m) => `<a href="?view=market&market=${m}" data-go="?view=market&market=${m}">${ix.market_names[m]}</a>${btn("×", "mark", m, "", `aria-label="${ix.market_names[m]} 빼기"`)}`).join("")}</p>` : '<p class="note" style="margin-top:8px">시장을 고르는 창에서 ☆를 누르면 자주 보는 시장이 늘 맨 위에 옵니다.</p>'}${C.length ? `<p class="row" style="margin-top:12px"><span class="sub">저장한 출하처 비용</span>${C.map(([k, c]) => `${esc(c.name)} ${btn("지우기", "costdel", k, "leg")}`).join(" ")}</p>` : ""}</section>
  ${mem.recent.length ? `<section><h2>최근 조회</h2><div class="row chips" style="margin-top:8px">${mem.recent.map((r) => `<a href="${esc(r.url)}" data-go="${esc(r.url)}">${esc(r.text.replaceAll(" / ", " · "))}</a>`).join("")}${btn("최근 조회 지우기", "norecent", "", "link")}</div></section>` : ""}<p class="note">관심 품목·비용·최근 조회는 이 브라우저에만 저장됩니다. 방문 기록을 지우면 함께 사라질 수 있으니 '설정 내보내기'로 파일을 보관해 두세요. 내 낙찰가격과 출하 상자 수는 저장하지 않습니다.</p>`;
  const who = S; if (F.length) { const out = await drawFavs($("#favbox"), true); if (out && S === who) $("#since").innerHTML = changeLines(out).join(""); }
}

// ── 통합 검색 ──
let hits = [], hi = -1;
const wordURL = (h) => (h.cond ? toURL(fresh(h.item, h.cond)) : h.item ? toURL(fresh(h.item, h.variety ? { variety: [h.variety] } : {})) : `?view=market&market=${h.market}${h.corp ? "&corp=" + h.corp : ""}`), wordName = (h) => (h.vname ? `${h.name} ${h.vname}` : h.name), wordOK = (h) => (h.item ? ix.items[h.item] : ix.market_names[h.market] && (!h.corp || home.corps[h.corp])), wordLink = (h) => (wordOK(h) ? `<a href="${esc(wordURL(h))}" data-go="${esc(wordURL(h))}">${esc(wordName(h))}</a>` : "");
function suggest() {
  const q = $("#q").value.trim(), box = $("#hits"), groups = []; if (q) { const a = Calc.search(ix, q, 14), p = Core.places(home, ix.market_names, q, Calc.chosung), best = (l) => Math.min(...l.map((x) => x.s)), G = [["품목", a.filter((h) => !h.variety).slice(0, 5)], ["품종", a.filter((h) => h.variety).slice(0, 6)], ["시장", p.filter((h) => !h.corp)], ["법인", p.filter((h) => h.corp)]].filter(([, l]) => l.length); const f = Core.phrase(home, ix, q, Calc); if (f) groups.push(["이 조건으로 바로 보기", [f]]); groups.push(...G.sort((x, y) => best(x[1]) - best(y[1]))); }
  else { const w = mem.words.filter(wordOK); if (w.length) groups.push(["최근 검색", w]); const f = mem.favs.slice(0, 5).map((x) => ({ fav: favURL(x), name: favName(x).name, more: favName(x).rest })); if (f.length) groups.push(["관심 품목", f]); }
  hits = groups.flatMap((g) => g[1]); hi = q && hits.length ? 0 : -1; let i = 0; const dup = {}; hits.forEach((h) => (dup[wordName(h)] = (dup[wordName(h)] || 0) + 1));
  box.innerHTML = groups.map(([t, l]) => `<p>${t}</p>` + l.map((h) => `<div role="option" id="h${i}" data-hit="${i++}"><b>${esc(wordName(h))}</b><small>${esc(h.more || (h.corp ? ix.market_names[h.market] + " 법인" : h.market ? "도매시장" : h.cat + (dup[wordName(h)] > 1 ? ` · 코드 ${h.item}` : "")))}</small></div>`).join("")).join("") || (q ? `<p>'${esc(q)}'에 맞는 품목·품종·시장·법인이 없습니다. 짧게 줄이거나 초성(예: ㅅㅎ), 조건을 이어 쓴 말(예: 가락 설향 2kg 특)로 찾아보세요.</p><p>많이 거래된 품목</p><div class="chips" style="padding:2px 10px 10px">${ranked("amount").slice(0, 8).map(([i, v]) => itemLink(i, esc(v.name))).join("")}</div>` : "");
  box.hidden = !box.innerHTML; $("#q").setAttribute("aria-expanded", !box.hidden); mark();
}
const mark = () => { document.querySelectorAll("#hits [data-hit]").forEach((x, i) => { x.setAttribute("aria-selected", i === hi); if (i === hi) x.scrollIntoView({ block: "nearest" }); }); $("#q").setAttribute("aria-activedescendant", hi >= 0 ? "h" + hi : ""); }, hide = () => { $("#hits").hidden = true; $("#q").setAttribute("aria-expanded", false); };
function visitURL(u) { jump = u.split("#")[1] || ""; const s = fromURL(u === "./" ? "" : u.slice(u.indexOf("?"))); if (s) go(s); }
function choose(h) { if (!h) return; if (!h.fav && !h.cond) { const k = wordURL(h), { item, variety, name, vname, cat, market, corp } = h; mem.words = [{ item, variety, name, vname, cat, market, corp }, ...mem.words.filter((w) => !wordOK(w) || wordURL(w) !== k)].slice(0, 8); save(); } $("#q").value = ""; hide(); $("#q").blur(); visitURL(h.fav || wordURL(h)); }

// ── 누르기와 입력 ──
const readPrice = (id) => { const v = $(id).value; if (!(toNum(v) > 0)) { toast("낙찰가격을 0보다 큰 숫자로 넣어 주세요"); $(id).focus(); return false; } mine.price = v; return true; };
const ACT = {
  tab: (x) => go({ tab: x }), pop: (x, b) => openPop(x, b), close: () => { closePop(); popFrom?.isConnected && popFrom.focus(); }, retry: () => open(), more: () => { more = !more; drawHead(); }, unfocus: () => go({ focus: false }),
  apply: (k) => setCond(k, [...document.querySelectorAll("#pop [data-pop]:checked")].map((i) => i.value)), clear: (k) => setCond(k, []), reset: () => go({ cond: S.cond.trade ? { trade: S.cond.trade } : {}, period: "last" }), trade: (k) => setCond("trade", TRADES[k][1]),
  day: (d) => go({ period: "custom", from: d, to: d }), pickday: (d) => { chart.day = d && d !== chart.day ? d : null; drawDay(); }, market: (m) => { const c = { ...S.cond, market: [m] }; delete c.corp; go({ cond: c }); }, unit: (x) => go({ unit: x }), by: (x) => go({ by: x }), dim: (x) => go({ dim: x }), mode: (x) => (x === S.mode ? drawTab() : go({ mode: x })), setsize: (v) => setCond("size", [v]), mineby: (x) => { mine.by = x; S.tab === "dist" ? drawDist($("#tab")) : drawMineOut(); }, why: () => { M.openBasis = true; drawBasis(); $("#basis").scrollIntoView({ block: "center" }); },
  open: (x) => { const c = { ...S.cond }; for (const [k, v] of Object.entries(JSON.parse(x))) c[k] = [v]; go({ cond: c }); toast(`조건을 바꿨습니다: ${condText()}`); },
  line: (k) => { chart.on.has(k) ? chart.on.delete(k) : chart.on.add(k); drawTrend(); }, period: (v) => { chart.zoom = null; return go(v === "custom" ? { period: v, from: M.from || M.newest, to: M.to || M.newest } : { period: v }); }, unzoom: () => { chart.zoom = null; drawTrend(); }, ctable: () => { chart.table = !chart.table; drawTrend(); }, big: () => { chart.big = !chart.big; drawTrend(); }, mkoff: (m) => { chart.mk = chart.mk.filter((x) => x !== m); drawTrend(); },
  sort: (x) => { const [id, k] = x.split("|"), t = T[id]; t.dir = t.sort === k ? -t.dir : t.cols.find((c) => c.k === k).n ? -1 : 1; t.sort = k; t.page = 1; drawTable(id); }, page: (x) => { const [id, d] = x.split("|"); T[id].page += +d; drawTable(id); }, only: (id) => { T[id].only = !T[id].only; T[id].page = 1; drawTable(id); }, cols: (id, b) => openCols(id, b),
  csv: (x) => { const [name, rows] = makeCSV(x); download(name, Calc.csv(rows), "text/csv;charset=utf-8"); toast(`CSV ${rows.length - 1}줄을 저장했습니다`); }, share: async () => { const u = new URL(nice(toURL(S)), document.baseURI).href; try { await navigator.clipboard.writeText(u); toast("주소를 복사했습니다. 내 낙찰가격은 들어 있지 않습니다"); } catch { prompt("이 주소를 복사하세요", u); } },
  json: () => download(`${condText()}_분석_${M.day}`, JSON.stringify(M.say, null, 1), "application/json"), fav: addFav, favup: (i) => { const f = mem.favs; [f[i - 1], f[i]] = [f[i], f[i - 1]]; save(); drawFavPage(); }, favdown: (i) => ACT.favup(+i + 1), favedit: (i) => visitURL(favURL(mem.favs[i])), favdel: (i) => { if (mem.home === mem.favs[i].id) mem.home = null; mem.favs.splice(i, 1); save(); drawMenu(); drawFavPage(); }, norecent: () => { mem.recent = []; save(); drawPage(); },
  mark: (m, b) => { mem.marks = mem.marks.includes(m) ? mem.marks.filter((x) => x !== m) : [...mem.marks, m]; save(); if (b.classList.contains("star")) b.textContent = mem.marks.includes(m) ? "★" : "☆"; else drawFavPage(); }, export: () => download("농산물시세_내설정", JSON.stringify({ kind: Core.KEY, ...mem, recent: [], words: [], last: null }, null, 1), "application/json"), import: () => $("#imp").click(),
  tonet: () => { const g = S.cond.corp?.length === 1; dests = []; const p = toNum(mine.price); go({ tab: "net" }).then(() => { if (dests[0] && p) { if (g) dests[0].price = String(p); else dests.unshift({ ...dest("내 출하처", p), edited: 1 }); base = 0; drawNet($("#tab")); } }); },
  destadd: () => { dests.push(dest(`출하처 ${dests.length + 1}`, 0)); drawNet($("#tab")); }, destdel: (i) => { dests.splice(i, 1); base = 0; drawNet($("#tab")); }, lineadd: () => { const key = "x" + Date.now(); for (const d of dests) d.lines.push({ key, name: "직접 입력 비용", sign: -1, v: "", per: "box" }); drawNet($("#tab")); }, nonet: (i) => { for (const l of dests[i].lines) if (l.v === "") l.per = "none"; drawNet($("#tab")); },
  costsave: (i) => { const d = dests[i], k = d.key || "이름:" + d.name; if (d.lines.some((l) => l.v !== "" && !(toNum(l.v) >= 0))) return toast("숫자가 아닌 칸이 있어 저장하지 않았습니다"); d.key = k; mem.costs[k] = { name: d.name, at: new Date().toISOString(), lines: d.lines.map((l) => ({ ...l, v: l.v.replace(/[,\s]/g, "") })) }; d.saved = true; save(); drawNet($("#tab")); toast(`${d.name} 비용을 이 브라우저에 저장했습니다`); }, costdel: (k) => { delete mem.costs[k]; for (const d of dests) if (d.key === k) d.saved = false; save(); S.view === "fav" ? drawFavPage() : drawNet($("#tab")); },
};
// 미리 만든 내용이 보이지만 자료가 아직 안 온 때. 단추를 눌러도 오류를 내지 않는다
const idle = () => !ix || !home || (S?.view === "item" && !M);
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]"), h = e.target.closest("[data-hit]"), a = e.target.closest("[data-go]"), row = e.target.closest("[data-open]"); if (h) return choose(hits[h.dataset.hit]);
  if (b) { e.preventDefault(); if (idle() && !["retry", "reload"].includes(b.dataset.act)) return; return ACT[b.dataset.act](b.dataset.x, b); }
  if (popKey && !e.target.closest("#pop")) closePop(); if (!e.target.closest("#jmenu")) $("#jmenu").open = false; if (!e.target.closest("#find")) hide();
  const inpage = e.target.closest('a[href^="#"], a.skip'); if (inpage) { const to = document.getElementById(inpage.hash.slice(1)); if (to) { e.preventDefault(); to.scrollIntoView(); to.tabIndex = -1; to.focus({ preventScroll: true }); } return; }          // <base>가 있어 #만 쓴 주소는 홈으로 가 버린다
  if (a) { if (a.closest("#hits")) hide(); if (e.ctrlKey || e.metaKey || e.shiftKey || !ix || !home) return; e.preventDefault(); return visitURL(a.dataset.go); } if (row && !getSelection().toString()) visitURL(row.dataset.open);
});
document.addEventListener("change", async (e) => {
  const t = e.target, { key: k, id } = t.dataset, v = t.value; if (idle()) return;
  if (t.dataset.check) { const c = T[t.dataset.check].checked; t.checked ? c.add(v) : c.delete(v); if (t.dataset.check === "market") { dests = []; drawCommon(); } return drawTable(t.dataset.check); }
  if (t.dataset.col) { const h = T[t.dataset.col].hide; t.checked ? h.delete(v) : h.add(v); return drawTable(t.dataset.col); }
  if (t.dataset.net) return t.type === "radio" || t.tagName === "SELECT" ? netEdit(t) : undefined; if (t.id === "imp") return importFile(t);
  if (t.id === "lk") return go({ kind: v }, "replace"); if (t.id === "mk") return go({ market: v, corp: "" }); if (t.id === "ph") { mem.home = v || null; save(); drawFavPage(); return toast("다음에 사이트를 열 때부터 적용됩니다"); } if (t.id === "pt") { mem.prefs.trade = v; save(); return toast("다음에 품목을 열 때부터 적용됩니다"); }
  if (k === "period") return ACT.period(v); if ((k === "from" || k === "to") && v) return go({ [k]: v, ...(k === "from" && v > S.to && { to: v }), ...(k === "to" && v < S.from && { from: v }) });
  if (k === "mkadd" && v) { chart.mk.push(v); return drawTrend(); } if (k === "size") { T[id].size = +v; T[id].page = 1; return drawTable(id); }
  if (k === "cond" && v !== "*") return setCond(id, v ? [v] : []); if (k === "tradesel" && v !== "other") return ACT.trade(v); if (k === "day" && v) return ACT.day(v);
});
document.addEventListener("input", (e) => {
  const t = e.target, k = t.dataset.key; if (t.id === "q") return ix && home && suggest(); if (t.id === "price" || t.id === "boxes") { mine[t.id] = t.value; return drawMineOut(); } if (t.id === "nb") { mine.boxes = t.value; return drawNetOut(); } if (t.id === "lq") { listQ = t.value; return drawListRows(); }
  if (t.dataset.line) { for (const d of dests) for (const l of d.lines) if (l.key === t.dataset.line) l.name = t.value.slice(0, 50) || "직접 입력 비용"; return drawNetOut(); }
  if (t.dataset.net && t.type !== "radio" && t.tagName !== "SELECT") return netEdit(t); if (k === "tq") { T[t.dataset.id].q = t.value; T[t.dataset.id].page = 1; return drawTable(t.dataset.id); }
  if (k === "popq") { const q = t.value.replace(/\s/g, ""); document.querySelectorAll("#pop label").forEach((l) => (l.hidden = !l.textContent.replace(/\s/g, "").includes(q))); }
});
function netEdit(t) {
  const [i, k, per] = t.dataset.net.split("|"), d = dests[i]; d.edited = 1;
  if (k === "base") base = +i; else if (k === "load") { const c = mem.costs[t.value]; if (c) { d.lines = mergeLines(c.lines); for (const o of dests) for (const l of d.lines) if (!o.lines.some((x) => x.key === l.key)) o.lines.push({ ...l, v: "" }); } return drawNet($("#tab")); }
  else if (per) { d.lines.find((l) => l.key === k).per = t.value; const box = t.previousElementSibling; box.disabled = t.value === "none"; box.placeholder = box.disabled ? "—" : "미입력"; }
  else if (k === "price" || k === "name") d[k] = t.value; else d.lines.find((l) => l.key === k).v = t.value; drawNetOut();
}
const known = () => [Object.keys(ix.items), Object.keys(Calc.DIMS), Calc.LINES, Object.keys(Calc.PER)];
async function importFile(t) {
  let r = null; try { const f = t.files[0], o = f && f.size < 1e6 && JSON.parse(await f.text()); if (o && [Core.KEY, Core.OLD].includes(o.kind)) r = Core.clean(o, ...known()); } catch {} if (!r) return toast("이 사이트에서 내보낸 설정 파일이 아닙니다. 바뀐 것은 없습니다");
  const have = new Set(mem.favs.map((x) => x.id)), add = r.favs.map((f) => ({ ...f, id: favId(f.s) })).filter((x) => !have.has(x.id)); mem.favs.push(...add); mem.marks = [...new Set([...mem.marks, ...r.marks])]; let n = 0; for (const [k, c] of Object.entries(r.costs)) if (!mem.costs[k]) { mem.costs[k] = c; n++; } save(); drawMenu(); drawFavPage(); toast(`관심 품목 ${add.length}개, 비용 설정 ${n}개를 가져왔습니다. 원래 있던 것은 그대로입니다`);
}
document.addEventListener("submit", (e) => {
  e.preventDefault(); if (!ix || !home || (e.target.id !== "find" && idle())) return; const f = e.target.dataset.form; if (e.target.id === "find") { if (!hits.length || $("#hits").hidden) suggest(); return choose(hits[hi] || hits[0]); }
  if (f === "quick" && readPrice("#qp")) { mine.boxes ||= ""; go({ tab: "mine", focus: true }); } if (f === "mine") { drawMineOut(); $("#myout").scrollIntoView({ block: "nearest" }); }
  if (f === "home" && readPrice("#hp")) { const v = $("#hc").value, x = v === "last" ? mem.last : mem.favs[+v.slice(1)].s; go({ ...fresh(x.item), cond: x.cond, tab: "mine", focus: true }); }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { if (popKey) ACT.close(); if ($("#jmenu").open) { $("#jmenu").open = false; $("#jmenu summary").focus(); } if (e.target.id === "q") e.preventDefault(); hide(); tipOff(); } if (e.key === "/" && !/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) { e.preventDefault(); $("#q").focus(); }
  if (e.target.id === "q" && !e.isComposing && ["ArrowDown", "ArrowUp"].includes(e.key) && hits.length) { e.preventDefault(); hi = (hi + (e.key === "ArrowDown" ? 1 : hits.length - (hi < 0 ? 0 : 1))) % hits.length; mark(); }
  if (e.target.id === "q" && e.key === "Enter" && e.isComposing) e.preventDefault();
  if (e.target.role === "tab" && ["ArrowLeft", "ArrowRight"].includes(e.key)) { const k = Object.keys(TABS), n = k[(k.indexOf(S.tab) + (e.key === "ArrowRight" ? 1 : k.length - 1)) % k.length]; go({ tab: n }).then(() => $(`#tabs [data-x=${n}]`).focus()); }
});
$("#q").onfocus = () => ix && home && suggest(); let wide = innerWidth, rs;
addEventListener("resize", () => { if (innerWidth === wide) return; wide = innerWidth; closePop(); clearTimeout(rs); rs = setTimeout(() => { if (S?.view === "item" && M?.day) { if (!S.focus) plot(); if (S.tab === "dist") drawDist($("#tab")); else if (M.my && $("#hist")) histo($("#hist"), M.my.stats.pack, M.my.price); } }, 120); });
history.scrollRestoration = "manual";
addEventListener("popstate", async (e) => { if (!ix || !home) return; const s = fromURL(here()), y = e.state?.y ?? 0; if (!s) return; const done = go(s, ""), at = pageURL(s); scrollTo(0, y); await done; if (pageURL(S) === at) scrollTo(0, y); });
// 창을 오래 켜 두었다 돌아오면 새 자료가 나왔는지 본다. 저절로 바꾸지 않고 알리기만 한다
let checked = Date.now(); document.addEventListener("visibilitychange", async () => { if (document.hidden || !home || Date.now() - checked < 30 * 6e4) return; checked = Date.now(); try { $("#newdata").hidden = (await Source.built()) === home.built; } catch {} });
addEventListener("storage", (e) => { if (e.key === Core.KEY && e.newValue && ix) { mem = Core.read(localStorage, ...known()); drawMenu(); if (S.view === "fav") drawFavPage(); } });

let mixed = false; const grab = Source.file;
// 두 파일을 만든 때가 다르면(브라우저에 남은 옛 파일이거나 배포 도중) 한 번만 서버에서 다시 받는다
const pairOK = ([a, b]) => a.built === b.built && b.sum && b.markets, both = (how) => Promise.all([grab("index.json", how), grab("home.json", how)]);
both().then(async (r) => { if (pairOK(r)) return r; const x = await both("reload"); mixed = !pairOK(x); return x; }).then(([a, b]) => {
  ix = a; home = b; try { mem = Core.read(localStorage, ...known()); } catch {} mem.favs = mem.favs.map((f) => ({ ...f, id: favId(f.s) }));
  const q = here(), first = !q && mem.favs.find((f) => f.id === mem.home), s = first ? fromURL(favURL(first)) : fromURL(q); if (!s) toast("주소의 품목을 찾지 못해 첫 화면을 열었습니다"); go(s || { view: "home" }, "replace"); document.body.dataset.ready = 1;
}).catch((e) => { console.error(e); $("#boot")?.remove(); $("#page").insertAdjacentHTML("afterbegin", '<section class="empty" id="boot"><p>시세 자료를 불러오지 못했습니다. 인터넷 연결을 확인한 뒤 새로 고쳐 주세요.</p><button type="button" class="main" onclick="location.reload()">다시 불러오기</button></section>'); });
