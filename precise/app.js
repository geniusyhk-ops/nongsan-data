// 정밀 시세 조회 화면. 계산은 모두 calc.js가 하고, 여기서는 자료를 불러오고 그리기만 한다.
// 내 낙찰가·출하량·비용은 메모리(mine, dests)에만 둔다. 주소·저장소·다른 서버로 보내지 않는다.
const $ = (s) => document.querySelector(s), esc = (x) => String(x ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const n0 = (x) => (x == null || !Number.isFinite(x) ? "—" : Math.round(x).toLocaleString("ko")), won = (x) => (x == null || !Number.isFinite(x) ? "—" : n0(x) + "원");
const n1 = (x) => (x == null ? "—" : x.toLocaleString("ko", { maximumFractionDigits: 1 })), signed = (x, f = n0) => (x > 0 ? "+" : x < 0 ? "−" : "") + f(Math.abs(x));
const arrow = (x, text) => (x == null || !Number.isFinite(x) ? "—" : `<span class="${x > 0 ? "up" : x < 0 ? "down" : ""}">${x > 0 ? "▲" : x < 0 ? "▼" : "변동 없음"} ${text ?? signed(x, (v) => v.toFixed(1)) + "%"}</span>`);
const shift = (d, n) => new Date(Date.parse(d) + 864e5 * n).toISOString().slice(0, 10), dow = (d) => "일월화수목금토"[new Date(d).getUTCDay()], md = (d) => `${+d.slice(5, 7)}/${+d.slice(8)}(${dow(d)})`, rate = (a, b) => (a != null && b ? (a / b - 1) * 100 : null);
const btn = (t, act, x = "", cls = "", more = "") => `<button type="button" data-act="${act}" data-x="${esc(x)}" class="${cls}" ${more}>${t}</button>`;
const opt = (list, v) => list.map(([x, t, off]) => `<option value="${esc(x)}" ${x === v ? "selected" : ""} ${off ? "disabled" : ""}>${esc(t)}</option>`).join("");
const MAIN = ["variety", "market", "corp", "wt", "grade"], MORE = ["size", "pack", "sido", "area", "unit", "trade", "ship", "kind"], TABS = { market: "시장·법인 비교", spec: "품종·규격 분석", mine: "내 낙찰가 평가", net: "실수령액 계산", fav: "관심 조건" };
const PERIODS = { last: "최신 거래일", prev: "직전 거래일", 7: "최근 7일", 30: "최근 30일", 90: "최근 90일", 365: "최근 1년", custom: "날짜 직접 지정" }, HUES = ["#c77700", "#5b5bd6", "#0a8f8f", "#a8457f"];
const KEY = "nongsan.precise.1", blank = { favs: [], recent: [], words: [], marks: [], home: null, last: null };
let ix, run, S, M, abort, mem = { ...blank }, more = false, mine = { price: "", boxes: "" }, dests = [], base = 0, chart = { on: new Set(["avg"]), mk: [], span: 0, zoom: null, table: false }, T = {}, toastT;
const tables = new Map();                              // "품목/날짜" → 계산용 표
try { mem = { ...blank, ...JSON.parse(localStorage.getItem(KEY)) }; } catch {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch { toast("브라우저에 저장하지 못했습니다. 이 창에서만 유지됩니다"); } };
function toast(t) { $("#toast").textContent = t; clearTimeout(toastT); toastT = setTimeout(() => ($("#toast").textContent = ""), 3200); }
addEventListener("storage", (e) => { if (e.key === KEY && e.newValue) { mem = { ...blank, ...JSON.parse(e.newValue) }; count(); if (S?.tab === "fav") drawTab(); } });

// ── 조건과 주소 ──
const fresh = (item, cond = {}) => ({ item, cond, period: "last", from: "", to: "", tab: S?.tab && S.tab !== "fav" ? S.tab : "market", unit: "auto", by: "corp", dim: "variety" });
function toURL(s) {
  const p = new URLSearchParams({ item: s.item });
  for (const k in Calc.DIMS) for (const v of s.cond[k] || []) p.append(k, v);
  if (s.period !== "last") p.set("period", s.period); if (s.period === "custom") { p.set("from", s.from); p.set("to", s.to); }
  for (const [k, d] of [["tab", "market"], ["by", "corp"], ["dim", "variety"]]) if (s[k] !== d) p.set(k, s[k]); if (s.unit !== "auto") p.set("per", s.unit); // unit은 '단위' 조건의 이름이다
  return "?" + p;
}
function fromURL(q) {
  const p = new URLSearchParams(q), s = fresh(p.get("item")); s.tab = "market"; if (!ix.items[s.item]) return null;
  for (const k in Calc.DIMS) { const v = p.getAll(k).slice(0, 40); if (v.length) s.cond[k] = v; }
  const one = (k, ok) => { const v = p.get(k); if (v !== null && ok(v)) s[k] = v; }, day = (v) => /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v));
  one("period", (v) => v in PERIODS); one("from", day); one("to", day); one("tab", (v) => v in TABS); if (["kg", "pack"].includes(p.get("per"))) s.unit = p.get("per"); one("by", (v) => v in BY); one("dim", (v) => v in SPECS);
  if (s.period === "custom" && !(s.from && s.to && s.from <= s.to)) s.period = "last";
  return s;
}
const same = (a, b) => toURL({ ...a, tab: "market" }) === toURL({ ...b, tab: "market" });
async function go(change, how = "push") {
  const old = S; S = { ...S, ...change }; closePop();
  if (!old || !same(old, S)) { chart.zoom = null; for (const t of Object.values(T)) { t.page = 1; t.checked.clear(); t.only = false; } }
  if (how) history[how + "State"](null, "", toURL(S));
  if (old?.item !== S.item) { chart.mk = []; chart.on = new Set(["avg"]); dests = []; await open(); } else render();
}
const setCond = (k, v) => { const c = { ...S.cond }; if (v.length) c[k] = v; else delete c[k]; if (k === "market") delete c.corp; if (k === "sido") delete c.area; return go({ cond: c }); };

// ── 자료 ──
async function load(item, days, signal) {
  await Promise.all(days.filter((d) => !tables.has(item + "/" + d)).map(async (d) => {
    const r = await fetch(`data/d/${item}/${d}.json?v=${ix.days[d].sig}`, { signal }); if (!r.ok) throw Error(d);
    tables.set(item + "/" + d, Calc.decode(await r.json(), d, ix.market_names));
  }));
}
async function open() {
  abort?.abort(); const me = (abort = new AbortController()), item = S.item, days = Object.keys(ix.items[item].days).sort().reverse();
  try {
    await load(item, days.slice(0, 2), me.signal); if (S.item === item) render(days.length > 2);
    await load(item, days.slice(2), me.signal); if (S.item === item) render();
  } catch (e) {
    if (e.name === "AbortError") return;
    if (!days.some((d) => tables.has(item + "/" + d))) { $("#sum").innerHTML = `<div class="empty"><p>자료를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.</p>${btn("다시 불러오기", "retry", "", "main")}</div>`; $("#trend").innerHTML = $("#tab").innerHTML = ""; }
    else { render(); toast("일부 날짜를 불러오지 못했습니다. 불러온 날짜만 보여 줍니다"); }
  }
}
// 빠짐없이 받은 날이 이어진 구간. 이 밖으로 나가는 '직전 거래일'이나 '며칠 평균'은 만들지 않는다
function block(d) { let a = d, b = d; while (ix.days[shift(a, -1)]) a = shift(a, -1); while (ix.days[shift(b, 1)]) b = shift(b, 1); return [a, b]; }
const within = (sel, a, b = a) => sel.filter(([t]) => t.day >= a && t.day <= b);

function model(partial) {
  const all = Object.keys(ix.items[S.item].days).sort().map((d) => tables.get(S.item + "/" + d)).filter(Boolean), sel = Calc.pick(all, S.cond), byDay = new Map(sel.map((x) => [x[0].day, Calc.stats([x])]));
  const traded = [...byDay].filter(([, s]) => s.trades).map(([d]) => d), newest = Object.keys(ix.days).sort().at(-1), latest = traded.at(-1);
  let from, to;
  if (S.period === "custom") [from, to] = [S.from, S.to]; else if (S.period === "prev") from = to = traded.filter((d) => d < latest && d >= block(latest)[0]).at(-1); else if (S.period === "last") from = to = latest; else { to = newest; from = shift(newest, 1 - S.period); }
  const inside = from ? traded.filter((d) => d >= from && d <= to) : [], day = inside.at(-1), cur = from ? within(sel, from, to) : [], m = { all, sel, byDay, traded, newest, latest, from, to, day, cur, partial, item: ix.items[S.item] };
  m.scope = from ? all.filter((t) => t.day >= from && t.day <= to) : all.filter((t) => t.day === newest);
  if (!day) return m;
  m.stat = Calc.stats(cur); m.head = byDay.get(day); m.block = block(day); m.run = traded.filter((d) => d >= m.block[0] && d <= m.block[1]);
  const packs = new Set(m.run.concat(inside).flatMap((d) => byDay.get(d).packs)); m.packOK = packs.size === 1; m.kgOK = m.stat.perKg !== null;
  m.unit = S.unit === "pack" && m.packOK ? "pack" : S.unit === "kg" && m.kgOK ? "kg" : m.packOK ? "pack" : m.kgOK ? "kg" : null;
  if (m.packOK) { const t = cur[0][0], w = [...packs][0]; m.packName = t.col.wt.names[t.col.wt.v.indexOf(w)]; m.packKg = t.kg[t.col.wt.v.indexOf(w)]; }
  m.per = m.unit === "pack" ? `${m.packName} 한 상자` : "kg당"; m.v = (s) => (s ? (m.unit === "pack" ? s.perPack : s.perKg) : null); m.sp = (s) => (m.unit === "pack" ? s?.pack : s?.kgSpread);
  m.back = (n, till = day, src = sel) => { const d = m.run.filter((x) => x <= till).slice(-n); return { n: d.length, stat: Calc.stats(src.filter(([t]) => d.includes(t.day)), true) }; };
  m.prev = m.run.filter((d) => d < day).at(-1); const ly = shift(day, -365); m.year = traded.filter((d) => Math.abs(Date.parse(d) - Date.parse(ly)) <= 3 * 864e5).sort((a, b) => Math.abs(Date.parse(a) - Date.parse(ly)) - Math.abs(Date.parse(b) - Date.parse(ly)))[0];
  m.q = Calc.quality(m.stat, ix.days, S.cond, ix.market_names, S.cond.market); m.hq = from === to ? m.q : Calc.quality(m.head, ix.days, S.cond, ix.market_names, S.cond.market);
  return m;
}
const nameOf = (k, v) => { for (const t of [...tables.entries()].filter(([x]) => x.startsWith(S.item + "/")).map((x) => x[1]).reverse()) { const i = t.col[k].v.indexOf(v); if (i >= 0) return t.col[k].names[i]; } return k === "variety" ? ix.items[S.item].vars[v] || v : v; };
const condText = (s = S, names = nameOf) => [ix.items[s.item].name, ...Object.keys(Calc.DIMS).filter((k) => s.cond[k]).map((k) => s.cond[k].map((v) => names(k, v)).join("·"))].join(" / ");
const span = (a, b) => (a === b ? `${a}(${dow(a)})` : `${a} ~ ${b}`);

// ── 그리기 ──
function render(partial = false) {
  M = model(partial); drawFilters(); drawNotice(); drawSum(); drawTrend(); drawTabs(); drawTab(); drawBasis(); count();
  const v = S.cond.variety?.length === 1 ? " " + nameOf("variety", S.cond.variety[0]) : "", mk = S.cond.market?.length === 1 ? " " + ix.market_names[S.cond.market[0]] : "", name = M.item.name + v + mk;
  document.title = `${name} 시세 ${M.day ? M.day + " " : ""}| 농산물 정밀 시세 조회`; $("meta[name=description]").content = `${name} 도매시장 경매 시세. 등급·크기·포장까지 같은 조건의 평균·중앙 가격, 거래량, 법인별 비교.`;
  const p = new URLSearchParams({ item: S.item }); for (const k of ["variety", "market"]) if (S.cond[k]?.length === 1) p.set(k, S.cond[k][0]); $("link[rel=canonical]").href = location.pathname + "?" + p;
  if (!partial && M.day) { mem.last = { ...S, tab: "market" }; mem.recent = [{ url: toURL({ ...S, tab: "market" }), text: condText(), at: M.day }, ...mem.recent.filter((r) => r.text !== condText())].slice(0, 12); save(); }
}
const count = () => { const b = $("#tabs [data-x=fav]"); if (b) b.textContent = TABS.fav + (mem.favs.length ? ` ${mem.favs.length}` : ""); };
function drawFilters() {
  const len = (Date.parse(M.newest) - Date.parse(block(M.newest)[0])) / 864e5 + 1, open = more || MORE.some((k) => S.cond[k]);
  const f = (k) => { const v = S.cond[k] || []; return btn(`${Calc.DIMS[k]} ${v.length ? `<b>${esc(nameOf(k, v[0]))}${v.length > 1 ? ` 외 ${v.length - 1}` : ""}</b>` : "전체"}`, "pop", k, "f" + (v.length ? " on" : ""), `aria-haspopup="dialog" title="${esc(v.map((x) => nameOf(k, x)).join(", "))}"`) + (v.length ? btn("×", "clear", k, "x", `aria-label="${Calc.DIMS[k]} 조건 해제"`) : ""); }, g = (k) => `<span class="fx">${f(k)}</span>`;
  $("#filters").innerHTML = `<div class="row main-f"><select data-key="period" aria-label="조회 기간">${opt(Object.entries(PERIODS).sort((a, b) => Object.keys(ORDER).indexOf(a[0]) - Object.keys(ORDER).indexOf(b[0])).map(([k, t]) => [k, +k > len ? `${t} (${len}일치만 확보)` : t, +k > len]), S.period)}</select>${S.period === "custom" ? `<input type="date" data-key="from" aria-label="시작일" value="${S.from}" max="${M.newest}"><input type="date" data-key="to" aria-label="끝일" value="${S.to}" max="${M.newest}">` : ""}${MAIN.map(g).join("")}${btn(open ? "상세 접기" : "상세 조건", "more", "", "", `aria-expanded="${open}"`)}${Object.keys(S.cond).length || S.period !== "last" ? btn("전체 초기화", "reset", "", "link") : ""}<span class="gap"></span>${btn("☆ 조건 저장", "fav")}${btn("주소 복사", "share")}</div>${open ? `<div class="row">${MORE.map(g).join("")}</div>` : ""}`;
}
const ORDER = { last: 0, prev: 1, 7: 2, 30: 3, 90: 4, 365: 5, custom: 6 };
const whyNone = (d) => { const x = ix.days[d]; if (!x) return "수집하지 않은 날짜라 거래가 있었는지 알 수 없습니다"; const mk = S.cond.market || Object.keys(ix.market_names); if (mk.some((m) => x.missing.includes(m))) return "일부 시장을 받지 못한 날입니다"; if (mk.every((m) => x.closed.includes(m))) return "시장에 거래가 없던 날입니다(휴장으로 보이지만 공식 확인은 아님)"; return "시장은 열렸지만 이 조건의 거래가 없습니다"; };
function drawNotice() {
  const p = []; if (S.period === "last" && M.day && M.day < M.newest) p.push(`${M.newest}(${dow(M.newest)}): ${whyNone(M.newest)}. 가장 가까운 거래일인 <b>${M.day}(${dow(M.day)})</b>을 보여 줍니다.`);
  $("#notice").innerHTML = p.map((x) => `<p>${x}</p>`).join("");
}
function drawEmpty() {
  const drops = Object.keys(S.cond).map((k) => [k, Calc.stats(M.scope.map((t) => [t, Calc.filter(t, S.cond, k)]), true).trades]).filter((x) => x[1]).sort((a, b) => b[1] - a[1]), c = { ...S.cond }; delete c.market; delete c.corp;
  const mk = S.cond.market ? [...Calc.options(M.scope, c, "market")].filter(([m, o]) => o.trades && !S.cond.market.includes(m)).sort((a, b) => b[1].trades - a[1].trades).slice(0, 8) : [], d = S.period === "custom" ? S.to : null, near = M.traded.filter((x) => x <= (S.to || M.newest)).at(-1) || M.traded[0];
  $("#sum").innerHTML = `<div class="empty"><h1 style="font-size:20px">${esc(condText())}</h1><p><b>거래 자료가 없습니다.</b> 0원이라는 뜻이 아닙니다.</p>${M.partial ? '<p class="sub">다른 날짜를 확인하는 중입니다…</p>' : `<p>${S.period === "custom" ? (S.from === S.to ? `${span(d, d)}: ${whyNone(d)}.` : `${span(S.from, S.to)} 사이에 이 조건의 거래가 없거나 수집하지 않은 기간입니다.`) : "확보한 기간에 이 조건의 거래가 없습니다."}</p>
  ${near && S.period !== "last" ? btn(`가까운 거래일 ${near} 보기`, "day", near, "main") : ""}${drops.length ? `<p>조건 하나를 풀면 볼 수 있는 거래</p><div class="row">${drops.map(([k, n]) => btn(`${Calc.DIMS[k]} 풀기 (${n0(n)}건)`, "clear", k)).join("")}</div>` : ""}`}${mk.length ? `<p>같은 조건으로 거래된 다른 시장</p><div class="row">${mk.map(([m, o]) => btn(`${esc(o.name)} (${n0(o.trades)}건)`, "market", m)).join("")}</div>` : ""}</div>`;
  $("#trend").innerHTML = "";
}
function drawSum() {
  if (!M.day) return drawEmpty();
  const s = M.head, sp = M.sp(s), v = M.v(s), p = M.prev && M.byDay.get(M.prev), pv = M.v(p), a7 = M.back(7), a30 = M.back(30), y = M.year && M.byDay.get(M.year), cmp = (x) => (x == null || v == null ? "—" : `${won(x)} ${arrow(rate(v, x))}`);
  const vs = (a, n) => (M.partial ? "불러오는 중" : a.n < n ? (a.n < 3 ? `자료 ${a.n}일뿐` : `<span title="${n}거래일 자료가 모자라 확보한 ${a.n}거래일로 계산">${cmp(M.v(a.stat))}</span>`) : cmp(M.v(a.stat)));
  const unitBtn = `<span class="row">${[["pack", "상자당", !M.packOK], ["kg", "kg당", !M.kgOK]].map(([k, t, off]) => btn(t, "unit", k, "leg", `aria-pressed="${M.unit === k}" ${off ? `disabled title="${k === "pack" ? "상자 무게가 섞여 상자당 값을 낼 수 없습니다. 포장 중량을 하나 선택하세요" : "kg으로 바꿀 수 없는 단위입니다"}"` : ""}`)).join("")}</span>`;
  M.say = sentences();
  $("#sum").innerHTML = `<div class="row"><h1 style="font-size:19px">${esc(condText())}</h1></div><div class="row"><span class="sub">${M.day}(${dow(M.day)}) 유효 거래 평균 · ${M.per}</span><span class="gap"></span>${unitBtn}</div>
  <div class="row" style="gap:16px;align-items:baseline;margin-top:4px"><span class="big">${won(v)}</span><span class="chg">${pv == null || v == null ? `<small>${M.partial ? "직전 거래일 확인 중" : "직전 거래일 자료 없음"}</small>` : arrow(v - pv, signed(v - pv) + "원 (" + signed(rate(v, pv), (x) => x.toFixed(1)) + "%)")}</span></div>
  <p class="sub">${pv == null ? "" : `직전 거래일 ${md(M.prev)} ${won(pv)} · `}<span class="state ${M.hq.code}">${M.hq.text}</span> ${btn("이유", "why", "", "link")}</p>
  <table class="kv"><tr><td>중앙가격<td>${won(sp?.median)}<td>거래량<td>${s.packs.length === 1 ? n0(s.qty) + "상자" : n0(s.kg) + "kg"}</tr><tr><td>최고가격<td>${won(sp?.max)}<td>거래 건수<td>${n0(s.trades)}건</tr><tr><td>최저가격<td>${won(sp?.min)}<td>거래된 곳<td>시장 ${s.count.market} · 법인 ${s.count.corp}</tr>
  <tr><td>${a7.n < 7 && !M.partial ? a7.n : 7}거래일 평균<td colspan="3">${vs(a7, 7)}</tr><tr><td>${a30.n < 30 && !M.partial ? `${a30.n}거래일 평균` : "30거래일 평균"}<td colspan="3">${vs(a30, 30)}${a30.n < 30 && !M.partial ? ' <small>30일 자료 부족</small>' : ""}</tr>
  <tr><td>전년 동기<td colspan="3">${y ? `<small>${M.year}</small> ${cmp(M.v(y))}` : '<small>전년 자료 없음</small>'}</tr></table>
  <ul id="say">${M.say.lines.map((x) => `<li>${esc(x.text)}</li>`).join("")}</ul>`;
}
// 계산 결과로만 만드는 문장. 자료가 모자라면 만들지 않는다. 원인·예측·추천은 쓰지 않는다
function sentences() {
  const s = M.head, v = M.v(s), L = [], add = (id, text, basis) => L.push({ id, text, basis }), p = M.prev && M.byDay.get(M.prev), pv = M.v(p), J = (x) => signed(x, (y) => y.toFixed(1)) + "%";
  if (v == null || M.partial) return { lines: L };
  if (s.trades < 5) add("few", `유효 거래가 ${s.trades}건뿐이라 비교 문장을 만들지 않았습니다.`, { trades: s.trades });
  else {
    const small = p && Math.min(s.trades, p.trades) < 30 ? " (거래가 적어 참고만 하세요)" : "";
    if (p && p.trades >= 5 && pv) { const r = rate(v, pv), q = rate(s.kg || s.qty, p.kg || p.qty); if (Math.abs(q) >= 0.1) add("volume", `거래량은 직전 거래일 ${md(M.prev)}보다 ${Math.abs(q).toFixed(0)}% ${q > 0 ? "늘었고" : "줄었고"}, 평균가격은 ${Math.abs(r) < 0.05 ? "거의 같습니다" : `${Math.abs(r).toFixed(1)}% ${r > 0 ? "올랐습니다" : "내렸습니다"}`}. 둘의 원인 관계는 알 수 없습니다.${small}`, { day: M.day, prev: M.prev, price: v, prevPrice: pv, pricePct: r, volumePct: q }); }
    const last = M.run.filter((d) => d <= M.day).slice(-7), vals = last.map((d) => M.v(M.byDay.get(d)));
    if (last.length === 7) { const hi = vals.every((x) => x <= v), lo = vals.every((x) => x >= v); if (hi !== lo) add("extreme", `최근 7거래일 가운데 평균가격이 가장 ${hi ? "높은" : "낮은"} 날입니다.`, { days: last, values: vals }); }
    const g = Calc.group(within(M.sel, M.day), ["market", "corp"]).map((x) => ({ x, s: Calc.stats(x.sel, true) })).filter((o) => o.s.trades >= 30 && M.v(o.s) != null).sort((a, b) => M.v(b.s) - M.v(a.s));
    if (g.length > 1) add("corp", `30건 이상 거래된 법인 ${g.length}곳 중 평균이 가장 높은 곳은 ${g[0].x.name.market} ${g[0].x.name.corp}(${won(M.v(g[0].s))})입니다.${g[0].s.mixed.some((k) => Calc.SPEC[k]) ? " 규격 구성이 달라 우열을 뜻하지 않습니다." : ""}`, { day: M.day, corps: g.length, corp: g[0].x.key, price: M.v(g[0].s) });
  }
  const mix = s.mixed.filter((k) => Calc.SPEC[k]); if (s.packs.length > 1) mix.push("wt");
  if (mix.length) add("mixed", `섞인 규격: ${mix.map((k) => Calc.DIMS[k]).join(", ")}. 조건을 더 선택하면 같은 물건끼리 비교합니다.`, { mixed: mix });
  return { item: S.item, name: M.item.name, conditions: S.cond, day: M.day, unit: M.per, source: ix.source, built: ix.built, quality: M.hq, stats: s, lines: L };
}

// ── 추이 그림: 위는 가격 선, 아래는 거래량 막대. 축을 둘로 겹치지 않는다 ──
const LINES = { med: ["중앙", "#5b5bd6", (s) => M.sp(s)?.median], max: ["최고", "#a8457f", (s) => M.sp(s)?.max], min: ["최저", "#0a8f8f", (s) => M.sp(s)?.min] };
function trendRows(every) {                          // 이동평균은 켰을 때와 CSV에서만 계산한다
  const [a, b] = M.block, from = chart.span ? [a, shift(b, 1 - chart.span)].sort()[1] : a, out = [];
  for (let d = from; d <= b; d = shift(d, 1)) { const s = M.byDay.get(d), ok = s?.trades ? s : null; out.push({ d, s: ok, avg: M.v(ok), ma7: ok && (every || chart.on.has("ma7")) && M.run.indexOf(d) >= 6 ? M.v(M.back(7, d).stat) : null, ma30: ok && chart.on.has("ma30") && M.run.indexOf(d) >= 29 ? M.v(M.back(30, d).stat) : null }); }
  return chart.zoom ? out.filter((r) => r.d >= chart.zoom[0] && r.d <= chart.zoom[1]) : out;
}
function drawTrend() {
  if (!M.day) return;
  const len = M.run.length, tog = (k, t, color, off) => btn(`<i class="key" style="background:${off ? "#b5c0bb" : color}"></i>${t}`, "line", k, "leg", `aria-pressed="${chart.on.has(k)}" ${off ? `disabled title="${off}"` : ""}`);
  const c = { ...S.cond }; delete c.market; delete c.corp; const mk = [...Calc.options(M.scope, c, "market")].filter(([m, o]) => o.trades && !chart.mk.includes(m)).sort((x, y) => y[1].trades - x[1].trades);
  $("#trend").innerHTML = `<div class="row"><h2>가격과 거래량 추이</h2><span class="sub">${M.per} · ${M.block[0].slice(5)} ~ ${M.block[1].slice(5)}</span><span class="gap"></span>${[[7, "7일"], [0, "전체"]].map(([n, t]) => btn(t, "span", n, "leg", `aria-pressed="${chart.span === n && !chart.zoom}"`)).join("")}${chart.zoom ? btn("확대 해제", "unzoom", "", "leg") : ""}${btn(chart.table ? "그림" : "표", "ctable", "", "leg")}${btn("CSV", "csv", "trend", "leg")}</div>
  <div class="row" style="margin:6px 0">${tog("avg", "평균", "#146b50")}${Object.entries(LINES).map(([k, [t, h]]) => tog(k, t, h)).join("")}${tog("band", "25~75%", "#bcd8cd")}${tog("ma7", "7일 평균", "#c77700", len < 7 && "7거래일 자료가 모자랍니다")}${tog("ma30", "30일 평균", "#8a5a00", len < 30 && `30거래일 자료가 모자랍니다 (${len}일 확보)`)}
  ${chart.mk.map((m, i) => btn(`<i class="key" style="background:${HUES[i]}"></i>${ix.market_names[m]} ×`, "mkoff", m, "leg")).join("")}${chart.mk.length < 4 && mk.length ? `<select data-key="mkadd" class="leg" aria-label="시장별 가격 선 추가">${opt([["", "+ 시장별 가격"], ...mk.map(([m, o]) => [m, o.name])], "")}</select>` : ""}</div><div id="plot"></div>`;
  plot();
}
const marketDays = () => { const c = { ...S.cond }; delete c.corp; return chart.mk.map((m) => new Map(Calc.pick(M.all, { ...c, market: [m] }).map((x) => [x[0].day, Calc.stats([x])]))); };
function plot() {
  const el = $("#plot"), R = trendRows(), mk = marketDays(), W = Math.max(320, el.clientWidth), H = innerWidth <= 1080 ? 212 : Math.max(212, Math.min(420, $("#sum").offsetHeight - 232)), V = 74, L = 66, X = (i) => L + ((i + 0.5) * (W - L - 8)) / R.length;
  if (chart.table) { el.innerHTML = `<div class="scroll" style="max-height:300px"><table class="plain"><tr><th>날짜<th>평균<th>중앙<th>최고<th>최저<th>거래량(kg)<th>건수</tr>${R.toReversed().map((r) => (r.s ? `<tr><td>${md(r.d)}<td>${won(r.avg)}<td>${won(M.sp(r.s)?.median)}<td>${won(M.sp(r.s)?.max)}<td>${won(M.sp(r.s)?.min)}<td>${n0(r.s.kg)}<td>${n0(r.s.trades)}</tr>` : `<tr><td>${md(r.d)}<td colspan="6" class="sub">${whyNone(r.d)}</tr>`)).join("")}</table></div>`; return; }
  const lines = [...(chart.on.has("avg") ? [["평균", "#146b50", (r) => r.avg, 2.5]] : []), ...Object.entries(LINES).filter(([k]) => chart.on.has(k)).map(([, [t, h, f]]) => [t, h, (r) => r.s && f(r.s), 1.8]), ...(chart.on.has("ma7") ? [["7거래일 평균", "#c77700", (r) => r.ma7, 1.8, "6 4"]] : []), ...(chart.on.has("ma30") ? [["30거래일 평균", "#8a5a00", (r) => r.ma30, 1.8, "2 4"]] : []), ...mk.map((m, i) => [ix.market_names[chart.mk[i]], HUES[i], (r) => M.v(m.get(r.d)?.trades ? m.get(r.d) : null), 2])];
  const band = chart.on.has("band") ? R.map((r) => r.s && [M.sp(r.s).q25, M.sp(r.s).q75]) : [], vals = [...lines.flatMap(([, , f]) => R.map(f)), ...band.flat()].filter((x) => x != null);
  if (!vals.length) { el.innerHTML = '<p class="empty sub">표시할 항목을 하나 이상 켜 주세요</p>'; return; }
  let lo = Math.min(...vals), hi = Math.max(...vals); const pad = (hi - lo) * 0.12 || hi * 0.1; const raw = (hi - lo + 2 * pad) / 4, mag = 10 ** Math.floor(Math.log10(raw)), st = [1, 2, 2.5, 5, 10].map((x) => x * mag).find((x) => x >= raw); lo = Math.max(0, Math.floor((lo - pad) / st) * st); hi = Math.ceil((hi + pad) / st) * st;
  const Y = (v) => 10 + ((hi - v) / (hi - lo)) * (H - 20), box = M.head.packs.length === 1 && M.unit === "pack", vol = (r) => (r.s ? (box ? r.s.qty : r.s.kg || r.s.qty) : 0), top = Math.max(...R.map(vol), 1), Q = (v) => (v / top) * (V - 18), base = H + V, bw = Math.min(34, ((W - L) / R.length) * 0.6), g = [];
  for (let v = lo; v <= hi + st / 9; v += st) g.push(`<line x1="${L}" x2="${W}" y1="${Y(v)}" y2="${Y(v)}" stroke="#e1e7e4"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end">${n0(v)}</text>`);
  R.forEach((r, i) => { if (!r.s) g.push(`<rect x="${X(i) - (W - L) / R.length / 2}" y="10" width="${(W - L - 8) / R.length}" height="${base - 10}" fill="#f0f3f2"/>`); });
  if (band.length) R.forEach((r, i) => band[i] && g.push(`<line x1="${X(i)}" x2="${X(i)}" y1="${Y(band[i][0])}" y2="${Y(band[i][1])}" stroke="#bcd8cd" stroke-width="${Math.min(14, bw)}"/>`));
  for (const [, h, f, w, dash] of lines) { const pts = R.map((r, i) => [X(i), f(r)]).filter((p) => p[1] != null).map(([x, v]) => [x, Y(v)]); g.push(`<polyline points="${pts.map((p) => p.join()).join(" ")}" fill="none" stroke="${h}" stroke-width="${w}" ${dash ? `stroke-dasharray="${dash}"` : ""}/>`); if (R.length < 45 && !dash) g.push(pts.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${w > 2 ? 4 : 3}" fill="${h}" stroke="#fff" stroke-width="1.5"/>`).join("")); }
  R.forEach((r, i) => r.s && g.push(`<rect x="${X(i) - bw / 2}" y="${base - Q(vol(r))}" width="${bw}" height="${Q(vol(r))}" rx="2" fill="${r.d === M.day ? "#146b50" : "#9fb8ae"}"/>`));
  const every = Math.ceil(R.length / ((W - L) / 74)); R.forEach((r, i) => i % every === (R.length - 1) % every && g.push(`<text x="${Math.min(X(i), W - 32)}" y="${base + 17}" text-anchor="middle" ${r.d === M.day ? 'class="v"' : ""}>${md(r.d)}</text>`));
  const li = R.findIndex((r) => r.d === M.day); if (li >= 0 && R[li].avg != null && chart.on.has("avg")) g.push(`<text class="v" x="${Math.min(X(li), W - 34)}" y="${Y(R[li].avg) + (li && R.slice(0, li).findLast((r) => r.s)?.avg > R[li].avg ? 22 : -10)}" text-anchor="middle">${n0(R[li].avg)}</text>`);
  el.innerHTML = `<svg viewBox="0 0 ${W} ${base + 24}" height="${base + 24}" role="img" aria-label="${esc(condText())} 일자별 평균가격과 거래량. 표 단추로 숫자를 볼 수 있습니다">${g.join("")}<text x="${L - 8}" y="${H + 14}" text-anchor="end">${box ? "상자" : "kg"}</text><text x="${L - 8}" y="${H + 30}" text-anchor="end">${n0(top)}</text><line x1="${L}" x2="${W}" y1="${base}" y2="${base}" stroke="#8b9a94"/><rect id="sel" y="10" height="${base - 10}" width="0" fill="#146b5022"/><line id="cross" y1="10" y2="${base}" stroke="#18231f" visibility="hidden"/></svg><p class="note">회색 칸은 거래가 없던 날이며 0원이 아닙니다. 그림을 가로로 끌면 그 기간만 크게 봅니다.</p>`;
  const svg = el.firstChild, at = (e) => { const b = svg.getBoundingClientRect(); return Math.max(0, Math.min(R.length - 1, Math.floor((((e.clientX - b.left) / b.width) * W - L) / ((W - L - 8) / R.length)))); }; let down = null;
  svg.onpointermove = (e) => {
    const i = at(e), r = R[i]; $("#cross").setAttribute("x1", X(i)); $("#cross").setAttribute("x2", X(i)); $("#cross").setAttribute("visibility", "visible");
    if (down !== null) { const [a, b] = [down, i].sort((x, y) => x - y), h = (W - L - 8) / R.length; $("#sel").setAttribute("x", L + a * h); $("#sel").setAttribute("width", (b - a + 1) * h); }
    tip(e, `<b>${r.d}(${dow(r.d)})</b>${r.s ? `<table>${lines.map(([t, , f]) => `<tr><td>${esc(t)}<td>${won(f(r))}</tr>`).join("")}${band[i] ? `<tr><td>25~75%<td>${n0(band[i][0])}~${won(band[i][1])}</tr>` : ""}<tr><td>거래량<td>${n0(vol(r))}${box ? "상자" : "kg"}</tr><tr><td>거래 건수<td>${n0(r.s.trades)}건</tr></table>` : `<br>${whyNone(r.d)}`}`);
  };
  svg.onpointerdown = (e) => { if (e.pointerType === "mouse") { down = at(e); svg.setPointerCapture(e.pointerId); } }; svg.onpointerup = (e) => { if (down === null) return; const [a, b] = [down, at(e)].sort((x, y) => x - y); down = null; if (b > a) { chart.zoom = [R[a].d, R[b].d]; tipOff(); drawTrend(); } else $("#sel").setAttribute("width", 0); };
  svg.onpointerleave = () => { tipOff(); $("#cross")?.setAttribute("visibility", "hidden"); };
}
function tip(e, html) { const t = $("#tip"); t.innerHTML = html; t.hidden = false; const w = t.offsetWidth; t.style.left = (e.clientX + w + 24 > innerWidth ? Math.max(4, e.clientX - w - 14) : e.clientX + 14) + "px"; t.style.top = Math.max(4, Math.min(e.clientY + 14, innerHeight - t.offsetHeight - 6)) + "px"; }
const tipOff = () => ($("#tip").hidden = true);

// ── 표 하나로 시장 비교·규격 분석을 모두 그린다 ──
const BY = { market: ["시장별", ["market"]], corp: ["법인별", ["market", "corp"]], full: ["법인·규격별", ["market", "corp", "variety", "wt", "grade", "size", "pack"]] };
const SPECS = { variety: "품종별", grade: "등급별", size: "크기별", wt: "포장 중량별", pack: "포장 형태별", sido: "산지 시도별", area: "산지 시군구별", dow: "요일별" };
const memo = (r, k, f) => (k in r.c ? r.c[k] : (r.c[k] = f()));
const each = (r, dim) => memo(r, "n" + dim, () => { if (r.name[dim]) return [r.name[dim]]; const o = new Set(); for (const [t, rows] of r.sel) for (const i of rows) if (t.k[i] === Calc.VALID) o.add(t.col[dim].names[t.col[dim].ix[i]]); return [...o]; }), mixText = (a) => (a.length === 1 ? a[0] : a.length ? `섞임 ${a.length}종` : "");
const qual = (r) => memo(r, "q", () => Calc.quality(r.s, ix.days, { ...S.cond, ...(r.key.corp && { corp: [r.key.corp] }) }, ix.market_names, r.key.market ? [r.key.market] : S.cond.market));
const prevOf = (r) => memo(r, "p", () => { const d = r.hist.map(([t]) => t.day).filter((x) => x < r.day && x >= M.block[0]).sort().reverse(); for (const x of d) { const s = Calc.stats(within(r.hist, x), true); if (s.trades) return { d: x, v: M.v(s) }; } return null; });
const dayStat = (r) => memo(r, "d", () => (M.from === M.to ? r.s : Calc.stats(within(r.hist, r.day), true))), avgOf = (r, n) => memo(r, "a" + n, () => { const d = M.run.filter((x) => x <= M.day).slice(-n); return d.length < n ? null : M.v(Calc.stats(r.hist.filter(([t]) => d.includes(t.day)), true)); });
const amount = (r) => (M.packOK ? r.s.qty : r.s.kg || r.s.qty);
function buildRows(dims) {
  const wd = dims[0] === "dow", hist = wd ? "일월화수목금토".split("").map((w, i) => ({ key: { dow: w }, name: { dow: w + "요일" }, id: w, sel: M.cur.filter(([t]) => new Date(t.day).getUTCDay() === i) })).filter((g) => g.sel.length) : Calc.group(M.sel, dims), out = [];
  for (const g of hist) { const sel = within(g.sel, M.from, M.to); if (!sel.length) continue; const s = Calc.stats(sel); if (!s.trades) continue; const day = sel.filter(([t, r]) => r.some((i) => t.k[i] === Calc.VALID)).map(([t]) => t.day).sort().at(-1); out.push({ ...g, hist: g.sel, sel, s, day, c: {} }); }
  const total = out.reduce((a, r) => a + amount(r), 0); out.forEach((r) => (r.share = (amount(r) / total) * 100)); return out;
}
const price = (k, t, f, off) => ({ k, t, n: 1, off, v: f, h: (r) => won(f(r)) });
const COMMON = () => [
  price("avg", M.unit === "pack" ? "평균(상자)" : "평균(kg)", (r) => M.v(r.s)), price("med", "중앙", (r) => M.sp(r.s)?.median), price("max", "최고", (r) => M.sp(r.s)?.max), price("min", "최저", (r) => M.sp(r.s)?.min),
  { k: "chg", t: "직전 대비", n: 1, v: (r) => rate(M.v(dayStat(r)), prevOf(r)?.v), h: (r, v) => (v == null ? '<span class="sub">없음</span>' : `<span title="${prevOf(r).d} ${won(prevOf(r).v)}">${arrow(v)}</span>`) },
  { k: "qty", t: M.packOK ? "거래량(상자)" : "거래량(kg)", n: 1, v: amount, h: (r) => n0(amount(r)) }, { k: "n", t: "건수", n: 1, v: (r) => r.s.trades, h: (r) => n0(r.s.trades) }, { k: "share", t: "물량 비중", n: 1, v: (r) => r.share, h: (r) => r.share.toFixed(1) + "%" },
  price("a7", "7거래일 평균", (r) => avgOf(r, 7), 1), price("a30", "30거래일 평균", (r) => avgOf(r, 30), 1), price("q25", "25백분위", (r) => M.sp(r.s)?.q25, 1), price("q75", "75백분위", (r) => M.sp(r.s)?.q75, 1), { k: "cv", t: "가격 변동성", n: 1, off: 1, v: (r) => (M.sp(r.s)?.cv ?? NaN) * 100, h: (r, v) => (Number.isFinite(v) ? v.toFixed(1) + "%" : "—") }];
const STATE = { k: "st", t: "자료 상태", v: (r) => qual(r).text, h: (r) => `<span class="state ${qual(r).code}" title="${esc(qual(r).reasons.join("\n"))}">${qual(r).text}</span>` }, dimCol = (k, off) => ({ k, t: Calc.DIMS[k] || "요일", off, v: (r) => mixText(each(r, k)), h: (r, v) => (v.startsWith("섞임") ? `<span class="sub" title="${esc(each(r, k).slice(0, 12).join(", "))}">${v}</span>` : esc(v)) });
const tableOf = (id) => T[id], table = (id, o) => (T[id] = Object.assign(T[id] || { sort: "qty", dir: -1, page: 1, size: 20, q: "", hide: null, checked: new Set(), only: false, w: {} }, o));
function visible(t) {
  const q = t.q.replace(/\s/g, ""), c = t.cols.find((x) => x.k === t.sort) || t.cols[0]; let r = t.rows.filter((x) => (!t.only || t.checked.has(x.id)) && (!q || Object.values(x.name).join("").replace(/\s/g, "").includes(q)));
  return r.map((x) => [c.v(x), x]).sort(([a], [b]) => { const na = a == null || Number.isNaN(a), nb = b == null || Number.isNaN(b); return na || nb ? na - nb : t.dir * (typeof a === "number" ? a - b : String(a).localeCompare(String(b), "ko")); }).map((x) => x[1]);
}
function drawTable(id) {
  const t = T[id], el = $("#t-" + id); el.querySelectorAll("thead [data-w]").forEach((x) => x.style.width && (t.w[x.dataset.w] = x.style.width));
  t.hide ||= new Set(t.cols.filter((c) => c.off).map((c) => c.k)); const rows = visible(t), cols = t.cols.filter((c, i) => !i || !t.hide.has(c.k)), pages = Math.max(1, Math.ceil(rows.length / t.size)); t.page = Math.min(t.page, pages);
  el.innerHTML = `<div class="scroll"><table class="grid"><thead><tr>${cols.map((c, i) => `<th class="${c.n ? "n" : ""} ${i ? "" : "pin"}" aria-sort="${t.sort === c.k ? (t.dir > 0 ? "ascending" : "descending") : "none"}"><div data-w="${c.k}" style="${t.w[c.k] ? "width:" + t.w[c.k] : ""}">${btn(c.t + (t.sort === c.k ? (t.dir > 0 ? " ▲" : " ▼") : ""), "sort", id + "|" + c.k)}</div></th>`).join("")}</tr></thead><tbody>${rows.slice((t.page - 1) * t.size, t.page * t.size).map((r) => `<tr class="${t.checked.has(r.id) ? "sel" : ""}">${cols.map((c, i) => { const v = c.v(r); return `<td class="${c.n ? "n" : ""} ${i ? "" : "pin"}">${i ? "" : `<input type="checkbox" data-check="${id}" value="${esc(r.id)}" ${t.checked.has(r.id) ? "checked" : ""} aria-label="${esc(Object.values(r.name).join(" "))} 선택"> `}${c.h ? c.h(r, v) : esc(v)}</td>`; }).join("")}</tr>`).join("") || `<tr><td colspan="${cols.length}">찾는 이름이 없습니다</td></tr>`}</tbody></table></div>
  <div class="row" style="margin-top:8px"><span class="sub">${rows.length}줄</span>${pages > 1 ? `${btn("이전", "page", id + "|-1", "", t.page < 2 ? "disabled" : "")}<span>${t.page} / ${pages}</span>${btn("다음", "page", id + "|1", "", t.page >= pages ? "disabled" : "")}` : ""}<select data-key="size" data-id="${id}" aria-label="한 쪽에 표시할 줄 수">${opt([20, 50, 100].map((n) => [String(n), n + "줄씩"]), String(t.size))}</select><span class="gap"></span>${t.checked.size ? `${btn(t.only ? "전체 보기" : `선택 ${t.checked.size}곳만 보기`, "only", id, t.only ? "on" : "")}${btn(`선택 ${t.checked.size}줄 CSV`, "csv", id + "|sel")}` : ""}${btn("열 선택", "cols", id)}${btn(`전체 ${rows.length}줄 CSV 저장`, "csv", id, "main")}</div>`;
}
function drawTabs() { $("#tabs").innerHTML = Object.entries(TABS).map(([k, t]) => `<button type="button" role="tab" data-act="tab" data-x="${k}" aria-selected="${S.tab === k}" aria-controls="tab">${t}</button>`).join(""); }
function drawTab() {
  const el = $("#tab"); if (S.tab === "fav") return drawFav(); if (!M.day) { el.innerHTML = '<p class="sub">거래가 있는 조건을 선택하면 분석이 나옵니다.</p>'; return; } ({ market: drawMarket, spec: drawSpec, mine: drawMine, net: drawNet })[S.tab](el);
}
const seg = (act, list, v) => `<span class="row" role="group">${Object.entries(list).map(([k, t]) => btn(Array.isArray(t) ? t[0] : t, act, k, "leg", `aria-pressed="${v === k}"`)).join("")}</span>`, finder = (id, ph) => `<input type="search" data-key="tq" data-id="${id}" placeholder="${ph}" aria-label="${ph}" value="${esc(T[id].q)}" style="width:170px">`;
function drawMarket(el) {
  const dims = BY[S.by][1], first = { k: "name", t: S.by === "market" ? "시장" : "시장 · 법인", v: (r) => [r.name.market, r.name.corp].filter(Boolean).join(" "), h: (r, v) => btn(esc(v), "open", JSON.stringify(r.key), "link", 'title="이 조건으로 자세히 보기"') };
  table("market", { rows: buildRows(dims), cols: [first, { k: "day", t: "거래일", v: (r) => r.day, h: (r) => md(r.day), off: M.from === M.to }, ...["variety", "wt", "grade", "size"].map((k) => dimCol(k)), dimCol("pack", S.by !== "full"), ...COMMON(), STATE] });
  el.innerHTML = `<div class="row"><h2>${span(M.from, M.to)} 비교</h2>${seg("by", BY, S.by)}${finder("market", "시장·법인 이름 찾기")}</div><div id="t-market"></div><div id="cmp"></div>`; drawTable("market"); drawCommon();
}
// 선택한 곳(없으면 거래가 많은 4곳)을 같은 규격끼리만 비교한다
function drawCommon() {
  const el = $("#cmp"), t = T.market; if (!el) return; let g = t.rows.filter((r) => t.checked.has(r.id)); const auto = g.length < 2; if (auto) { g = [...t.rows].sort((a, b) => amount(b) - amount(a)).slice(0, 4); while (g.length > 2 && S.by !== "full" && !Calc.common(g).specs) g.pop(); }
  if (S.by === "full" || g.length < 2) { el.innerHTML = `<p class="note">평균이 높다고 더 나은 출하처라는 뜻은 아닙니다. 법인별로 보면 같은 규격끼리의 비교가 함께 나옵니다.</p>`; return; }
  if (g.length > 8) { el.innerHTML = '<p class="note">같은 규격 비교는 8곳까지 선택할 수 있습니다.</p>'; return; }
  const c = Calc.common(g), k = M.unit === "pack" ? M.packKg : 1, ok = c.specs && k; M.common = ok && { g, c, k };
  el.innerHTML = `<h3>같은 규격끼리 비교 <small>${auto ? "거래가 많은 " + g.length + "곳 (표에서 두 곳 이상 체크하면 바뀝니다)" : "선택한 " + g.length + "곳"}</small></h3>${ok ? `<div class="scroll" style="max-height:none"><table class="plain"><tr><th>시장 · 법인<th>전체 거래 평균<th>같은 규격 평균<th>비교에 쓴 거래<th>비교에서 빠진 물량</tr>${g.map((r, i) => `<tr><td>${esc(Object.values(r.name).join(" "))}<td>${won(M.v(r.s))}<td><b>${won(c.rows[i].perKg * k)}</b><td>${n0(c.rows[i].trades)}건<td>${((1 - c.rows[i].covered) * 100).toFixed(1)}%</tr>`).join("")}</table></div>` : "<p>선택한 곳 모두에 있는 같은 규격이 없어 비교할 수 없습니다.</p>"}<p class="note">${ok ? `품종·중량·등급·크기·포장이 모두 같은 ${c.specs}가지 규격만 쓰고 규격별 비중을 똑같이 맞춘 값입니다. ` : ""}크기 이름이 같아도 법인마다 기준이 다를 수 있고 산지·품질 차이는 남아 있습니다. 평균이 높다고 더 나은 출하처라는 뜻은 아닙니다.</p>`;
}
function drawSpec(el) {
  const k = S.dim, rows = buildRows([k]), base = [...rows].sort((a, b) => amount(b) - amount(a))[0], name = { ...dimCol(k), v: (r) => r.name[k], h: (r, v) => (k === "dow" ? esc(v) : btn(esc(v), "open", JSON.stringify(r.key), "link")) }, few = (r) => r.s.days.length < 4;
  const mix = [...new Set(rows.flatMap((r) => r.s.mixed))].filter((x) => Calc.SPEC[x] && x !== k), days = new Set(M.cur.map(([t]) => t.day)).size;
  table("spec", { rows, cols: [name, ...COMMON().filter((c) => !(k === "dow" && c.k === "chg")), ...(k === "wt" ? [price("box", "상자당 평균", (r) => r.s.perPack)] : []), { k: "gap", t: `${base.name[k]} 대비`, n: 1, v: (r) => (r === base ? null : M.v(r.s) - M.v(base.s)), h: (r, v) => (r === base ? '<span class="sub">기준</span>' : arrow(v, signed(v) + "원")) }, { k: "cmp", t: "비교 가능", v: (r) => (k === "dow" && few(r) ? "날짜 부족" : r.s.trades < 30 ? "표본 부족" : r.s.mixed.some((x) => Calc.SPEC[x] && x !== k) || (k !== "wt" && r.s.packs.length > 1) ? "규격 섞임" : "가능") }, STATE] });
  el.innerHTML = `<div class="row"><h2>${span(M.from, M.to)} 분석</h2>${seg("dim", SPECS, k)}</div>${k === "dow" ? `<p class="${days < 20 ? "warn" : "note"}">${days}거래일로 계산했습니다. ${days < 20 ? "요일마다 4번 이상 쌓이기 전에는 요일 차이로 보지 마세요. 기간을 넓히면 더 많은 날을 봅니다." : ""}</p>` : ""}${mix.length ? `<p class="warn">섞인 규격이 있어(${mix.map((x) => Calc.DIMS[x]).join(", ")}) ${SPECS[k].slice(0, -1)} 차이만 뽑아낸 값이 아닙니다. 위에서 조건을 더 선택하면 정확해집니다.</p>` : ""}<div id="t-spec"></div><p class="note">"${esc(base.name[k])} 대비"는 물량이 가장 많은 항목과의 평균 차이입니다. 이름이 같아도 확인되지 않은 규격은 합치지 않습니다.</p>`; drawTable("spec");
}

// ── 내 낙찰가 ──
const pickers = (keys) => keys.map((k) => { const c = { ...S.cond }, o = [...Calc.options(M.scope, c, k)].filter(([v, x]) => x.trades || c[k]?.includes(v)).sort((a, b) => b[1].trades - a[1].trades), v = c[k] || []; return `<label>${Calc.DIMS[k]}<select data-key="cond" data-id="${k}">${opt([["", "전체"], ...(v.length > 1 ? [["*", `${v.length}개 선택됨`]] : []), ...o.map(([x, y]) => [x, y.name])], v.length > 1 ? "*" : v[0] || "")}</select></label>`; }).join("");
function drawMine(el) {
  el.innerHTML = `<h2>내 낙찰가 평가</h2><form class="form" data-form="mine"><label>내 낙찰단가 (한 상자, 원)<input id="price" inputmode="numeric" autocomplete="off" placeholder="예) 45,000" value="${esc(mine.price)}"></label><label>출하 상자 수 (선택)<input id="boxes" class="num" inputmode="numeric" autocomplete="off" value="${esc(mine.boxes)}"></label><label>거래일<select data-key="day">${opt(M.traded.toReversed().map((d) => [d, `${d}(${dow(d)})`]), M.from === M.to ? M.day : "").replace(/^/, M.from === M.to ? "" : '<option value="">여러 날</option>')}</select></label>${pickers([...MAIN, "size", "pack"])}</form><p class="note">조건을 바꾸면 위의 시세도 함께 바뀝니다. 입력한 가격과 상자 수는 이 창에서만 쓰고 저장하거나 보내지 않습니다.</p><div id="myout"></div>`; drawMineOut();
}
const toNum = (s) => { const t = String(s).replace(/[,\s원]/g, ""); return t === "" ? null : /^\d+(\.\d+)?$/.test(t) ? +t : NaN; };
function drawMineOut() {
  const el = $("#myout"), v = toNum(mine.price); if (!el) return; M.my = null;
  if (!M.packOK || M.stat.packs.length > 1) { el.innerHTML = '<p class="warn"><b>포장 중량을 하나 선택해 주세요.</b> 상자 무게가 다르면 한 상자 가격을 비교할 수 없습니다.</p>'; return; }
  if (v === null) { el.innerHTML = '<p class="sub">낙찰단가를 넣으면 같은 조건의 거래 가운데 어디쯤인지 바로 보여 줍니다.</p>'; return; }
  const r = Calc.position(M.cur, v); if (r.error) { el.innerHTML = `<p class="warn" role="alert">${r.error}</p>`; return; }
  const s = r.stats, a = r.byTrades, b = r.byBoxes, p2 = (x) => x.toFixed(2) + "%", bx = toNum(mine.boxes), mix = s.mixed.filter((k) => Calc.SPEC[k]); M.my = r;
  const bar = (x) => `<div class="bar" aria-hidden="true"><i class="a" style="flex:${x.below}"></i><i class="b" style="flex:${x.same}"></i><i class="c" style="flex:${x.above}"></i></div>`;
  el.innerHTML = `<div class="two"><div><p class="sub">내 낙찰가격 ${won(v)}은 평균보다</p><p class="big">${arrow(r.diff, signed(r.diff) + "원")} <small>(${signed(r.diffPct, (x) => x.toFixed(2))}%)</small></p><table class="plain" style="margin-top:8px"><tr><td>같은 조건 평균<td><b>${won(s.perPack)}</b></tr><tr><td>중앙가격<td><b>${won(s.pack.median)}</b></tr><tr><td>중앙가격 대비<td>${arrow(r.diffMedian, signed(r.diffMedian) + "원")} (${signed(r.diffMedianPct, (x) => x.toFixed(2))}%)</tr><tr><td>가운데 절반의 가격<td>${n0(s.pack.q25)} ~ ${won(s.pack.q75)}</tr><tr><td>비교 거래<td>${n0(s.trades)}건 · ${n0(s.qty)}상자</tr>${bx > 0 ? `<tr><td>내 출하 금액 (${n0(bx)}상자)<td>${won(bx * v)}</tr><tr><td>평균가였다면<td>${won(bx * s.perPack)}</tr>` : bx === null ? "" : '<tr><td colspan="2" class="warn">상자 수는 숫자로 넣어 주세요</tr>'}</table></div>
  <div><table class="plain"><tr><th>내 가격보다<th>낮은 거래<th>같은 거래<th>높은 거래</tr><tr><td>거래 건수 기준<td><b>${p2(a.below)}</b><td>${p2(a.same)}<td><b>${p2(a.above)}</b></tr><tr><td colspan="4">${bar(a)}</tr><tr><td>상자 수 기준<td><b>${p2(b.below)}</b><td>${p2(b.same)}<td><b>${p2(b.above)}</b></tr><tr><td colspan="4">${bar(b)}</tr></table><div id="hist"></div></div></div>
  <p class="note">비교 조건: ${esc(condText())} · ${span(M.from, M.to)} · <span class="state ${M.q.code}">${M.q.text}</span> ${esc(M.q.reasons.filter((x) => !x.startsWith("섞인 규격")).join(" / "))}</p>${mix.length ? `<p class="warn">섞인 규격: ${mix.map((k) => Calc.SPEC[k]).join(", ")}. 내 상자와 같은 값으로 선택하면 더 정확합니다.</p>` : ""}<p class="note">거래 건수는 농가 수가 아니므로 농가 순위로 볼 수 없습니다. 원천자료로는 어느 줄이 내 거래인지 알 수 없어 내 거래가 비교에 들어 있을 수 있습니다.</p><div class="row">${btn("평가 결과 CSV 저장", "csv", "mine", "main")}<span class="note">파일에는 입력한 가격이 들어갑니다</span></div>`;
  histogram(r);
}
function histogram(r) {
  const h = Calc.histogram(M.cur), el = $("#hist"), W = Math.max(300, el.clientWidth), H = 150, n = h.bins.length, lo = h.bins[0].from, hi = h.bins[n - 1].to, X = (v) => 6 + Math.max(0, Math.min(1, (v - lo) / (hi - lo))) * (W - 12), top = Math.max(...h.bins.map((b) => b.qty)), w = (W - 12) / n, p = r.stats.pack, x = X(r.price), side = x > W / 2 ? "end" : "start";
  el.innerHTML = `<h3 style="margin-top:10px">가격 구간별 상자 수</h3><svg viewBox="0 0 ${W} ${H + 58}" height="${H + 58}" role="img" aria-label="가격 구간별 상자 수와 내 가격 위치">${h.bins.map((b, i) => `<rect data-i="${i}" x="${6 + i * w + 1}" y="${22 + (1 - b.qty / top) * (H - 22)}" width="${Math.max(1, w - 2)}" height="${(b.qty / top) * (H - 22)}" rx="2" fill="${r.price >= b.from && r.price < b.to ? "#146b50" : "#9fb8ae"}"/>`).join("")}<line x1="6" x2="${W - 6}" y1="${H}" y2="${H}" stroke="#8b9a94"/><line x1="${X(p.q25)}" x2="${X(p.q75)}" y1="${H + 10}" y2="${H + 10}" stroke="#52635c" stroke-width="5"/><circle cx="${X(p.median)}" cy="${H + 10}" r="6" fill="#fff" stroke="#18231f" stroke-width="2"/><line x1="${x}" x2="${x}" y1="6" y2="${H}" stroke="#18231f" stroke-width="2"/><text class="v" x="${x + (side === "end" ? -7 : 7)}" y="15" text-anchor="${side}">내 가격 ${won(r.price)}${r.price < lo || r.price > hi ? " (거래 범위 밖)" : ""}</text><text x="6" y="${H + 32}">${won(lo)}</text><text x="${W - 6}" y="${H + 32}" text-anchor="end">${won(hi)}</text><text x="6" y="${H + 52}">굵은 줄: 25~75% (${n0(p.q25)}~${n0(p.q75)}) · 동그라미: 중앙 ${n0(p.median)}</text></svg>`;
  el.querySelectorAll("rect").forEach((b) => { b.onpointermove = (e) => { const v = h.bins[b.dataset.i]; tip(e, `<b>${n0(v.from)} ~ ${won(v.to)} 미만</b><br>${n0(v.qty)}상자 · ${n0(v.trades)}건`); }; b.onpointerleave = tipOff; });
}

// ── 실수령액 ──
const cost = () => ({ v: "", per: "box" }), dest = (name, price, key = "") => ({ name, price: price ? String(Math.round(price)) : "", rate: "", transport: cost(), packing: cost(), other: cost(), key });
function drawNet(el) {
  if (!M.packOK) { el.innerHTML = '<h2>출하 실수령액 비교</h2><p class="warn"><b>포장 중량을 하나 선택해 주세요.</b> 한 상자 무게가 정해져야 계산할 수 있습니다.</p>'; return; }
  if (!dests.length) { const g = Calc.group(within(M.sel, M.day), ["market", "corp"]).map((x) => ({ x, s: Calc.stats(x.sel) })).filter((o) => o.s.trades), chosen = T.market?.checked.size > 1 ? g.filter((o) => T.market.checked.has(o.x.id)) : g.sort((a, b) => b.s.qty - a.s.qty).slice(0, 2); dests = chosen.slice(0, 5).map((o) => dest(`${o.x.name.market} ${o.x.name.corp}`, o.s.perPack)); }
  if (!dests.length) dests = [dest("출하처 1", 0)]; base = Math.min(base, dests.length - 1);
  const c = (d, i, k) => `<span class="row" style="flex-wrap:nowrap;gap:4px"><input class="num" style="width:92px" inputmode="numeric" data-net="${i}|${k}" value="${esc(d[k].v)}" placeholder="미입력" aria-label="${esc(d.name)} ${Calc.COSTS[k]}"><select data-net="${i}|${k}|per" aria-label="${Calc.COSTS[k]} 기준" style="padding:0 4px">${opt([["box", "상자당"], ["total", "전체"]], d[k].per)}</select></span>`;
  el.innerHTML = `<div class="row"><h2>출하 실수령액 비교</h2><label class="sub">출하 상자 수 <input id="nb" class="num" inputmode="numeric" autocomplete="off" value="${esc(mine.boxes)}" placeholder="예) 100"></label><span class="sub">한 상자 ${esc(M.packName)}</span><span class="gap"></span>${btn("+ 출하처 추가", "destadd", "", "", dests.length > 5 ? "disabled" : "")}</div>
  <div class="scroll" style="max-height:none"><table class="grid"><thead><tr>${["출하처", "예상 낙찰단가(원)", "수수료율(%)", "운송비(원)", "포장비(원)", "기타(원)", "기준", ""].map((t, i) => `<th class="${i ? "" : "pin"}"><div style="resize:none;padding:7px 10px">${t}</div></th>`).join("")}</tr></thead><tbody>${dests.map((d, i) => `<tr><td class="pin"><input data-net="${i}|name" value="${esc(d.name)}" aria-label="출하처 이름" style="width:180px"><td><input class="num" inputmode="numeric" data-net="${i}|price" value="${esc(d.price)}" aria-label="${esc(d.name)} 예상 낙찰단가"><td><input class="num" style="width:80px" inputmode="decimal" data-net="${i}|rate" value="${esc(d.rate)}" placeholder="미입력" aria-label="${esc(d.name)} 수수료율"><td>${c(d, i, "transport")}<td>${c(d, i, "packing")}<td>${c(d, i, "other")}<td><input type="radio" name="base" data-net="${i}|base" ${base === i ? "checked" : ""} aria-label="${esc(d.name)} 기준으로 비교"><td>${dests.length > 1 ? btn("삭제", "destdel", i) : ""}</tr>`).join("")}</tbody></table></div><div id="netout"></div>
  <p class="note">예상 낙찰단가에는 ${M.day} 평균을 넣어 두었습니다. 고쳐 쓰세요. 수수료율은 시장마다 다르고 이 사이트가 공식 확인한 값이 없어 비워 두었습니다. 정산서의 율을 넣어 주세요. 수수료 = 총 판매금액 × 수수료율.</p>`; drawNetOut();
}
const netInput = (d) => ({ boxes: toNum(mine.boxes), price: toNum(d.price), rate: toNum(d.rate), kg: M.packKg, ...Object.fromEntries(Object.keys(Calc.COSTS).map((k) => [k, { v: toNum(d[k].v), per: d[k].per }])) });
function drawNetOut() {
  const el = $("#netout"); if (!el) return; const R = dests.map((d) => { const x = netInput(d); return { d, x, r: Calc.settle(x) }; }), b = R[base]; M.net = R;
  if (toNum(mine.boxes) === null) { el.innerHTML = '<p class="sub">출하 상자 수를 넣으면 계산합니다.</p>'; return; }
  const fair = (r) => r.missing.join() === b.r.missing.join(), cell = (f) => R.map(({ x, r }) => `<td>${r.error ? "—" : f(r, x)}`).join(""), row = (t, f) => `<tr><td>${t}${cell(f)}</tr>`;
  el.innerHTML = `<div class="scroll" style="max-height:none"><table class="plain"><tr><th>계산 결과${R.map(({ d }, i) => `<th>${esc(d.name)}${i === base ? " (기준)" : ""}`).join("")}</tr>${row("총 판매금액", (r) => won(r.gross))}${row("수수료", (r) => (r.missing.includes("수수료율") ? "미입력" : won(r.fee)))}${row("수수료를 제외한 비용", (r) => (r.missing.filter((k) => k !== "수수료율").length === 3 ? "미입력" : won(r.costs)))}${row("총비용", (r) => won(r.all))}${row("<b>예상 실수령액</b>", (r) => `<b style="font-size:19px">${won(r.net)}</b>`)}${row("<b>상자당 실수령액</b>", (r) => `<b>${won(r.netBox)}</b>`)}${row("kg당 실수령액", (r) => won(r.netKg))}${R.length > 1 && !b.r.error ? row("기준과의 차이", (r) => (r === b.r ? "기준" : !fair(r) ? "미입력 항목이 달라 비교 안 함" : arrow(r.net - b.r.net, signed(r.net - b.r.net) + "원"))) + row("기준만큼 받으려면 필요한 낙찰단가", (r, x) => (r === b.r || !fair(r) ? "—" : won(Calc.breakEven(x, b.r.net)))) : ""}</table></div>${R.map(({ d, r }) => (r.error ? `<p class="warn" role="alert">${esc(d.name)}: ${r.error}</p>` : r.missing.length ? `<p class="warn">${esc(d.name)}: ${r.missing.join(", ")} 미입력. 빼지 않고 계산해 실제보다 많게 나옵니다.</p>` : "")).join("")}<div class="row">${btn("계산 결과 CSV 저장", "csv", "net", "main")}</div><p class="note">평균가격으로 어림한 값이라 실제 정산과 다를 수 있습니다. 생산비가 들어 있지 않으므로 농장의 순이익이 아닙니다.</p>`;
}

// ── 관심 조건 ──
const pickS = ({ item, cond, period, from, to, unit }) => ({ item, cond, period, from, to, unit });
const snap = () => (M?.day ? { day: M.day, v: M.v(M.head), per: M.per } : null);
async function drawFav() {
  const el = $("#tab"), f = mem.favs, move = (i) => `${btn("↑", "favup", i, "leg", i ? 'aria-label="위로"' : 'disabled aria-label="위로"')}${btn("↓", "favdown", i, "leg", i < f.length - 1 ? 'aria-label="아래로"' : 'disabled aria-label="아래로"')}`;
  el.innerHTML = `<div class="row"><h2>관심 조건 ${f.length}개</h2>${btn("지금 조건 저장", "fav", "", "main")}<span class="gap"></span>${btn("설정 내보내기", "export")}<button type="button" data-act="import">설정 가져오기</button><input type="file" id="imp" accept=".json,application/json" hidden></div>${f.length ? `<div class="scroll" style="max-height:none"><table class="plain"><tr><th>조건<th>마지막에 확인한 가격<th>최신 가격<th>변화<th>순서<th></tr>${f.map((x, i) => `<tr><td>${btn(esc(x.text), "favopen", i, "link")}${mem.home === x.id ? ' <span class="state">첫 화면</span>' : ""}<td>${x.seen ? `${won(x.seen.v)}<br><small>${x.seen.day} · ${esc(x.seen.per)}</small>` : "—"}<td data-new="${i}"><small>확인 중</small><td data-chg="${i}">—<td>${move(i)}<td>${btn(mem.home === x.id ? "첫 화면 해제" : "첫 화면으로", "home", x.id)} ${btn("삭제", "favdel", i)}</tr>`).join("")}</table></div>` : "<p>아직 저장한 조건이 없습니다. 품목·품종·시장 등을 선택한 뒤 <b>☆ 이 조건 저장</b>을 누르세요. 품목만, 또는 품종만 선택해 저장해도 됩니다.</p>"}
  ${mem.marks.length ? `<p>관심 시장: ${mem.marks.map((m) => btn(`${ix.market_names[m]} ×`, "mark", m, "chip")).join(" ")}</p>` : ""}${mem.recent.length ? `<h3>최근 조회</h3><div class="row">${mem.recent.map((r, i) => btn(esc(r.text), "recent", i, "chip")).join("")}${btn("최근 조회 삭제", "norecent", "", "link")}</div>` : ""}<p class="note">관심 조건은 이 브라우저에만 저장됩니다. 방문 기록이나 쿠키를 지우면 함께 사라질 수 있으니 '설정 내보내기'로 파일을 보관해 두세요. 내 낙찰가는 저장하지 않습니다.</p>`;
  // 최신 가격: 조건마다 가장 가까운 거래일까지 하루씩 거슬러 읽는다
  await Promise.all(f.map(async (x, i) => {
    let now = null; const old = M, was = S;
    try { for (const d of Object.keys(ix.items[x.s.item]?.days || {}).sort().reverse().slice(0, 7)) { await load(x.s.item, [d]); const s = Calc.stats(Calc.pick([tables.get(x.s.item + "/" + d)], x.s.cond)); if (s.trades) { now = { day: d, v: x.seen?.per === "kg당" || s.perPack === null ? s.perKg : s.perPack, per: x.seen?.per === "kg당" || s.perPack === null ? "kg당" : "상자당" }; break; } } } catch {}
    const a = el.querySelector(`[data-new="${i}"]`), b = el.querySelector(`[data-chg="${i}"]`); if (!a || M !== old || S !== was) return;
    a.innerHTML = now ? `${won(now.v)}<br><small>${now.day}</small>` : "<small>최근 7거래일에 거래 없음</small>"; if (now && x.seen) b.innerHTML = now.day === x.seen.day ? "<small>같은 거래일</small>" : (x.seen.per === "kg당") === (now.per === "kg당") ? arrow(rate(now.v, x.seen.v)) : "<small>단위가 달라 비교 안 함</small>";
  }));
}
function addFav() { const s = pickS(S), text = condText(), id = toURL({ ...s, tab: "market", by: "corp", dim: "variety" }), at = mem.favs.findIndex((x) => x.id === id); if (at >= 0) mem.favs[at].seen = snap(); else mem.favs.push({ id, s, text, seen: snap() }); save(); count(); toast(at >= 0 ? "이미 저장한 조건입니다. 확인한 가격을 새로 적었습니다" : `저장했습니다: ${text}`); if (S.tab === "fav") drawFav(); }
// 가져온 파일은 남이 만들었을 수 있으므로 모양을 확인한 것만 받는다
function readImport(o) {
  const str = (v) => typeof v === "string" && v.length < 300, ok = (x) => x && str(x.id) && str(x.text) && x.s && ix.items[x.s.item] && x.s.cond && typeof x.s.cond === "object" && Object.entries(x.s.cond).every(([k, v]) => k in Calc.DIMS && Array.isArray(v) && v.length <= 40 && v.every(str));
  if (o?.kind !== KEY || !Array.isArray(o.favs)) return null;
  return { favs: o.favs.filter(ok).slice(0, 200).map((x) => ({ id: x.id, text: x.text, s: { ...pickS(fresh(x.s.item)), cond: x.s.cond, period: x.s.period in PERIODS && x.s.period !== "custom" ? x.s.period : "last" }, seen: x.seen && str(x.seen.day) && str(x.seen.per) && Number.isFinite(x.seen.v) ? { day: x.seen.day, v: x.seen.v, per: x.seen.per } : null })), marks: (Array.isArray(o.marks) ? o.marks : []).filter((m) => ix.market_names[m]) };
}

function drawBasis() {
  const used = M.day ? M.stat.days : [], d = M.day && ix.days[M.day], s = M.stat;
  $("#basis").innerHTML = `<details ${M.openBasis ? "open" : ""}><summary><b>자료 기준과 출처</b> · 기준 거래일 ${M.day || "없음"} · 화면 자료 갱신 ${ix.built.replace("T", " ")}${d ? ` · 전국 수집 상태 ${d.trust_text}` : ""}</summary>${d ? `<dl><dt>자료 상태<dd><span class="state ${M.q.code}">${M.q.text}</span> ${M.q.reasons.map(esc).join(" / ") || "특이 사항 없음"}</dd><dt>수집과 갱신<dd>마지막 수집 확인 ${d.collected.replace("T", " ")} · 내용이 마지막으로 바뀐 때 ${d.changed.replace("T", " ")} · ${d.settled ? "정정될 수 있는 기간(8일)이 지난 자료" : "아직 정정될 수 있음(거래일부터 8일)"}</dd><dt>계산에 쓴 거래<dd>유효 거래 ${n0(s.trades)}건 (${used.length}거래일). 제외: 취소로 추정한 거래 ${s.presumed}건, 음수(취소·정정) ${s.negative}건, 수량·단가 0 ${s.zero}건</dd><dt>가격 계산<dd>평균 = 유효 거래 금액 합 ÷ 물량 합. 음수까지 모두 더한 원천 순액 평균은 kg당 ${won(s.net.perKg)}이며 정산 규모를 볼 때만 씁니다</dd><dt>단위 환산<dd>g·kg·톤만 kg으로 바꿉니다. 상자 무게가 섞이면 상자당 값을 내지 않습니다${s.noKg ? `. 바꿀 수 없는 거래 ${s.noKg}건은 kg당 계산에서 뺐습니다` : ""}</dd><dt>확보 기간<dd>${M.block[0]} ~ ${M.block[1]} 연속${M.year ? `, 전년 비교용 ${M.year}` : ""}. 이 밖의 기간은 정밀 자료가 없습니다</dd></dl>` : ""}<dl><dt>출처<dd>${esc(ix.source)}, 공공데이터포털. 경매 한 건씩의 원천자료(katOrigin)이며, 기존 시세판이 쓰는 정산정보(katSale)와는 집계 범위가 달라 숫자를 이어 붙이지 않습니다. 160일 치 정산 시세는 <a href="../">기존 시세판</a>에서 볼 수 있습니다.</dd></dl>${M.day ? btn("계산 결과 JSON 저장", "json") : ""}</details>`;
}

// ── CSV: 화면과 같은 계산값을 숫자로 내보낸다 ──
const HEAD = ["거래일", "품목", "품종", "시장", "법인", "산지", "등급", "크기", "포장", "중량", "단위", "거래 건수", "거래량(상자)", "거래량(kg)", "거래금액(원)", "상자당 평균", "kg당 평균", "가격 기준", "중앙가격", "최고가격", "최저가격", "25백분위", "75백분위", "자료 상태", "데이터 출처"];
const statCells = (r) => { const s = r.s, sp = s.pack || s.kgSpread, wt = mixText(each(r, "wt")), u = mixText(each(r, "unit")), w = wt.startsWith("섞임") ? wt : wt.slice(0, wt.length - u.length), nm = (k) => mixText(each(r, k)); return [s.days.length > 1 ? `${s.days[0]}~${s.days.at(-1)}` : s.days[0], M.item.name, nm("variety"), nm("market"), nm("corp"), nm("area"), nm("grade"), nm("size"), nm("pack"), w === "" || Number.isNaN(+w) ? w : +w, u, s.trades, s.qty, s.kg, s.amount, s.perPack, s.perKg, s.pack ? "상자당" : "kg당", sp?.median, sp?.max, sp?.min, sp?.q25, sp?.q75, qual(r).text, ix.source]; };
function makeCSV(x) {
  const [id, part] = x.split("|"), cond = condText().replace(/\s*\/\s*/g, "_"), when = M.from === M.to ? M.day : `${M.from}_${M.to}`;
  if (id === "trend") return [`${cond}_추이_${M.block[1]}`, [["거래일", "요일", "품목", "조건", "가격 기준", "평균가격", "중앙가격", "최고가격", "최저가격", "25백분위", "75백분위", "7거래일 평균", ...chart.mk.map((m) => ix.market_names[m] + " 평균"), "거래량(상자)", "거래량(kg)", "거래 건수", "자료 상태", "데이터 출처"], ...((mk) => trendRows(true).map((r) => { const s = r.s, p = M.sp(s); return [r.d, dow(r.d), M.item.name, condText(), M.per, r.avg, p?.median, p?.max, p?.min, p?.q25, p?.q75, r.ma7, ...mk.map((m) => (m.get(r.d)?.trades ? M.v(m.get(r.d)) : null)), s?.qty, s?.kg, s?.trades, s ? Calc.quality(s, ix.days, S.cond, ix.market_names, S.cond.market).text : whyNone(r.d), ix.source]; }))(marketDays())]];
  if (id === "mine") { const r = M.my, s = r.stats; return [`${cond}_내낙찰가평가_${when}`, [["항목", "값", "단위"], ["거래일", when, ""], ["비교 조건", condText(), ""], ["내 낙찰가격", r.price, "원/상자"], ["유효 평균", s.perPack, "원/상자"], ["중앙가격", s.pack.median, "원/상자"], ["평균 대비", r.diff, "원"], ["평균 대비 비율", r.diffPct, "%"], ["중앙가격 대비", r.diffMedian, "원"], ["25백분위", s.pack.q25, "원/상자"], ["75백분위", s.pack.q75, "원/상자"], ["낮은 거래(건수)", r.byTrades.below, "%"], ["같은 거래(건수)", r.byTrades.same, "%"], ["높은 거래(건수)", r.byTrades.above, "%"], ["낮은 거래(상자)", r.byBoxes.below, "%"], ["같은 거래(상자)", r.byBoxes.same, "%"], ["높은 거래(상자)", r.byBoxes.above, "%"], ["비교 거래", s.trades, "건"], ["비교 물량", s.qty, "상자"], ["자료 상태", M.q.text + (M.q.reasons.length ? ": " + M.q.reasons.join(" / ") : ""), ""], ["주의", "거래 순위이며 농가 순위가 아님. 내 거래가 비교에 포함됐을 수 있음", ""], ["데이터 출처", ix.source, ""]]]; }
  if (id === "net") return [`${cond}_실수령액비교`, [["출하처", "상자 수", "상자 무게(kg)", "예상 낙찰단가", "수수료율(%)", "총 판매금액", "수수료", "수수료를 제외한 비용", "예상 실수령액", "상자당 실수령액", "kg당 실수령액", "기준만큼 받으려면 필요한 낙찰단가", "미입력 항목", "안내"], ...M.net.filter((o) => !o.r.error).map(({ d, x, r }) => [d.name, x.boxes, x.kg, x.price, x.rate, r.gross, r.missing.includes("수수료율") ? null : r.fee, r.costs, r.net, r.netBox, r.netKg, M.net[base].r.error || r === M.net[base].r || r.missing.join() !== M.net[base].r.missing.join() ? null : Calc.breakEven(x, M.net[base].r.net), r.missing.join(", "), "평균가격 기준 추정. 생산비 미포함"])]];
  const t = T[id], rows = part === "sel" ? t.rows.filter((r) => t.checked.has(r.id)) : visible(t), extra = t.cols.filter((c) => ["share", "chg", "a7", "a30", "cv", "gap", "cmp"].includes(c.k)), first = id === "spec" && S.dim === "dow" ? [t.cols[0]] : [];
  return [`${cond}_${id === "market" ? BY[S.by][0] : SPECS[S.dim]}_${when}`, [[...first.map((c) => c.t), ...HEAD, ...extra.map((c) => c.t + ({ share: "(%)", chg: "(%)", cv: "(%)", gap: "(원)" }[c.k] || ""))], ...rows.map((r) => [...first.map((c) => c.v(r)), ...statCells(r), ...extra.map((c) => c.v(r))])]];
}
function download(name, text, type) { const a = document.createElement("a"); a.download = name.replace(/[\\/:*?"<>|\s·]+/g, "_").slice(0, 120) + (type.includes("json") ? ".json" : ".csv"); a.href = URL.createObjectURL(new Blob([text], { type })); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }

// ── 선택하는 창 ──
let popKey = null, popFrom = null;
function closePop() { if (popKey) { $("#pop").hidden = true; popKey = null; } }
function place(at) { const p = $("#pop"), b = at.getBoundingClientRect(); p.hidden = false; p.style.top = b.bottom + scrollY + 5 + "px"; p.style.left = Math.max(8, Math.min(b.left, document.documentElement.clientWidth - p.offsetWidth - 8)) + "px"; }
function openPop(k, at) {
  if (popKey === k) return closePop(); popKey = k; popFrom = at; const o = [...Calc.options(M.scope, S.cond, k)], seen = new Set(o.map((x) => x[0])), other = new Map(); // 이 기간에는 없지만 다른 날에 있는 것
  for (const t of [...M.all].reverse()) for (const [v, x] of Calc.options([t], S.cond, k)) { if (!seen.has(v)) { seen.add(v); o.push([v, { ...x, trades: 0 }]); } if (x.trades && !other.has(v)) other.set(v, t.day); }
  const on = S.cond[k] || [], fav = (v) => k === "market" && mem.marks.includes(v); o.sort((a, b) => fav(b[0]) - fav(a[0]) || b[1].trades - a[1].trades || !!other.get(b[0]) - !!other.get(a[0]) || a[1].name.localeCompare(b[1].name, "ko"));
  $("#pop").innerHTML = `<div class="row"><b>${Calc.DIMS[k]}</b><small>여러 개 선택할 수 있습니다</small></div>${o.length > 8 ? `<input type="search" data-key="popq" placeholder="이름 찾기" aria-label="${Calc.DIMS[k]} 이름 찾기">` : ""}<div class="list">${o.map(([v, x]) => { const d = other.get(v), none = !x.trades && !d; return `<label class="${none ? "none" : ""}"><input type="checkbox" data-pop="${k}" value="${esc(v)}" ${on.includes(v) ? "checked" : ""} ${none && !on.includes(v) ? "disabled" : ""}><span>${esc(x.name)}</span><small>${x.trades ? n0(x.trades) + "건" : d ? d.slice(5) + " 거래" : "맞는 거래 없음"}</small>${k === "market" ? btn(fav(v) ? "★" : "☆", "mark", v, "star", `aria-label="${esc(x.name)} 관심 시장"`) : ""}</label>`; }).join("")}</div><div class="row">${btn("적용", "apply", k, "main")}${btn("전체로", "clear", k)}<span class="gap"></span>${btn("닫기", "close")}</div>`;
  place(at); ($("#pop input[type=search]") || $("#pop input:not(:disabled)"))?.focus();
}
function openCols(id, at) { if (popKey === "cols") return closePop(); popKey = "cols"; popFrom = at; $("#pop").innerHTML = `<b>표에 보일 열</b><div class="list">${T[id].cols.slice(1).map((c) => `<label><input type="checkbox" data-col="${id}" value="${c.k}" ${T[id].hide.has(c.k) ? "" : "checked"}><span>${c.t}</span></label>`).join("")}</div>${btn("닫기", "close")}`; place(at); }

// ── 검색 ──
let hits = [], hi = -1;
function suggest() {
  const q = $("#q").value, box = $("#hits"); hits = Calc.search(ix, q); hi = hits.length ? 0 : -1; const words = q ? [] : mem.words; if (!q) hits = words.filter((w) => ix.items[w.item]);
  const dup = {}; hits.forEach((h) => (dup[h.name + (h.vname || "")] = (dup[h.name + (h.vname || "")] || 0) + 1));
  box.innerHTML = hits.length ? (q ? "" : "<p>최근 검색</p>") + hits.map((h, i) => `<div role="option" id="h${i}" data-hit="${i}" aria-selected="${i === hi}"><b>${esc(h.vname ? `${h.name} › ${h.vname}` : h.name)}</b><small>${esc(h.cat)}${dup[h.name + (h.vname || "")] > 1 ? ` · 코드 ${h.item}` : ""}${h.vname ? "" : " · 품목 전체"}</small></div>`).join("") : q ? `<p>'${esc(q)}'에 맞는 품목이나 품종이 없습니다. 짧게 줄이거나 초성(예: ㅅㅎ)으로 찾아보세요.</p>` : "";
  box.hidden = !box.innerHTML; $("#q").setAttribute("aria-expanded", !box.hidden); mark();
}
const mark = () => { document.querySelectorAll("#hits [data-hit]").forEach((x, i) => { x.setAttribute("aria-selected", i === hi); if (i === hi) x.scrollIntoView({ block: "nearest" }); }); $("#q").setAttribute("aria-activedescendant", hi >= 0 ? "h" + hi : ""); }, hide = () => { $("#hits").hidden = true; $("#q").setAttribute("aria-expanded", false); };
function choose(h) { if (!h) return; mem.words = [h, ...mem.words.filter((w) => w.item !== h.item || w.variety !== h.variety)].slice(0, 8); save(); $("#q").value = ""; hide(); $("#q").blur(); const s = fresh(h.item, h.variety ? { variety: [h.variety] } : {}); go(s); }

// ── 누르기와 입력 ──
const ACT = {
  tab: (x) => { go({ tab: x }); if (x === "fav") $("#tabs").scrollIntoView({ block: "nearest" }); }, pop: (x, b) => openPop(x, b), close: () => { closePop(); popFrom?.isConnected && popFrom.focus(); }, retry: () => open(), more: () => { more = !(more || MORE.some((k) => S.cond[k])); drawFilters(); },
  apply: (k) => setCond(k, [...document.querySelectorAll("#pop [data-pop]:checked")].map((i) => i.value)), clear: (k) => setCond(k, []), reset: () => go({ cond: {}, period: "last" }),
  day: (d) => go({ period: "custom", from: d, to: d }), market: (m) => { const c = { ...S.cond, market: [m] }; delete c.corp; go({ cond: c }); }, unit: (x) => go({ unit: x }), by: (x) => go({ by: x }), dim: (x) => go({ dim: x }), why: () => { M.openBasis = true; drawBasis(); $("#basis").scrollIntoView({ block: "center" }); },
  open: (x) => { const c = { ...S.cond }; for (const [k, v] of Object.entries(JSON.parse(x))) c[k] = [v]; go({ cond: c }); scrollTo(0, 0); },
  line: (k) => { chart.on.has(k) ? chart.on.delete(k) : chart.on.add(k); drawTrend(); }, span: (n) => { chart.span = +n; chart.zoom = null; drawTrend(); }, unzoom: () => { chart.zoom = null; drawTrend(); }, ctable: () => { chart.table = !chart.table; drawTrend(); }, mkoff: (m) => { chart.mk = chart.mk.filter((x) => x !== m); drawTrend(); },
  sort: (x) => { const [id, k] = x.split("|"), t = T[id]; t.dir = t.sort === k ? -t.dir : t.cols.find((c) => c.k === k).n ? -1 : 1; t.sort = k; t.page = 1; drawTable(id); }, page: (x) => { const [id, d] = x.split("|"); T[id].page += +d; drawTable(id); }, only: (id) => { T[id].only = !T[id].only; T[id].page = 1; drawTable(id); }, cols: (id, b) => openCols(id, b),
  csv: (x) => { const [name, rows] = makeCSV(x); download(name, Calc.csv(rows), "text/csv;charset=utf-8"); toast(`CSV ${rows.length - 1}줄을 저장했습니다`); }, share: async () => { const u = location.origin + location.pathname + toURL(S); try { await navigator.clipboard.writeText(u); toast("주소를 복사했습니다. 내 낙찰가는 들어 있지 않습니다"); } catch { prompt("이 주소를 복사하세요", u); } },
  json: () => download(`${condText()}_분석_${M.day}`, JSON.stringify(M.say, null, 1), "application/json"), fav: addFav, favopen: (i) => { const x = mem.favs[i]; go({ ...fresh(x.s.item), ...x.s, tab: "market" }).then(() => { x.seen = snap() || x.seen; save(); }); scrollTo(0, 0); }, favdel: (i) => { const [x] = mem.favs.splice(i, 1); if (mem.home === x.id) mem.home = null; save(); count(); drawFav(); },
  favup: (i) => { const f = mem.favs; [f[i - 1], f[i]] = [f[i], f[i - 1]]; save(); drawFav(); }, favdown: (i) => ACT.favup(+i + 1), home: (id) => { mem.home = mem.home === id ? null : id; save(); drawFav(); }, recent: (i) => { const s = fromURL(mem.recent[i].url); if (s) go(s); }, norecent: () => { mem.recent = []; save(); drawFav(); },
  mark: (m, b) => { mem.marks = mem.marks.includes(m) ? mem.marks.filter((x) => x !== m) : [...mem.marks, m]; save(); if (b.classList.contains("star")) b.textContent = mem.marks.includes(m) ? "★" : "☆"; else drawFav(); }, export: () => download("농산물시세_관심설정", JSON.stringify({ kind: KEY, favs: mem.favs, marks: mem.marks }, null, 1), "application/json"), import: () => $("#imp").click(),
  destadd: () => { dests.push(dest(`출하처 ${dests.length + 1}`, 0)); drawNet($("#tab")); }, destdel: (i) => { dests.splice(i, 1); base = 0; drawNet($("#tab")); },
};
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]"), h = e.target.closest("[data-hit]"); if (h) return choose(hits[h.dataset.hit]);
  if (b) { e.preventDefault(); return ACT[b.dataset.act](b.dataset.x, b); }
  if (popKey && !e.target.closest("#pop")) closePop(); if (!e.target.closest("#find")) hide();
});
document.addEventListener("change", async (e) => {
  const t = e.target, { key: k, id } = t.dataset, v = t.value;
  if (t.dataset.check) { const c = T[t.dataset.check].checked; t.checked ? c.add(v) : c.delete(v); if (t.dataset.check === "market") { dests = []; drawCommon(); } return drawTable(t.dataset.check); }
  if (t.dataset.col) { const h = T[t.dataset.col].hide; t.checked ? h.delete(v) : h.add(v); return drawTable(t.dataset.col); }
  if (t.dataset.net) return t.type === "radio" ? netEdit(t) : undefined; if (t.id === "imp") return importFile(t);
  if (k === "period") return go(v === "custom" ? { period: v, from: M.from || M.newest, to: M.to || M.newest } : { period: v }); if ((k === "from" || k === "to") && v) return go({ [k]: v, ...(k === "from" && v > S.to && { to: v }), ...(k === "to" && v < S.from && { from: v }) });
  if (k === "mkadd" && v) { chart.mk.push(v); return drawTrend(); } if (k === "size") { T[id].size = +v; T[id].page = 1; return drawTable(id); }
  if (k === "cond" && v !== "*") return setCond(id, v ? [v] : []); if (k === "day" && v) return ACT.day(v);
});
document.addEventListener("input", (e) => {
  const t = e.target, k = t.dataset.key; if (t.id === "q") return suggest(); if (t.id === "price" || t.id === "boxes") { mine[t.id] = t.value; return drawMineOut(); } if (t.id === "nb") { mine.boxes = t.value; return drawNetOut(); }
  if (t.dataset.net && t.type !== "radio") return netEdit(t); if (k === "tq") { T[t.dataset.id].q = t.value; T[t.dataset.id].page = 1; return drawTable(t.dataset.id); }
  if (k === "popq") { const q = t.value.replace(/\s/g, ""); document.querySelectorAll("#pop label").forEach((l) => (l.hidden = !l.textContent.replace(/\s/g, "").includes(q))); }
});
function netEdit(t) { const [i, k, per] = t.dataset.net.split("|"); if (k === "base") base = +i; else if (per) dests[i][k].per = t.value; else if (k in Calc.COSTS) dests[i][k].v = t.value; else dests[i][k] = t.value; drawNetOut(); }
async function importFile(t) { let r = null; try { const f = t.files[0]; if (f && f.size < 1e6) r = readImport(JSON.parse(await f.text())); } catch {} if (!r) return toast("이 화면에서 내보낸 설정 파일이 아닙니다. 바뀐 것은 없습니다"); const have = new Set(mem.favs.map((x) => x.id)), add = r.favs.filter((x) => !have.has(x.id)); mem.favs.push(...add); mem.marks = [...new Set([...mem.marks, ...r.marks])]; save(); count(); drawFav(); toast(`${add.length}개를 가져왔습니다. 원래 있던 조건은 그대로입니다`); }
document.addEventListener("submit", (e) => { e.preventDefault(); if (e.target.id === "find") choose(hits[hi] || hits[0]); });
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { if (popKey) ACT.close(); hide(); tipOff(); }
  if (e.target.id === "q" && !e.isComposing && ["ArrowDown", "ArrowUp"].includes(e.key) && hits.length) { e.preventDefault(); hi = (hi + (e.key === "ArrowDown" ? 1 : hits.length - 1 + (hi < 0))) % hits.length; mark(); }
  if (e.target.role === "tab" && ["ArrowLeft", "ArrowRight"].includes(e.key)) { const k = Object.keys(TABS), n = k[(k.indexOf(S.tab) + (e.key === "ArrowRight" ? 1 : k.length - 1)) % k.length]; go({ tab: n }).then(() => $(`#tabs [data-x=${n}]`).focus()); }
});
$("#q").onfocus = suggest; let wide = innerWidth, rs; addEventListener("resize", () => { if (innerWidth === wide) return; wide = innerWidth; closePop(); clearTimeout(rs); rs = setTimeout(() => { if (M?.day) { plot(); if (M.my && $("#hist")) histogram(M.my); } }, 120); });
addEventListener("popstate", () => { const s = fromURL(location.search); if (s) { const { item } = S; S = { ...S, item }; go(s, ""); } });

const newestDay = () => Object.keys(ix.days).sort().at(-1), topItems = () => Object.entries(ix.items).sort((a, b) => (b[1].days[newestDay()]?.[0] || 0) - (a[1].days[newestDay()]?.[0] || 0));
fetch("data/index.json").then((r) => { if (!r.ok) throw Error(); return r.json(); }).then((d) => {
  ix = d; const home = mem.home && mem.favs.find((x) => x.id === mem.home), asked = fromURL(location.search), last = mem.last && ix.items[mem.last.item] ? mem.last : null;
  // 처음 온 사람: 주소의 조건 → 정해 둔 첫 화면 → 마지막 조건 → 최신 거래일에 거래액이 가장 큰 품목
  const s = asked || (home && { ...fresh(home.s.item), ...home.s }) || (last && { ...fresh(last.item), ...last }) || fresh(topItems()[0][0]);
  $("#hot").innerHTML = `<span class="sub">거래 많은 품목</span>${topItems().slice(0, 6).map(([i, v]) => `<a href="?item=${i}">${esc(v.name)}</a>`).join("")}`;
  if (!asked && new URLSearchParams(location.search).get("item")) toast("주소의 품목을 찾지 못해 다른 품목을 열었습니다"); go(s, "replace");
}).catch(() => { $("#sum").innerHTML = '<div class="empty"><p>시세 자료를 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.</p></div>'; });
