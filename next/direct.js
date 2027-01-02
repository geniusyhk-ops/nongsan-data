// 소매·중도매인 가격을 쓰는 화면 셋: 직거래 가격 계산, 품목 화면의 유통 단계별 가격, 소매·중도매 가격 표.
// 직거래 가격: 공판장에 낼 때와 같은 금액이 남는 가격부터 소매가격까지를 계산한다. 자료는 scripts/retail.py가 만든 retail.json. 입력값은 이 화면에만 있고 저장하거나 보내지 않는다.
// 계산. x = {kg 상자 무게, count 한 상자 개수, auc·who·ret 조사값, own 공판장 예상가, fee·pct 수수료(%), haul·pack·ship 상자당 비용(원), price 내 판매가격}. 비용의 null은 미입력이라 missing에 적고 0으로 계산한다
const DRCOST = { fee: "공판장 수수료", haul: "공판장 상자·운송비", pack: "직거래 상자·포장비", ship: "택배비", pct: "판매 수수료" };
function directCalc(x) {
  const missing = Object.keys(DRCOST).filter((k) => x[k] == null), v = (k) => x[k] ?? 0, box = (r) => (!r ? null : r.u === "kg" ? r.p * x.kg : x.count ? r.p * x.count : null);
  const gross = x.own ?? x.auc.p * x.kg, net = gross * (1 - v("fee") / 100) - v("haul"), keep = 1 - v("pct") / 100, least = Math.max(0, Math.ceil((net + v("pack") + v("ship")) / keep / 100) * 100), who = box(x.who), ret = box(x.ret);
  const start = ret > least ? Math.round((least + ret) / 2 / 100) * 100 : least, price = x.price ?? start, left = price * keep - v("pack") - v("ship");
  return { missing, gross, net, least, who, ret, price, left, gain: left - net };
}
let drData = null, drWait = null, drOf = ""; const dr = {};
const drFile = () => (drWait ||= Source.file("retail.json").then((o) => (drData = o.rows), () => (drWait = null)));
const gradeOf = (r) => { const g = [...new Set([r.who?.g, r.ret.g].filter(Boolean))].map((x) => `'${esc(x)}'`).join("·") || "'상품'"; return g + (/과'/.test(g) ? " 크기" : " 등급"); };
const drURL = (p) => "?view=direct" + (p ? "&p=" + p : "");
const drRow = () => drData.find((r) => r.id === S.p) || drData.find((r) => mem.last && r.id.startsWith(mem.last.item + "-")) || drData.find((r) => r.id === "08-04-13") || drData[0];
const drNum = (k, max = Infinity) => { const n = toNum(dr[k] ?? ""); return n === null ? null : n >= 0 && n <= max ? n : NaN; };          // 빈칸은 null, 잘못 적은 값은 NaN
const drField = (k, label, unit, hint = "") => `<label>${label}<span class="drin"><input data-dr="${k}" inputmode="decimal" autocomplete="off" value="${esc(dr[k] ?? "")}" placeholder="${hint}"><i>${unit}</i></span></label>`;
async function drawDirect() {
  const who = S; meta("직거래 가격 계산", "공판장 경매가격, 중도매인 판매가격, 소매가격을 한 상자 기준으로 비교하여 농산물 직거래 판매가격을 계산합니다.", drURL(), false);
  if (!drData) { $("#page").innerHTML = '<section><h1>직거래 가격 계산</h1><p class="wait">가격 자료를 불러오는 중입니다…</p></section>'; await drFile(); if (S !== who) return; }
  if (!drData?.length) return void ($("#page").innerHTML = `<section><h1>직거래 가격 계산</h1><div class="empty"><p>소매가격 자료를 불러오지 못했습니다.</p>${btn("다시 불러오기", "again", "", "main")}</div></section>`);
  const r = drRow(), g = [...new Set(drData.map((x) => x.g))]; if (drOf !== r.id) { drOf = r.id; Object.assign(dr, { kg: String(r.box), count: "", own: "", price: "" }); }          // 비용은 품목을 바꿔도 이어진다
  $("#page").innerHTML = `<section id="direct"><h1>직거래 가격 계산</h1><div class="drgrid"><div>
    <div class="drform"><label class="wide">품목<select data-dr="p">${g.map((k) => `<optgroup label="${esc(KINDS[k])}">${opt(drData.filter((x) => x.g === k).map((x) => [x.id, x.name]), r.id)}</optgroup>`).join("")}</select></label>
      ${drField("kg", "한 상자 무게", "kg")}${r.ret.u === "kg" ? "" : drField("count", `한 상자 ${r.ret.u === "포기" ? "포기 수" : "개수"}`, r.ret.u)}</div>
    <h2>공판장에 낼 때 <small>한 상자</small></h2><div class="drform">${drField("own", "예상 낙찰가격", "원")}${drField("fee", "수수료", "%")}${drField("haul", "상자·운송비", "원")}</div>
    <h2>직거래할 때 <small>한 상자</small></h2><div class="drform">${drField("pack", "상자·포장비", "원")}${drField("ship", "택배비", "원")}${drField("pct", "판매 수수료", "%")}</div></div>
    <div id="drout" aria-live="polite"></div></div>
    <p class="note">공판장 평균은 ${md(r.auc.from)}~${md(r.auc.to)} ${r.auc.n}거래일의 전국 경매 평균으로 모든 등급이 섞여 있습니다. 소매가격은 ${md(r.ret.d)}${r.who ? `, 중도매인 판매가격은 ${md(r.who.d)}` : ""} 조사값이며 ${gradeOf(r)} 기준입니다. 품질에 따라 실제 가격은 다를 수 있습니다.</p></section>`; drawDirectOut();
}
function drawDirectOut() {
  const el = $("#drout"); if (!el) return; const r = drRow(), x = { auc: r.auc, who: r.who, ret: r.ret, kg: drNum("kg", 1000), count: drNum("count", 10000), own: drNum("own"), fee: drNum("fee", 100), haul: drNum("haul"), pack: drNum("pack"), ship: drNum("ship"), pct: drNum("pct", 90), price: drNum("price") };
  document.querySelectorAll("#direct [data-dr]").forEach((i) => i.toggleAttribute("aria-invalid", Number.isNaN(x[i.dataset.dr]) || (i.dataset.dr === "kg" && !x.kg)));
  const was = document.activeElement?.dataset?.dr === "price", at = was && document.activeElement.selectionStart;
  if (!x.kg || Object.values(x).some(Number.isNaN)) return void (el.innerHTML = '<p class="alert" role="alert">표시된 칸에 올바른 숫자를 입력해 주세요.</p>');
  const c = directCalc(x), own = document.querySelector('#direct [data-dr="own"]'); own.placeholder = n0(r.auc.p * x.kg);
  const over = c.ret != null && c.ret <= c.least, top = Math.max(c.gross, c.least, c.price, c.who || 0, c.ret || 0), bar = (t, v, cls = "") => `<div class="${cls}"><dt>${t}<dd><i style="width:${((v / top) * 100).toFixed(1)}%"></i><b>${won(v)}</b></div>`;
  el.innerHTML = `<p class="sub">직거래 가격 범위(${n0(x.kg) === String(x.kg) ? n0(x.kg) : x.kg}kg 한 상자)</p><p class="drbig">${over || c.ret == null ? `${won(c.least)} 이상` : `${won(c.least)} ~ ${won(c.ret)}`}</p>
    ${over ? '<p class="alert">공판장에 낼 때만큼 남기려면 소매가격보다 비싸게 팔아야 합니다.</p>' : c.ret == null ? `<p class="alert">한 상자 ${r.ret.u === "포기" ? "포기 수" : "개수"}를 입력하면 소매가격과 비교합니다.</p>` : ""}
    <dl class="drbars">${bar(x.own == null ? "공판장 평균" : "예상 낙찰가격", c.gross)}${bar("공판장과 같은 금액이 남는 가격", c.least)}${bar("내 판매가격", c.price, "me")}${c.who ? bar("중도매인 판매가격", c.who) : ""}${c.ret ? bar("소매가격", c.ret) : ""}</dl>
    <div class="drform">${drField("price", "내 판매가격", "원", n0(c.price))}</div>
    <dl class="flkpi"><div><dt>한 상자에 남는 금액<dd><b>${c.left < 0 ? "−" : ""}${won(Math.abs(c.left))}</b></div><div><dt>공판장에 낼 때보다<dd><b>${Math.abs(c.gain) < 1 ? "차이 없음" : `${won(Math.abs(c.gain))} ${c.gain > 0 ? "많음" : "적음"}`}</b></div>${c.ret ? `<div><dt>소매가격보다<dd><b>${Math.abs(c.price / c.ret - 1) < 0.005 ? "같음" : `${Math.abs((c.price / c.ret - 1) * 100).toFixed(0)}% ${c.price < c.ret ? "낮음" : "높음"}`}</b></div>` : ""}</dl>
    ${c.missing.length ? `<p class="note">${c.missing.map((k) => DRCOST[k]).join(", ")} 미입력. 0원으로 계산한 잠정값입니다.</p>` : ""}`;
  if (was) { const i = el.querySelector('[data-dr="price"]'); i.focus({ preventScroll: true }); i.setSelectionRange(at, at); }
}
// 품목 화면의 유통 단계별 가격. 조사하는 품목에만 보이고, 자료를 못 받으면 조용히 비운다
let stWait = null; const askSteps = () => (stWait ||= drData ? Promise.resolve() : drFile().then(() => S.view === "item" && M?.item && !S.focus && drawSteps())), perUnit = (r) => (r ? `<b class="p">${won(r.p)}</b><wbr><small>/${esc(r.u)}</small>` : "—"), than = (r, k) => (r?.[k] ? arrow((r.p / r[k] - 1) * 100) : "—");
function drawSteps() {
  askSteps(); const L = (drData || []).filter((r) => r.id.startsWith(S.item + "-")); if (!L.length) return void put("#steps", "");
  const d = L[0].ret.d; put("#steps", `<div class="row"><h2>${esc(M.item.name)} 유통 단계별 가격</h2><span class="gap"></span>${goA(drURL(L[0].id), "직거래 가격 계산", "more")}${goA(rtURL(), "전체 품목 소매가격", "more")}</div>
  <table class="tight stept"><thead><tr><th>품종<th class="n">공판장 평균<th class="n">중도매인 판매가격<th class="n">소매가격</tr></thead><tbody>${L.map((r) => `<tr><td>${esc(r.name)}<td class="n">${perUnit({ p: r.auc.p, u: "kg" })}${r.auc.m ? `<br><small>한 달 전보다</small> ${than(r.auc, "m")}` : ""}${[r.who, r.ret].map((x) => `<td class="n">${perUnit(x)}${x?.m ? `<br><small>한 달 전보다</small> ${than(x, "m")}` : ""}`).join("")}</tr>`).join("")}</tbody></table>
  <p class="note">공판장은 ${md(L[0].auc.from)}~${md(L[0].auc.to)} 모든 등급의 평균, 중도매인·소매는 ${md(d)} 조사한 ${gradeOf(L[0])}입니다.</p><div id="sttrend"></div>`); drawTrend3();
}
// 경매·중도매인·소매의 주간 평균. 단위와 등급이 서로 달라 첫 주를 100으로 맞춘 움직임을 먼저 보이고, 세 값이 모두 kg당일 때만 원으로도 볼 수 있다
const tr3 = { id: "", w: 26, mode: "index" }, STW = [[13, "3개월"], [26, "6개월"], [52, "1년"]], STS = [["a", "공판장"], ["w", "중도매인"], ["r", "소매"]];
const stSet = (x) => { const [k, v] = x.split("|"); tr3[k] = k === "w" ? +v : v; drawTrend3(); $(`#sttrend [data-x="${x}"]`)?.focus({ preventScroll: true }); };
// 보는 기간의 주 목록과 계열. base는 모든 계열에 값이 있는 첫 주의 값
function trend3(t, n) {
  const all = t.r.map((_, i) => ({ d: new Date(Date.parse(t.from) + 6048e5 * i).toISOString().slice(0, 10), a: t.a[i], w: t.w[i], r: t.r[i] })).slice(-n), keys = ["a", "w", "r"].filter((k) => all.filter((x) => x[k] != null).length > 1), first = all.findIndex((x) => keys.every((k) => x[k] != null));
  return first < 0 || keys.length < 2 || keys[0] !== "a" ? null : { keys, rows: all.slice(first), base: all[first] };
}
function drawTrend3() {
  const el = $("#sttrend"); if (!el) return; const L = (drData || []).filter((r) => r.id.startsWith(S.item + "-") && r.t?.u && trend3(r.t, 52)); if (!L.length) return void (el.innerHTML = "");
  const r = L.find((x) => x.id === tr3.id) || L.find((x) => (S.cond.variety || []).includes(x.id.slice(6))) || L[0], kg = Object.values(r.t.u).every((u) => u === "kg"), mode = kg ? tr3.mode : "index", T = trend3(r.t, tr3.w) || trend3(r.t, 52), seg = (k, list, v, name) => `<span class="seg" role="group" aria-label="${name}">${list.map(([x, t]) => btn(t, "stset", `${k}|${x}`, "leg", `aria-pressed="${x === v}"`)).join("")}</span>`;
  const U = { a: "kg", ...r.t.u }, names = STS.filter(([k]) => T.keys.includes(k)), idx = (x, k) => (x[k] / T.base[k]) * 100, week = (x) => `${x.d.slice(5)}~${shift(x.d, 6).slice(5)}`;
  el.innerHTML = `<div class="row"><h3>${esc(r.name)} 가격 추이 <small>주간 평균</small></h3><span class="gap"></span>${L.length > 1 ? seg("id", L.map((x) => [x.id, esc(x.name.replace(M.item.name + " ", ""))]), r.id, "품종") : ""}${kg ? seg("mode", [["index", "움직임 비교"], ["won", "원/kg"]], mode, "표시 기준") : ""}${seg("w", STW, tr3.w, "기간")}</div>
  <p class="row stkey">${names.map(([k, t], i) => `<span><svg width="30" height="10" aria-hidden="true"><line x1="0" x2="30" y1="5" y2="5" stroke="${CCOL[STS.findIndex((s) => s[0] === k)]}" stroke-width="3" ${k === "a" ? "" : `stroke-dasharray="${DASH[k === "w" ? 0 : 1]}"`}/></svg> ${t}</span>`).join("")}</p><div id="stplot"></div>
  <p class="note">${mode === "index" ? `${week(T.base)} 평균을 100으로 놓고 비교합니다. ` : ""}등급과 조사 방법이 서로 달라 가격 차이는 유통 마진이 아닙니다.</p>
  <details><summary>주별 가격 보기</summary><div class="scroll tall" tabindex="0" role="region" aria-label="주별 가격"><table class="tight" id="stweeks"><thead><tr><th>주${names.map(([k, t]) => `<th class="n">${t}<br><small>원/${esc(U[k])}</small>`).join("")}</tr></thead><tbody>${T.rows.toReversed().filter((x) => names.some(([k]) => x[k] != null)).map((x) => `<tr><td>${week(x)}${names.map(([k]) => `<td class="n">${x[k] == null ? "—" : n0(x[k])}`).join("")}</tr>`).join("")}</tbody></table></div></details>`;
  const box = $("#stplot"), W = Math.max(280, box.clientWidth || 900), H = innerWidth < 640 ? 220 : 260, P = mode === "index" ? 44 : 64, val = (x, k) => (mode === "index" ? idx(x, k) : x[k]), nums = T.rows.flatMap((x) => T.keys.filter((k) => x[k] != null).map((k) => val(x, k))), raw = (Math.max(...nums) - Math.min(...nums)) / 4 || 1, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((x) => x * mag).find((x) => x >= raw), lo = Math.floor(Math.min(...nums) / step) * step, hi = Math.ceil(Math.max(...nums) / step) * step, N1 = T.rows.length, X = (i) => P + 8 + (i / (N1 - 1 || 1)) * (W - P - 20), Y = (v) => 10 + ((hi - v) / (hi - lo || 1)) * (H - 20), g = [];
  for (let v = lo; v <= hi + step / 9; v += step) g.push(`<line x1="${P}" x2="${W}" y1="${Y(v)}" y2="${Y(v)}" stroke="${mode === "index" && Math.abs(v - 100) < step / 9 ? "#8b9a94" : "#e1e7e4"}"/><text x="${P - 8}" y="${Y(v) + 5}" text-anchor="end">${n0(v)}</text>`);
  for (const k of T.keys) { const c = CCOL["awr".indexOf(k)], run = [[]]; T.rows.forEach((x, i) => (x[k] == null ? run.at(-1).length && run.push([]) : run.at(-1).push([X(i), Y(val(x, k))]))); for (const p of run) g.push(p.length === 1 ? `<circle cx="${p[0][0].toFixed(1)}" cy="${p[0][1].toFixed(1)}" r="3" fill="${c}"/>` : `<polyline points="${p.map((q) => q.map((z) => z.toFixed(1)).join(",")).join(" ")}" fill="none" stroke="${c}" stroke-width="2.2" ${k === "a" ? "" : `stroke-dasharray="${DASH[k === "w" ? 0 : 1]}"`}/>`); }
  const every = Math.ceil(N1 / ((W - P) / 90)); T.rows.forEach((x, i) => (N1 - 1 - i) % every === 0 && X(i) > P + 24 && g.push(`<text x="${Math.min(X(i), W - 24)}" y="${H + 14}" text-anchor="middle">${x.d.slice(5)}</text>`));
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H + 22}" height="${H + 22}" role="img" aria-label="${esc(r.name)} ${names.map((x) => x[1]).join("·")} 주간 흐름. 숫자는 아래 주별 가격에 있습니다">${g.join("")}<line id="stcross" y1="8" y2="${H}" stroke="#18231f" visibility="hidden"/></svg>`;
  const svg = box.firstChild; if (!svg?.getBoundingClientRect) return; const cross = (v, i) => { const c = $("#stcross"); c?.setAttribute("visibility", v); if (i != null) { c.setAttribute("x1", X(i)); c.setAttribute("x2", X(i)); } };
  svg.onpointermove = (e) => { const b = svg.getBoundingClientRect(), i = Math.max(0, Math.min(N1 - 1, Math.round(((((e.clientX - b.left) / b.width) * W - P - 8) / (W - P - 20)) * (N1 - 1)))), x = T.rows[i]; cross("visible", i); tip(e, `<b>${week(x)}</b><table>${names.map(([k, t]) => `<tr><td>${t}<td>${x[k] == null ? "조사 없음" : `${won(x[k])}/${esc(U[k])}${i ? ` · 첫 주보다 ${signed(idx(x, k) - 100, (y) => y.toFixed(0))}%` : ""}`}</tr>`).join("")}</table>`); }; svg.onpointerleave = () => { tipOff(); cross("hidden"); };
}
// 소매·중도매인 판매가격 표
let rtQ = "", rtG = "";
const rtURL = (side) => "?view=retail" + (side === "who" ? "&side=who" : ""), rtSort = { k: "", d: 1 }, RTV = { name: (r) => r.name, p: (r) => r.x.p, m: (r) => (r.x.m ? r.x.p / r.x.m : null), y: (r) => (r.x.y ? r.x.p / r.x.y : null) };
async function drawRetail() {
  const who = S, side = S.side, name = side === "who" ? "중도매인 판매가격" : "소매가격"; meta(`농산물 ${name}`, `농산물 품목별 ${name}과 한 달 전·1년 전 비교, 공판장 경매 평균.`, rtURL(side), false);
  const head = `<section id="retail">${subTabs("retail")}<h1>${name}</h1>`; if (!drData) { $("#page").innerHTML = `${head}<p class="wait">가격 자료를 불러오는 중입니다…</p></section>`; await drFile(); if (S !== who) return; }
  if (!drData?.length) return void ($("#page").innerHTML = `${head}<div class="empty"><p>가격 자료를 불러오지 못했습니다.</p>${btn("다시 불러오기", "again", "", "main")}</div></section>`);
  const all = drData.filter((r) => r[side]), g = [...new Set(all.map((r) => r.g))], q = Core.bare(rtQ), cho = /^[ㄱ-ㅎ]+$/.test(q); if (!g.includes(rtG)) rtG = "";
  const L = all.filter((r) => (!rtG || r.g === rtG) && (cho ? Calc.chosung(r.name) : Core.bare(r.name)).includes(q)).map((r) => ({ ...r, x: r[side] })), f = RTV[rtSort.k], day = all.map((r) => r[side].d).sort().at(-1); if (f) L.sort((a, b) => { const x = f(a), y = f(b); return x == null || y == null ? (x == null) - (y == null) : rtSort.d * (typeof x === "string" ? x.localeCompare(y, "ko") : x - y); });
  const th = (k, t, n = "n") => `<th class="${n}" ${rtSort.k === k ? `aria-sort="${rtSort.d < 0 ? "descending" : "ascending"}"` : ""}>${btn(t + (rtSort.k === k ? (rtSort.d < 0 ? " ▼" : " ▲") : ""), "rtsort", k, "th")}`;
  const had = document.activeElement?.id === "rtq" && document.activeElement.selectionStart;
  $("#page").innerHTML = `${head}<div class="row"><span class="seg" role="group" aria-label="가격 종류">${[["ret", "소매가격"], ["who", "중도매인 판매가격"]].map(([k, t]) => btn(t, "rtside", k, "leg", `aria-pressed="${k === side}"`)).join("")}</span><span class="gap"></span>${btn("CSV 저장", "rtcsv")}</div><div class="row rtfind"><input type="search" id="rtq" placeholder="품목·품종 찾기" aria-label="품목·품종 찾기" value="${esc(rtQ)}"><span class="sub">${md(day)} 조사 · '상품' 등급(감귤·포도는 크기)</span></div>
  <div class="row chips cats" role="group" aria-label="분류">${["", ...g].map((k) => btn(k ? KINDS[k] : "전체", "rtgroup", k, "", `aria-pressed="${k === rtG}"`)).join("")}</div>
  <table class="tight stept" id="rtt"><thead><tr>${th("name", "품목", "")}${th("p", "가격")}${th("m", "한 달 전 대비")}${th("y", "1년 전 대비")}<th class="n">공판장 평균</tr></thead><tbody>${L.map((r) => `<tr><td>${itemLink(r.id.slice(0, 5), `<b>${esc(r.name)}</b>`)}${r.x.d === day ? "" : ` <small>${md(r.x.d)}</small>`}<td class="n">${perUnit(r.x)}<td class="n">${than(r.x, "m")}<td class="n">${than(r.x, "y")}<td class="n">${perUnit({ p: r.auc.p, u: "kg" })}</tr>`).join("") || `<tr><td colspan="5">'${esc(rtQ)}'에 맞는 품목이 없습니다. 소매가격은 조사하는 ${all.length}개 품목만 제공합니다.</tr>`}</tbody></table>
  <p class="note">공판장 평균은 최근 7거래일 전국 경매의 모든 등급 평균입니다.</p></section>`;
  if (had !== false && had != null) { const i = $("#rtq"); i.focus({ preventScroll: true }); i.setSelectionRange(had, had); }
}
for (const t of ["input", "compositionend"]) globalThis.document?.addEventListener(t, (e) => { if (e.target.id === "rtq") { rtQ = e.target.value; if (!e.isComposing) drawRetail(); } });
function retailCSV() {
  const pct = (r, k) => (r?.[k] ? +((r.p / r[k] - 1) * 100).toFixed(1) : ""), H = (t) => [`${t}(원)`, `${t} 단위`, `${t} 조사일`, `${t} 한 달 전 대비(%)`, `${t} 1년 전 대비(%)`], C = (r) => [r?.p ?? "", r?.u ?? "", r?.d ?? "", pct(r, "m"), pct(r, "y")];
  download(`소매_중도매인_판매가격_${drData[0].ret.d}`, Calc.csv([["품목", "공판장 평균(원/kg)", ...H("중도매인 판매가격"), ...H("소매가격"), "데이터 출처"], ...drData.map((r) => [r.name, r.auc.p, ...C(r.who), ...C(r.ret), "한국농수산식품유통공사 최근일자 도·소매가격정보, 전국 공영도매시장 경매원천정보"])]), "text/csv;charset=utf-8"); toast(`CSV ${drData.length}행을 저장했습니다`);
}
function drInput(t) { const k = t.dataset.dr; if (k === "p") return go({ p: t.value }, "replace").then(() => $('#direct [data-dr="p"]')?.focus({ preventScroll: true })); dr[k] = t.value; drawDirectOut(); }
if (typeof module !== "undefined") module.exports = { directCalc, trend3 };
