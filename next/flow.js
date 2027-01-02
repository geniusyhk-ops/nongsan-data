// 흐름: 분류 → 품목 → 품종(→ 산지·법인)으로 눌러 내려가는 그림 화면과 홈의 품목별 거래 현황·전국 흐름. 계산은 flowcalc.js.
// 전국 화면은 홈과 겹쳐 없앴다(2027-01-01 사용자 결정). 옛 주소 ?view=flow는 홈을 연다.
// 전국·분류는 flow.json(품목별 하루 합계) 한 파일로, 품목·품종의 긴 흐름은 h/ 파일로, 산지·법인·같은 규격 등락은 품목 화면과 같은 하루 상세 파일로 그린다. 모두 경매만 쓴다.
const FLSPAN = { 1: "하루", 7: "1주", 30: "1개월" }, FLP = { 30: "1개월", 90: "3개월", 180: "6개월", 365: "1년" }, FLBY = { amount: "거래대금", kg: "거래량" }, FLC = ["#1a7f56", "#e09000", "#6b4fc4", "#1597c4", "#c2478f"], FLREST = "#a3b1aa";
const FLG = [["fruit", "과일", "#e09000"], ["veg", "채소", "#1a7f56"], ["mush", "버섯", "#6b4fc4"], ["grain", "서류·곡물", "#1597c4"], ["sea", "수산물", FLREST], ["herb", "약용·인삼", FLREST], ["etc", "기타", FLREST]], flName = (k) => FLG.find((g) => g[0] === k)?.[1];
const FLTOP = 12, FLOW0 = { kind: "", item: "", variety: "", sido: "", wt: "", day: "", span: 1, p: 90, by: "amount" }, FLBIG = 5e6;          // FLBIG: 품종·산지는 두 기간 모두 500만원은 거래돼야 가격 변화를 적는다
let flData = null, flWait = null, flCorp = "kg", flPub = false, flTips = [], flP = 90, flSee; const flAll = new Set();
const flowOf = () => (flWait ||= Source.file("flow.json").then((o) => (flData = o), () => (flWait = null)));          // 화면이 자료보다 먼저 배포된 사이에는 없을 수 있다

// ── 주소 ──
function flowURL(p) {
  const g = (k) => p.get(k) || "", item = hasKey(ix.items, g("item")) ? g("item") : "", num = (k, L, d) => (hasKey(L, g(k)) ? +g(k) : d), kind = !item && flName(g("kind")) ? g("kind") : ""; if (!item && !kind) return { view: "home" };
  return { view: "flow", fl: { kind, item, variety: item && g("variety").slice(0, 20), sido: item && g("sido").slice(0, 30), wt: item && /^[\d.]+\|\w+$/.test(g("wt")) ? g("wt") : "", day: /^\d{4}-\d\d-\d\d$/.test(g("day")) ? g("day") : "", span: num("span", FLSPAN, 1), p: num("p", FLP, 90), by: g("by") === "kg" ? "kg" : "amount" } };
}
const flowTo = (f) => { if (!f.item && !f.kind) return "./"; const p = new URLSearchParams({ view: "flow" }); for (const k in FLOW0) if (f[k] && f[k] !== FLOW0[k]) p.set(k, f[k]); return "?" + p; };
// 한 단계 내려가거나 올라가도 보던 날짜·기간·기준은 이어진다
const flOpen = () => S?.view === "flow", flS = () => (flOpen() ? S.fl : { ...FLOW0, by: groupBy, p: flP }), flTo = (x) => { const { day, span, p, by } = flS(); return flowTo({ ...FLOW0, day, span, p, by, ...x }); }, flA = (x, t, cls = "", more = "") => goA(flTo(x), t, cls, more), flSet = (x) => go({ fl: { ...S.fl, ...x } }, "replace");

// ── 갈래 만들기 ──
const flGroup = (i) => flData?.items[i]?.g || home.items[i]?.group || "etc", flZero = (n) => Array(n).fill(0);
// 품목별 하루 합계. 확정 자료 뒤에 오늘(잠정)을 잇는다. 흐름 파일이 없으면 두 거래일만으로 그린다
function flItems() {
  const base = flData || { days: home.prev ? [home.prev] : [], items: Object.fromEntries(Object.entries(home.items).filter(([, v]) => !v.day).map(([i, v]) => [i, { g: v.group, k: home.prev ? [v.kg_before || 0] : [], a: home.prev ? [v.amount_before || 0] : [] }])) };
  const more = home.day > (base.days.at(-1) || ""), days = more ? [...base.days, home.day] : base.days, none = flZero(base.days.length), out = [];
  for (const i of new Set([...Object.keys(base.items), ...Object.keys(home.items)])) {
    const x = base.items[i] || { k: none, a: none }, v = home.items[i], now = v && !v.day; if (!ix.items[i]) continue;
    out.push({ key: i, name: ix.items[i].name, g: x.g || v.group, k: more ? [...x.k, now ? v.kg : 0] : x.k, a: more ? [...x.a, now ? v.amount : 0] : x.a });
  }
  return { days, kids: out };
}
const flTrade = (v) => ({ trade: ["경매"], ...(v && { variety: [v] }) });
// 품종 이름은 색인에, 없으면 받은 상세 파일에 있다
const flVname = (item, v) => ix.items[item].vars[v] || [...tables].filter(([k]) => k.startsWith(item + "/")).map(([, t]) => t.col.variety.names[t.col.variety.v.indexOf(v)]).find(Boolean) || `품종 코드 ${v}`;
// 한 품목의 품종별 하루 합계. 오늘은 상세 파일에서 센다
function flVars(item) {
  const by = new Map(), raw = longs.get(item) || {}, live = LIVE(home.day) && !raw[home.day] && tables.get(item + "/" + home.day), days = Object.keys(raw).sort().filter((d) => d > shift(home.day, -400)); if (live) days.push(home.day);
  const put = (v, i, kg, a) => { const t = by.get(v) || by.set(v, { key: v, name: flVname(item, v), k: flZero(days.length), a: flZero(days.length) }).get(v); t.k[i] += kg; t.a[i] += a; };
  days.forEach((d, i) => { if (raw[d]) { for (const m of Object.values(raw[d])) for (const [v, [kg, a]] of Object.entries(m)) put(v, i, kg, a); } else for (const g of Calc.group(Calc.pick([live], flTrade()), ["variety"])) { const s = Calc.stats(g.sel, true); if (s.kg) put(g.key.variety, i, s.kg, s.perKg * s.kg); } });
  return { days, kids: [...by.values()] };
}
// 상세 파일에서 산지(시도 또는 시군구)별 하루 합계
function flAreas(days, cond, dim) {
  const by = new Map();
  days.forEach((d, i) => { const t = tables.get(S.fl.item + "/" + d); if (t) for (const g of Calc.group(Calc.pick([t], cond), [dim])) { const s = Calc.stats(g.sel, true), key = g.key[dim]; if (!s.kg) continue; const o = by.get(key) || by.set(key, { key, name: (dim === "area" ? key.split("|")[1] : key).replace(/^-$/, "") || "산지 표시 없음", k: flZero(days.length), a: flZero(days.length) }).get(key); o.k[i] += s.kg; o.a[i] += s.perKg * s.kg; } });
  return [...by.values()];
}

// ── 값 적기 ──
const flNum = (r, by = flS().by) => (by === "kg" ? r.kg : r.amount), flVal = (r, by = flS().by) => (by === "kg" ? ton(r.kg) : eok(r.amount)), flPct = (x, none) => tone(x, x >= 1000 ? "10배 이상" : undefined, none), flMove = (x) => (x == null ? "비교 불가" : Math.abs(x) < FLAT ? "변동 없음" : x >= 1000 ? "▲ 10배 이상" : `${x > 0 ? "▲" : "▼"} ${Math.abs(x).toFixed(1)}%`), flSum = (v) => v.reduce((a, b) => a + b, 0);
const flTone = (x) => (x == null ? "x" : Math.abs(x) < 3 ? "z" : (x > 0 ? "u" : "d") + (Math.abs(x) >= 20 ? 3 : Math.abs(x) >= 10 ? 2 : 1)), flUpdown = (rows) => [1, -1].map((s) => rows.filter((r) => r.dp != null && Math.abs(r.dp) >= FLAT && Math.sign(r.dp) === s).length);
const flTip = (html) => `data-tip="${flTips.push(html) - 1}"`, flRow = (L) => `<table>${L.filter(Boolean).map(([a, b]) => `<tr><td>${a}<td>${b}</tr>`).join("")}</table>`;
const flDetail = (r, all, foot = "", by = flS().by) => flTip(`<b>${esc(r.name)}</b>${flRow([["거래대금", eok(r.amount)], ["거래량", ton(r.kg)], [`${FLBY[by]} 비중`, ((flNum(r, by) / all) * 100).toFixed(1) + "%"], r.price && ["평균가격", won(r.price) + "/kg"], ["가격 변화", flMove(r.dp)], !r.fold && ["거래량 변화", r.wait ? "집계 중" : flMove(r.dk)], r.why && ["비교 제외", esc(r.why)]])}${foot ? `<small>${foot}</small>` : ""}`);
const flSeg = (act, L, v, name) => `<span class="seg" role="group" aria-label="${name}">${L.map(([k, t]) => btn(t, act, k, "leg", `aria-pressed="${String(v) === k}"`)).join("")}</span>`;
// 갈래마다 최근 30일의 작은 흐름선
const flSparks = (B, x) => ({ ps: B.map((b) => { const k = Flow.sum(x.k, b.at); return k > 0 ? Flow.sum(x.a, b.at) / k : null; }), qs: B.map((b) => Flow.sum(x.k, b.at) || null) });
const flMonth = (days, day) => Flow.buckets(days, shift(day, -29), false).filter((b) => b.to <= day);

// ── 그림 1: 품목별 거래 현황. 넓이 = 거래대금(또는 거래량), 색 = 가격 변화 ──
// h를 주면 그 높이로(홈), least는 따로 그릴 칸의 가장 작은 넓이(px²)
function flMap(el, boxes, all, h0, least = 520) {
  const W = Math.floor(el.clientWidth), H = h0 || (W < 640 ? Math.round(W * 1.45) : Math.max(430, Math.min(620, Math.round(W * 0.6)))), k = parseFloat(getComputedStyle(document.body).fontSize) / 16, G = boxes.filter((b) => b.list.length).sort((a, b) => b.v - a.v), R = Flow.tiles(G, 0, 0, W, H), at = (x, y, w, h) => `style="left:${x.toFixed(1)}px;top:${y.toFixed(1)}px;width:${Math.max(1, w - 2).toFixed(1)}px;height:${Math.max(1, h - 2).toFixed(1)}px"`;
  el.style.height = H + "px"; el.innerHTML = G.map((b, n) => {
    const [x, y, w, h] = R[n], head = b.name ? 26 * k : 0, px = (w * (h - head)) / b.v, small = b.list.filter((r) => flNum(r) * px < least), fold = small.length > 1 && small.length < b.list.length;
    const L = [...b.list.filter((r) => !fold || !small.includes(r)), ...(fold ? [{ fold: true, name: `그 밖의 ${small.length}개`, amount: flSum(small.map((r) => r.amount)), kg: flSum(small.map((r) => r.kg)), dp: Flow.mean(small) }] : [])].sort((p, q) => !!p.fold - !!q.fold || flNum(q) - flNum(p)), T = Flow.tiles(L.map((r) => ({ v: flNum(r) })), x, y + head, w, h - head);
    return (b.name ? flA(b.to, `<b>${esc(b.name)}</b>${w > 130 * k ? " " + flVal(b) : ""}`, "mh", at(x, y, w, head)) : "") + L.map((r, i) => {
      const [, , c, d] = T[i], big = c >= 150 * k && d >= 88 * k, label = c >= (Math.min(r.name.length, 4) * 15 + 12) * k && d >= 26 * k, two = label && d >= 46 * k && c >= (Math.abs(r.dp) >= 10 && Math.abs(r.dp) < 100 ? 70 : 78) * k, pct = r.dp == null ? "비교 불가" : c < 92 * k && Math.abs(r.dp) >= 10 ? `${r.dp > 0 ? "▲" : "▼"} ${Math.abs(r.dp).toFixed(0)}%` : flMove(r.dp).replace("변동 없음", "―"), more = `${at(...T[i])} aria-label="${esc(r.name)} ${flVal(r)} 가격 ${flMove(r.dp)}" ${flDetail(r, all, r.fold ? "작은 항목을 묶었습니다" : "누르면 다음 단계로 이동합니다")}`, cls = `mt t${flTone(r.dp)}${big ? " big" : ""}`, text = label ? `<b>${r.fold && c < 112 * k ? "그 외" : esc(r.name)}</b>${two ? `<span>${pct}</span>` : ""}${big ? `<span>${flVal(r)}</span>` : ""}` : "";
      return r.fold && !b.name ? (flOpen() ? `<a href="#flkids" class="${cls}" ${more}>${text}</a>` : goA("?view=list&kind=all", text, cls, more)) : flA(r.fold ? b.to : r.to, text, cls, more);
    }).join("");
  }).join("");
}
// 작은 분류는 한 칸으로 모은다
function flBoxes(groups, all, share = 0.03) { const few = groups.filter((g) => g.v / all < share); return [...groups.filter((g) => !few.includes(g)), ...(few.length ? [{ list: few, v: flSum(few.map((g) => g.v)) }] : [])]; }
// 홈의 품목별 거래 현황. 홈이 이미 받은 값만 쓴다. 칸을 누르면 그 분류·품목의 흐름으로 간다
function flHome() {
  const el = $("#hmap"), phone = el.clientWidth < 640, wait = early(home.day); flTips = [];
  const rows = Object.entries(home.items).filter(([, v]) => !v.day && v.kg > 0).map(([i, v]) => ({ name: v.name, g: v.group, amount: v.amount, kg: v.kg, price: v.price, dp: v.skip ? null : v.same, dk: v.vol, why: v.skip || "", wait, to: { item: i } })), all = flSum(rows.map((r) => flNum(r)));
  const groups = home.board.groups.map((b) => { const list = rows.filter((r) => r.g === b.key); return { name: b.name, amount: b.amount, kg: b.kg, dp: Flow.mean(list), dk: b.chg?.kg ?? null, wait, to: { kind: b.key }, list, v: flSum(list.map((r) => flNum(r))) }; }).filter((g) => g.v > 0);
  flMap(el, flBoxes(groups, all, phone ? 0.08 : 0.03), all, el.clientHeight, phone ? 2600 : 1100);
}
// 홈의 전국 흐름. 흐름 파일(압축 0.5MB)은 이 칸이 화면에 가까워질 때 받는다
function flNation() {
  const el = $("#flchart"); flSee?.disconnect(); if (flData) return flNationDraw(); if (!el.innerHTML) el.innerHTML = '<h2>시세밭 지수</h2><p class="wait">시세 흐름을 불러오는 중입니다…</p>';
  flSee = new IntersectionObserver(async (e, me) => { if (!e.some((x) => x.isIntersecting)) return; me.disconnect(); await flowOf(); if (el.isConnected) flNationDraw(); }, { rootMargin: "300px" }); flSee.observe(el);
}
function flNationDraw() {
  const { days, kids } = flItems(), n = days.length, small = FLG.filter((g) => g[2] === FLREST).map((g) => g[0]), bars = [...FLG.filter((g) => g[2] !== FLREST).map(([k, t, color]) => ({ ...Flow.total(kids.filter((x) => x.g === k), n, k, t), color, to: { kind: k } })), { ...Flow.total(kids.filter((x) => small.includes(x.g)), n, "", "수산물·약용·기타"), color: FLREST }];
  const X = flData?.x; flFlow(days, bars, (B) => (X ? flIndex(X.v.all, B) : Flow.index(kids, B)), X ? FLIX : "가격 지수", (v) => v.toFixed(1), [], X ? FLIX : `전국 가격과 ${FLBY[groupBy]} 흐름`, (X ? "" : FLNOTE) + (LIVE(home.day) ? ` ${md(home.day)}은 ${liveText(home.day)}입니다.` : ""), X ? flIndexTable() : "");
}
// 시세밭 지수: 확정 자료로 만든 날마다의 값(build_history.index). 주 묶음은 평균. 자료가 지수보다 먼저 배포된 사이에는 기간 평균 기준의 가격 지수를 쓴다
const FLIX = "시세밭 지수";          // 값을 내지 않은 날(거래가 적은 날)에도 선을 끊지 않고 앞뒤를 잇는다
const flIndex = (v, B) => B.map((b) => { const L = b.at.map((i) => v[i]).filter((x) => x != null); return L.length ? flSum(L) / L.length : null; });
const flIndexNote = (X) => `${X.base.map((d) => `${+d.slice(0, 4)}년 ${+d.slice(5, 7)}월`).join("~")} 평균이 100 · <a href="method/#index">계산 방법</a>`;
function flIndexTable() {
  const { days, x: X } = flData, i = X.v.all.findLastIndex((v) => v != null), pct = (v, n) => tone(Flow.past(days, v, i, n));
  return `<p class="sub">${flIndexNote(X)}</p><table class="tight ixt"><thead><tr><th>${md(days[i])} 확정<th class="n">지수<th class="n">직전 거래일 대비<th class="n">1주 전 대비<th class="n">1년 전 대비</tr></thead><tbody>${[["all", "전체"], ...FLG.filter((g) => X.v[g[0]])].map(([k, t]) => `<tr><td>${k === "all" ? `<b>${t}</b>` : flA({ kind: k }, t)}<td class="n p">${X.v[k][i]?.toFixed(1) ?? "—"}<td class="n">${pct(X.v[k], 0)}<td class="n">${pct(X.v[k], 7)}<td class="n">${pct(X.v[k], 364)}</tr>`).join("")}</tbody></table>`;
}
const FLNOTE = "가격 지수는 표시한 기간의 평균 가격을 100으로 둔 값입니다. 품목별 물량 구성이 달라진 영향은 뺐고, 품목 안에서 규격 구성이 달라진 영향은 포함됩니다.";
const flMapBox = (title, boxes, all) => { $("#flmap").innerHTML = `<div class="row"><h2>${esc(title)}</h2><span class="sub">넓이 ${FLBY[S.fl.by]} · 색 가격 변화</span></div><div class="map"></div>${MAPKEY}`; flMap($("#flmap .map"), boxes, all); };

// ── 그림 2: 흐름. 위는 가격 선, 아래는 쌓은 막대. 축을 하나로 겹치지 않고 칸을 나눈다. pick이 있으면 누른 날(주)로 옮긴다. 돌려주는 값은 같은 수치의 표 ──
const flNice = (x) => { const m = 10 ** Math.floor(Math.log10(x)); return [1, 2, 2.5, 5, 10].map((k) => k * m).find((k) => k >= x * 0.999); };
function flChart(el, { B, bars, line, name, text, by, weekly, now, pick }) {
  const k = parseFloat(getComputedStyle(document.body).fontSize) / 16, W = Math.max(260, Math.floor(el.clientWidth)), H1 = line ? 132 : 0, H2 = line ? 160 : 300, L = Math.round(66 * k), top = line ? 28 * k : 12, step = (W - L - 6) / B.length, X = (i) => L + (i + 0.5) * step, y0 = top + H1 + (line ? 44 * k : 0), base = y0 + H2, foot = base + 28 * k, g = [];
  const V = bars.map((s) => B.map((b) => Flow.sum(by === "kg" ? s.k : s.a, b.at) / (weekly ? b.at.length : 1))), all = B.map((_, i) => flSum(V.map((v) => v[i]))), show = by === "kg" ? ton : eok, st = flNice(Math.max(...all, 1) / 3), hi2 = Math.ceil((Math.max(...all, 1) / st) * 0.999) * st, Q = (v) => (v / hi2) * H2, unit = `${FLBY[by]}${weekly ? "(주별 하루 평균)" : ""}`, on = B.map((b) => b.at.some((i) => now.includes(i)));
  const grid = (y, t, strong) => g.push(`<line x1="${L}" x2="${W}" y1="${y}" y2="${y}" stroke="${strong ? "#7a8c84" : "#e1e7e4"}"/><text x="${L - 7}" y="${y + 5 * k}" text-anchor="end">${t}</text>`);
  on.forEach((x, i) => x && g.push(`<rect x="${X(i) - step / 2}" y="${top - 8}" width="${step}" height="${base - top + 8}" fill="#e3f1ea"/>`));
  if (line?.some((v) => v != null)) {
    const P = line.filter((v) => v != null), a = Math.min(...P), z = Math.max(...P), mid = (a + z) / 2, half = Math.max((z - a) / 2, mid * 0.08), s1 = flNice((half * 2) / 3), lo = Math.max(0, Math.floor((mid - half) / s1) * s1), hi = Math.ceil((mid + half) / s1) * s1, Y = (v) => top + ((hi - v) / (hi - lo)) * H1; let run = [];
    for (let v = lo; v <= hi + s1 / 9; v += s1) grid(Y(v), n0(v));
    const cut = () => { if (run.length > 1) g.push(`<polyline points="${run.map((p) => p.map((q) => q.toFixed(1)).join(",")).join(" ")}" fill="none" stroke="#17251f" stroke-width="2" stroke-linejoin="round"/>`); else if (run.length) g.push(`<circle cx="${run[0][0]}" cy="${run[0][1]}" r="2.5" fill="#17251f"/>`); run = []; };
    line.forEach((v, i) => (v == null ? name === FLIX || cut() : run.push([X(i), Y(v)]))); cut(); line.forEach((v, i) => on[i] && v != null && g.push(`<circle cx="${X(i)}" cy="${Y(v)}" r="4.5" fill="#17251f" stroke="#fff" stroke-width="2"/>`));
  }
  for (let v = 0; v <= hi2 + st / 9; v += st) grid(base - Q(v), v ? show(v).replace(/\.0(?=[억톤])/, "").replace("원", "") : "0", !v);
  const bw = Math.max(1.5, Math.min(30, step * 0.74)), sep = bw > 6 ? 1.5 : 0.5; B.forEach((_, i) => { let y = base; bars.forEach((s, j) => { const h = Q(V[j][i]); if (h > 0) { g.push(`<rect x="${(X(i) - bw / 2).toFixed(1)}" y="${(y - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(0.5, h - (h > 3 ? sep : 0)).toFixed(1)}" fill="${s.color}"/>`); y -= h; } }); });
  const every = Math.ceil((92 * k) / step); B.forEach((b, i) => (B.length - 1 - i) % every === 0 && X(i) > L + 14 && g.push(`<text x="${Math.min(X(i), W - 32 * k)}" y="${base + 20 * k}" text-anchor="middle">${weekly ? b.from.slice(5).replace("-", "/") + "~" : md(b.to)}</text>`));
  const when = (b) => (weekly ? `${md(b.from)} ~ ${md(b.to)}` : `${b.to} (${dow(b.to)})`), say = (i) => `<b>${when(B[i])}</b>${flRow([line && [name, line[i] == null ? "거래 없음" : text(line[i])], [unit, show(all[i])], ...(bars.length > 1 ? bars.map((s, j) => V[j][i] > 0 && [`<i class="sw" style="background:${s.color}"></i>${esc(s.name)}`, `${show(V[j][i])} · ${((V[j][i] / all[i]) * 100).toFixed(0)}%`]) : [])])}${pick ? `<small>누르면 이 ${weekly ? "주" : "날"}의 내역을 표시합니다</small>` : ""}`;
  el.innerHTML = `<svg viewBox="0 0 ${W} ${foot}" height="${foot}" role="img" aria-label="${esc(`${line ? name + ", " : ""}${unit} 흐름. 수치는 아래 표에 있습니다`)}">${g.join("")}${line ? `<text x="0" y="${14 * k}" class="v">${esc(name)}</text><text x="0" y="${y0 - 14}" class="v">${unit}</text>` : ""}<rect class="hv" y="${top - 8}" height="${base - top + 8}" width="${step}" fill="#17251f" opacity="0"/></svg>`;
  const svg = el.firstChild, hv = svg.querySelector(".hv"), at = (e) => { const b = svg.getBoundingClientRect(); return Math.max(0, Math.min(B.length - 1, Math.floor((((e.clientX - b.left) / b.width) * W - L) / step))); };
  svg.onpointermove = (e) => { if (e.pointerType !== "mouse") return; const i = at(e); hv.setAttribute("x", X(i) - step / 2); hv.setAttribute("opacity", ".09"); tip(e, say(i)); }; svg.onpointerleave = (e) => { if (e.pointerType !== "mouse") return; tipOff(); hv.setAttribute("opacity", "0"); }; svg.onclick = (e) => { if (pick) { tipOff(); pick(B[at(e)]); } else tip(e, say(at(e))); };
  return `<details class="fltab"><summary>표로 보기</summary><div class="scroll" tabindex="0" role="region" aria-label="흐름 표" style="max-height:340px"><table class="tight"><thead><tr><th>${weekly ? "주" : "날짜"}${line ? `<th class="n">${esc(name)}` : ""}<th class="n">${FLBY[by]}${bars.length > 1 ? bars.map((s) => `<th class="n">${esc(s.name)}`).join("") : ""}</tr></thead><tbody>${B.map((b, i) => `<tr><td>${when(b)}${line ? `<td class="n">${line[i] == null ? "—" : text(line[i])}` : ""}<td class="n">${show(all[i])}${bars.length > 1 ? V.map((v) => `<td class="n">${v[i] ? show(v[i]) : "—"}`).join("") : ""}</tr>`).reverse().join("")}</tbody></table></div></details>`;
}
const flLegend = (bars) => (bars.length > 1 ? `<p class="flleg">${bars.map((s) => `<span><i class="sw" style="background:${s.color}"></i>${s.to ? flA(s.to, esc(s.name)) : esc(s.name)}</span>`).join("")}</p>` : "");
// 많이 거래된 다섯 갈래에 색을 주고 나머지는 묶는다. 순서는 최근 100거래일로 정해 기간을 바꿔도 색이 바뀌지 않는다
function flBars(kids, n, to, by = S.fl.by) { const v = (x) => (by === "kg" ? x.k : x.a), late = (x) => flSum(v(x).slice(-100)) + flSum(v(x)) / 1e6, L = [...kids].sort((a, b) => late(b) - late(a)), rest = L.slice(FLC.length); return [...L.slice(0, FLC.length).map((x, i) => ({ ...x, color: FLC[i], to: to(x) })), ...(rest.length ? [{ ...Flow.total(rest, n, "", `그 밖의 ${rest.length}개`), color: FLREST }] : [])]; }
// 흐름 칸
function flFlow(days, bars, lineOf, name, text, now, title, note, head = "") {
  const f = flS(), weekly = f.p >= 180, last = days.at(-1), B = Flow.buckets(days, shift(last, 1 - f.p), weekly), el = $("#flchart");
  el.innerHTML = `<div class="row"><h2>${esc(title)}</h2><span class="gap"></span>${flSeg("flp", Object.entries(FLP), f.p, "흐름 기간")}</div>${head}${flLegend(bars)}<div class="flplot"></div><div class="fltabbox"></div>${note && `<p class="note">${note}</p>`}`;
  if (days.length < 3) return void (el.querySelector(".flplot").innerHTML = `<p class="empty">${f.item || flData ? "날짜별 흐름은 다음 자료 갱신 후 표시됩니다." : `날짜별 흐름을 불러오지 못했습니다. ${btn("다시 불러오기", "again", "", "link")}`}</p>`);
  el.querySelector(".fltabbox").innerHTML = flChart(el.querySelector(".flplot"), { B, bars, line: lineOf(B), name, text, by: f.by, weekly, now, pick: flOpen() && ((b) => flSet({ day: b.to === last ? "" : b.to, span: weekly ? 7 : 1 })) });
}

// ── 표: 다음 단계 목록. 그림을 못 쓰는 사람도 같은 곳으로 내려갈 수 있다 ──
function flTable(id, rows, all, head, by = S.fl.by) {
  const L = rows.filter((r) => flNum(r, by) > 0).sort((a, b) => flNum(b, by) - flNum(a, by)), full = flAll.has(id), top = L.length ? flNum(L[0], by) : 1;
  return `<div class="scroll"><table class="tight fltable"><thead><tr><th>${head}<th class="n">${FLBY[by]}<th class="fs">비중<th class="n fp">평균가격/kg<th class="n fd">가격 변화<th class="n fq">거래량 변화<th class="fw fps">가격 흐름<th class="fw fq">거래량 흐름</tr></thead><tbody>${(full ? L : L.slice(0, FLTOP)).map((r) => { const u = r.url || flTo(r.to), share = (flNum(r, by) / all) * 100; return `<tr data-open="${esc(u)}" ${flDetail(r, all, "", by)}><td class="wraps">${goA(u, `<b>${esc(r.name)}</b>`)}<td class="n">${flVal(r, by)}<td class="fs"><span class="bar"><i style="width:${((flNum(r, by) / top) * 100).toFixed(1)}%"></i></span> ${share.toFixed(1)}%<td class="n fp">${r.price ? won(r.price) : '<span class="sub">—</span>'}<td class="n fd">${flPct(r.dp)}<td class="n fq">${r.wait ? later : flPct(r.dk)}<td class="fw fps">${spark(r.ps, 92, 28)}<td class="fw fq">${spark(r.qs, 92, 28)}</tr>`; }).join("") || '<tr><td colspan="8">이 기간에는 거래가 없습니다.</tr>'}</tbody></table></div>${L.length > FLTOP ? `<p style="margin-top:8px">${btn(full ? "접기" : `${L.length}개 모두 보기`, "flall", id, "leg")}</p>` : ""}`;
}

// ── 화면 ──
async function drawFlow() {
  const who = S, f = S.fl, sig = leave.signal, still = () => S === who, level = f.item ? (f.variety ? "variety" : "item") : "kind", key = [level, f.kind, f.item, f.variety].join("|"), nm = f.item ? ix.items[f.item].name : flName(f.kind);
  meta(`${nm} 경매 시장 흐름`, "전국 도매시장 경매의 거래대금·거래량·가격 흐름을 분류, 품목, 품종, 산지, 법인 순서로 내려가며 확인합니다.", flowTo({ kind: f.kind, item: f.item, variety: f.variety }), true);
  if ($("#fl")?.dataset.key !== key) $("#page").innerHTML = `<div id="fl" data-key="${esc(key)}" class="${level}"><section id="flhead"><h1>${esc(nm)} 흐름</h1><p class="wait">시세 흐름을 불러오는 중입니다…</p></section><div class="flgrid"><section id="flmap" class="hold"${level === "variety" ? " hidden" : ""}></section><section id="flchart" class="hold"></section></div><section id="flkids" ${level === "variety" ? "hidden" : ""}></section>${f.item ? '<section id="flarea" class="hold"></section><section id="flcorp" class="hold"></section>' : ""}</div>`;
  const none = () => void ($("#flhead").innerHTML = `<p class="crumb">${flA({}, "전국")} › <b>${esc(nm)}</b></p><h1>${esc(nm)} 흐름</h1><p class="empty">경매 자료가 없습니다.</p>`, document.querySelectorAll("#fl .hold, #flkids").forEach((x) => (x.hidden = true)));
  try {
    await flowOf(); if (!still()) return;
    if (!f.item) { flTips = []; return drawFlowTop() || none(); }
    if (noDays(f.item) || f.day) { await withOld(); if (!still()) return; }
    const item = f.item; await Promise.all([getLong(item), LIVE(home.day) && home.day in ix.items[item].days && load(item, [home.day], sig)]); if (!still()) return;
    const D = flVars(item), mine = D.days.filter((_, i) => D.kids.some((x) => x.k[i] > 0 && (!f.variety || x.key === f.variety))), day = mine.findLast((d) => !f.day || d <= f.day) || mine[0]; if (!day) return none();
    const w = Flow.windows(D.days, day, f.span), first = shift(day, 1 - Math.max(30, 2 * f.span)); if (first < Object.keys(ix.items[item].days).sort()[0]) { await withOld(); if (!still()) return; }
    // 고른 날과 직전 거래일을 먼저 받아 그리고, 산지·법인의 최근 30일은 이어서 채운다
    const has = D.days.filter((d) => d >= first && d <= day && d in ix.items[item].days), near = [...w.now, ...w.was].map((i) => D.days[i]).filter((d) => has.includes(d)), full = () => has.every((d) => tables.has(item + "/" + d));
    await load(item, f.span === 1 ? near : has, sig); if (!still()) return; const draw = () => { flTips = []; drawFlowItem(D, mine, day, w, has, full()); }; draw(); if (!full()) { await load(item, has, sig); if (still()) draw(); }
  } catch (e) { if (e.name === "AbortError" || sig.aborted || !still()) return; console.error(e); $("#flhead").innerHTML = `<h1>${esc(nm)} 흐름</h1><div class="empty"><p>자료를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.</p>${btn("다시 불러오기", "again", "", "main")}</div>`; }
}
// 머리: 위치, 날짜 옮기기, 기준, 핵심 수치
function flHead({ all, days, day, w, trail, title, total, dp, how, updown, unit, wait }) {
  const f = S.fl, i = days.indexOf(day), nav = (j, t, name) => btn(t, "flday", j === days.length - 1 ? "" : days[j] || "", "leg", `${days[j] ? "" : "disabled"} aria-label="${name}"`), range = (at) => (f.span > 1 ? `${md(shift(all[at.at(-1)], 1 - f.span))} ~ ${md(all[at.at(-1)])}` : md(all[at[0]]));
  $("#flhead").innerHTML = `<p class="crumb">${trail.map(([t, x], j) => (j < trail.length - 1 ? flA(x, esc(t)) : `<b>${esc(t)}</b>`)).join(" › ")}</p><div class="row fltop"><h1>${esc(title)}</h1><span class="gap"></span><span class="flday">${nav(i - 1, "이전", "이전 거래일")}<b>${md(day)}</b>${nav(i + 1, "다음", "다음 거래일")}</span>${flSeg("flspan", Object.entries(FLSPAN), f.span, "보는 기간")}${flSeg("flby", Object.entries(FLBY), f.by, "그림의 기준")}</div>
  <dl class="flkpi"><div><dt>거래대금<dd><b>${eok(total.amount)}</b> ${wait ? later : flPct(total.da)}</div><div><dt>거래량<dd><b>${ton(total.kg)}</b> ${wait ? later : flPct(total.dk)}</div><div><dt>${unit}<dd>${total.price ? `<b>${won(total.price)}<small>/kg</small></b> ${flPct(dp)}` : `<b>${flPct(dp)}</b>`}</div>${updown ? `<div><dt>오른 ${updown[2]} · 내린 ${updown[2]}<dd><b><span class="up">▲ ${updown[0]}</span> · <span class="down">▼ ${updown[1]}</span></b></div>` : ""}</dl>
  <p class="note">${f.span > 1 ? `${range(w.now)} · ` : ""}${w.was.length ? `${f.span === 1 ? `직전 거래일 ${range(w.was)}과` : `앞 기간 ${md(shift(day, 1 - 2 * f.span))} ~ ${md(shift(day, -f.span))}과`} 비교 · ${how}` : "비교할 앞 기간 자료 없음"}${LIVE(day) ? ` · <b>${liveText(day)}</b>` : ""}</p>`;
}
const flHow = (same) => (same ? "가격은 같은 규격끼리 비교" : "가격은 전체 평균끼리 비교(규격 구성이 달라진 영향 포함)");
// 분류. 그릴 자료가 없으면 false
function drawFlowTop() {
  const f = S.fl, D = flItems(), kids = D.kids.filter((x) => x.g === f.kind), n = D.days.length, live = D.days.filter((_, i) => kids.some((x) => x.k[i] > 0)), day = live.findLast((d) => !f.day || d <= f.day) || live[0]; if (!day) return false;
  // 분류는 그 분류의 직전 거래일과 견준다(수산물은 당일 자료가 없다)
  const w = Flow.windows(live, day, f.span), at = (L) => L.map((i) => D.days.indexOf(live[i])); w.now = at(w.now); w.was = at(w.was); const b = home.board?.groups.find((g) => g.key === f.kind), fits = (x) => x && (x.day || home.day) === day, today = f.span === 1 && day === (b?.day || home.day), wait = today && early(day), M30 = flMonth(D.days, day), X = flData?.x?.v[f.kind] && flData.x;
  // 최근 거래일 하루의 등락은 홈·순위와 같은 값(같은 규격끼리)을 쓴다. 지난 날과 여러 날은 규격 구성이 섞인 평균의 변화다
  const rows = kids.map((x) => { const r = Flow.change(x, w, home.rule.amount), v = home.items[x.key]; return { ...r, ...(today && fits(v) && { dp: v.skip ? null : v.same, dk: v.vol, why: v.skip || "" }), ...flSparks(M30, x), wait, name: x.name, to: { item: x.key } }; }).filter((r) => r.kg > 0), all = flSum(rows.map((r) => flNum(r)));
  const total = { ...Flow.change(Flow.total(kids, n), w), price: null, ...(today && fits(b) && { amount: b.amount, kg: b.kg, da: b.chg?.amount ?? null, dk: b.chg?.kg ?? null }) };
  flHead({ all: D.days, days: live, day, w, trail: [["전국", {}], [flName(f.kind), {}]], title: `${flName(f.kind)} 시장 흐름`, total, dp: Flow.mean(rows), unit: "가격 변화(거래대금 가중)", updown: [...flUpdown(rows), "품목"], wait, how: flHow(today) });
  flMapBox(`${flName(f.kind)} 품목별 거래 현황`, [{ list: rows, v: all }], all);
  flFlow(D.days, flBars(kids, n, (x) => ({ item: x.key })), (B) => (X ? flIndex(X.v[f.kind], B) : Flow.index(kids, B)), X ? FLIX : "가격 지수", (v) => v.toFixed(1), w.now, X ? `${FLIX}와 ${FLBY[f.by]} 흐름` : `가격과 ${FLBY[f.by]} 흐름`, X ? flIndexNote(X) : FLNOTE);
  $("#flkids").innerHTML = `<div class="row"><h2>품목별 거래</h2><span class="sub">흐름은 최근 30일</span><span class="gap"></span>${goA(`?view=list&kind=${f.kind}`, "시세표로 보기")}</div>${flTable("i", rows, all, "품목")}`;
  return true;
}
// 품목과 품종
function drawFlowItem(D, mine, day, w, has, full) {
  const f = S.fl, item = f.item, nm = ix.items[item].name, n = D.days.length, last = mine.at(-1), kids = f.variety ? D.kids.filter((x) => x.key === f.variety) : D.kids, vname = f.variety && kids[0].name, one = Flow.total(kids, n), group = flGroup(item), wait = f.span === 1 && early(day), T = (d) => tables.get(item + "/" + d), names = (at) => at.map((i) => D.days[i]), sel = (days, cond) => Calc.pick(days.map(T).filter(Boolean), cond), M30 = flMonth(D.days, day);
  // 하루 비교는 품목 화면과 같은 계산(같은 규격끼리, 두 날 모두 경매한 법인끼리)
  const now = names(w.now), was = names(w.was), same = f.span === 1 && was.length && sel(now, flTrade()).length && sel(was, flTrade()).length, ok = same && Nation.both(sel(now, flTrade()), sel(was, flTrade()));
  const fair = (v, r, more) => { if (!same) return r; const c = Nation.change(sel(now, { ...flTrade(v), ...more }), sel(was, { ...flTrade(v), ...more }), ok); return { ...r, dp: c?.same && c.same.cover >= COVER ? c.same.pct : null, dk: c?.kg ?? null, da: c?.amount ?? null }; };
  const rows = kids.map((x) => ({ ...fair(x.key, Flow.change(x, w, FLBIG)), ...flSparks(M30, x), wait, name: x.name, to: { item, variety: x.key } })).filter((r) => r.kg > 0), all = flSum(rows.map((r) => flNum(r))), total = fair(f.variety, Flow.change(one, w, FLBIG));
  flHead({ all: D.days, days: mine, day, w, trail: [["전국", {}], [flName(group), { kind: group }], [nm, { item }], ...(vname ? [[vname, {}]] : [])], title: `${nm}${vname ? " " + vname : ""} 흐름`, total, dp: total.dp, unit: "평균가격", updown: f.variety ? null : [...flUpdown(rows), "품종"], wait, how: flHow(same) });
  const wt = f.wt && { wt: [f.wt] }, detail = (c, x = {}) => toURL({ ...fresh(item), cond: { ...flTrade(f.variety), ...wt, ...c }, ...(day === last && f.span === 1 ? {} : { period: "custom", from: now[0], to: day }), ...x });
  $("#flhead").insertAdjacentHTML("beforeend", `<p class="chips" style="margin-top:10px">${goA(detail({}), "상세 시세·경매내역")}${goA(detail({}, { mode: "same" }), "같은 규격끼리 시장 비교")}</p>`);
  if (!f.variety) { flMapBox(`${nm} 품종 지도`, [{ list: rows, v: all }], all); $("#flkids").innerHTML = `<div class="row"><h2>품종별 거래</h2><span class="sub">흐름은 최근 30일</span></div>${flTable("v", rows, all, "품종")}`; }
  flFlow(D.days, f.variety ? [{ ...one, name: vname, color: FLC[0] }] : flBars(kids, n, (x) => ({ item, variety: x.key })), (B) => B.map((b) => { const k = Flow.sum(one.k, b.at); return k > 0 ? Flow.sum(one.a, b.at) / k : null; }), "평균가격(원/kg)", won, w.now, `가격과 ${FLBY[f.by]} 흐름`, "평균가격은 규격을 나누지 않은 kg당 평균입니다.");
  const cond = { ...flTrade(f.variety), ...wt }, place = (x) => (f.sido ? { area: [x.key] } : { sido: [x.key] }), pack = flPacks(has.map(T).filter(Boolean), flTrade(f.variety)), area = $("#flarea");
  if (!full) area.innerHTML = `<h2>산지별 출하량 흐름</h2><p class="wait">최근 30일 상세 자료를 불러오는 중입니다…</p>`; else {
    const dim = f.sido ? "area" : "sido", L = flAreas(has, { ...cond, ...(f.sido && { sido: [f.sido] }) }, dim), v = Flow.windows(has, day, f.span), B = Flow.buckets(has, "", false), to = (x) => (!f.sido && x.key ? { item, variety: f.variety, sido: x.key, wt: f.wt } : null), R = L.map((x) => ({ ...fair(f.variety, Flow.change(x, v, FLBIG), { ...wt, ...place(x) }), wait, ...flSparks(B, x), name: x.name, to: to(x), url: to(x) ? "" : detail(place(x)) })), bars = flBars(L, has.length, to, "kg");
    area.innerHTML = `<div class="row"><h2>${f.sido ? `${flA({ item, variety: f.variety, wt: f.wt }, "산지별 출하량 흐름")} › ${esc(f.sido)}` : "산지별 출하량 흐름"}</h2><span class="sub">${has.length ? `${md(has[0])} ~ ${md(day)}` : ""}</span><span class="gap"></span>${pack}</div><div class="flgrid in"><div>${flLegend(bars)}<div class="flplot"></div><div class="fltabbox"></div></div><div>${flTable("a", R, flSum(R.map((r) => r.kg)), f.sido ? "시군구" : "산지", "kg")}</div></div><p class="note">경매 물량을 산지로 나눈 값입니다.${same ? " 증감은 두 거래일 모두 경매한 법인끼리 비교한 값이라 막대의 높이 차이와 다를 수 있습니다." : ""}</p>`;
    if (L.length) area.querySelector(".fltabbox").innerHTML = flChart(area.querySelector(".flplot"), { B, bars, by: "kg", now: v.now, pick: (b) => flSet({ day: b.to === last ? "" : b.to, span: 1 }) }); else area.querySelector(".flplot").innerHTML = '<p class="empty">이 조건의 거래가 없습니다.</p>';
  }
  flCorps($("#flcorp"), { sel: (days) => sel(days, { ...cond, ...(f.sido && { sido: [f.sido] }) }), now, was: f.span === 1 ? was : [], has, full, detail, pack, name: vname || nm });
}
// 상자 무게를 하나로 맞춰 보기. 많이 거래된 네 가지와 지금 고른 것
function flPacks(list, cond) { const v = S.fl.wt, o = [...Calc.options(list, cond, "wt")].filter(([, x]) => x.trades).sort((a, b) => b[1].trades - a[1].trades), L = o.filter(([k], i) => i < 4 || k === v); return o.length < 2 && !v ? "" : flSeg("flwt", [["", "전체 중량"], ...L.map(([k, x]) => [k, esc(x.name)])], v, "포장 중량"); }
// ── 그림 3: 공판장·법인별 가격. 막대 = 거래의 중앙 50%, 점 = 평균, 세로줄 = 전국 평균 ──
function flCorps(el, { sel, now, was, has, full, detail, pack, name }) {
  const here = sel(now), nat = here.length && Calc.stats(here).perKg, by = (days) => new Map(Calc.group(sel(days), ["market", "corp"]).map((g) => [g.id, g.sel])), before = by(was), hist = full ? by(has) : new Map(), base = Calc.group(here, ["market", "corp"]).map((g) => { const s = Calc.stats(g.sel), c = before.get(g.id), m = c && Calc.matched(c, g.sel); return { g, s, sp: s.kgSpread, dp: m && m.cover >= COVER ? m.pct : null }; }).filter((r) => r.s.kg > 0 && r.sp);
  const pubs = base.filter((r) => /\(공\)|공판장/.test(r.g.name.corp)), only = flPub && pubs.length, sorted = (only ? pubs : base).sort((a, b) => (flCorp === "price" ? b.s.perKg - a.s.perKg : b.s.kg - a.s.kg)), all = flAll.has("c"), L = all ? sorted : sorted.slice(0, 15);
  const lo = Math.min(nat, ...L.map((r) => Math.min(r.sp.q25, r.s.perKg))), hi = Math.max(nat, ...L.map((r) => Math.max(r.sp.q75, r.s.perKg))), pad = (hi - lo) * 0.06 || 1, X = (v) => ((v - lo + pad) / (hi - lo + 2 * pad)) * 100;
  const line = (r) => {
    const { g, s, sp } = r, t = `${esc(ix.market_names[g.key.market])} <b>${esc(g.name.corp)}</b>`, days = new Map((hist.get(g.id) || []).map((x) => [x[0].day, Calc.stats([x], true).perKg]));
    return `<li>${goA(detail({ market: [g.key.market], corp: [g.key.corp] }), `<span class="cn">${t}</span><span class="ct"><i class="cline" style="left:${X(nat).toFixed(2)}%"></i><i class="cbar" style="left:${X(sp.q25).toFixed(2)}%;width:${(X(sp.q75) - X(sp.q25)).toFixed(2)}%"></i><i class="cdot" style="left:${X(s.perKg).toFixed(2)}%"></i></span><span class="cv"><b>${won(s.perKg)}</b> ${was.length ? flPct(r.dp, '<span title="같은 규격의 직전 거래가 부족합니다">비교 불가</span>') : ""}</span><span class="cq">${ton(s.kg)}</span><span class="cs">${full ? spark(has.map((d) => days.get(d) ?? null), 92, 28) : ""}</span>`, "", flTip(`${t}${flRow([["평균가격", won(s.perKg) + "/kg"], s.perPack && ["상자당 평균", won(s.perPack)], ["중앙가격", won(sp.median) + "/kg"], ["중앙 50% 구간", `${n0(sp.q25)} ~ ${won(sp.q75)}`], ["최저 ~ 최고", `${n0(sp.min)} ~ ${won(sp.max)}`], ["전국 평균 대비", flMove((s.perKg / nat - 1) * 100)], was.length && ["직전 거래일 대비", flMove(r.dp)], ["거래량", ton(s.kg)], ["경매 건수", n0(s.trades) + "건"]])}<small>누르면 이 법인의 상세 시세로 이동합니다</small>`))}</li>`;
  };
  el.innerHTML = `<div class="row"><h2>공판장·법인별 가격 비교</h2><span class="sub">${esc(name)}${S.fl.sido ? ` · ${esc(S.fl.sido)}산` : ""} · ${now.length > 1 ? `${md(now[0])} ~ ${md(now.at(-1))}` : md(now[0])} · 원/kg</span><span class="gap"></span>${pack}${pubs.length ? btn("공판장만", "flpub", "", "leg", `aria-pressed="${!!only}"`) : ""}${flSeg("flcorp", [["kg", "거래량순"], ["price", "가격순"]], flCorp, "정렬")}</div>
  ${L.length ? `<p class="flleg"><span><i class="cdot"></i>평균</span><span><i class="cbar"></i>거래의 중앙 50% 구간</span><span><i class="cline"></i>전국 평균 ${won(nat)}</span></p><ul class="corps">${L.map(line).join("")}</ul>${sorted.length > 15 ? `<p style="margin-top:8px">${btn(all ? "접기" : `${sorted.length}곳 모두 보기`, "flall", "c", "leg")}</p>` : ""}<p class="note">${S.fl.wt ? "등급과 크기 구성은 법인마다 다릅니다." : "법인마다 포장 중량·등급·크기 구성이 달라 평균만으로 높고 낮음을 단정할 수 없습니다. 위에서 포장 중량을 하나 선택하면 더 비슷한 조건으로 비교합니다."} 작은 선은 최근 30일 평균가격 흐름입니다.</p>` : '<p class="empty">이 조건의 거래가 없습니다.</p>'}`;
}
Object.assign(ACT, { flday: (d) => flSet({ day: d }), flspan: (n) => flSet({ span: +n }), flp: (n) => { flP = +n; if (flOpen()) return flSet({ p: flP }); flNation(); $(`#flchart [data-act=flp][data-x="${n}"]`)?.focus({ preventScroll: true }); }, flby: (k) => flSet({ by: k }), flwt: (k) => flSet({ wt: k }), flall: (k) => { flAll.has(k) ? flAll.delete(k) : flAll.add(k); return drawFlow(); }, flcorp: (k) => { flCorp = k; return drawFlow(); }, flpub: () => { flPub = !flPub; return drawFlow(); } });
const flOn = () => flOpen() || S?.view === "home";
// 풍선 설명: 마우스를 올리거나 키보드로 옮겼을 때. 손가락으로 누르면 바로 다음 단계로 간다
document.addEventListener("pointermove", (e) => { if (!flOn() || e.pointerType !== "mouse" || e.target.closest?.(".flplot")) return; const t = e.target.closest?.("[data-tip]"); t ? tip(e, flTips[t.dataset.tip]) : tipOff(); });
document.addEventListener("focusin", (e) => { if (!flOn()) return; const t = e.target.closest?.("[data-tip]"); if (!t || !e.target.matches(":focus-visible")) return tipOff(); const b = t.getBoundingClientRect(); tip({ clientX: b.left + Math.min(b.width, 60), clientY: b.bottom - 8 }, flTips[t.dataset.tip]); });
// 손가락으로 눌러 띄운 홈 그래프의 설명은 다른 곳을 누르거나 화면을 밀면 지운다
document.addEventListener("pointerdown", (e) => e.pointerType !== "mouse" && flOn() && !e.target.closest?.(".flplot") && tipOff()); addEventListener("scroll", () => flOn() && tipOff(), { passive: true });
let flWide = innerWidth, flTimer; addEventListener("resize", () => { if (innerWidth === flWide) return; flWide = innerWidth; clearTimeout(flTimer); flTimer = setTimeout(() => flOpen() ? drawFlow() : $("#hmap")?.clientWidth && drawGroups(), 150); });
