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
    <p class="note">공판장 평균은 ${md(r.auc.from)}~${md(r.auc.to)} ${r.auc.n}거래일의 전국 경매 평균으로 모든 등급이 섞여 있습니다. 소매가격은 ${md(r.ret.d)}${r.who ? `, 중도매인 판매가격은 ${md(r.who.d)}` : ""} 조사값이며 '상품' 등급 기준입니다. 품질에 따라 실제 가격은 다를 수 있습니다.</p></section>`; drawDirectOut();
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
let stWait = null; const askSteps = () => (stWait ||= drData ? Promise.resolve() : drFile().then(() => S.view === "item" && M?.item && !S.focus && drawSteps())), perUnit = (r) => (r ? `<b class="p">${won(r.p)}</b><wbr><small>/${r.u}</small>` : "—"), than = (r, k) => (r?.[k] ? arrow((r.p / r[k] - 1) * 100) : "—");
function drawSteps() {
  askSteps(); const L = (drData || []).filter((r) => r.id.startsWith(S.item + "-")); if (!L.length) return void put("#steps", "");
  const d = L[0].ret.d; put("#steps", `<div class="row"><h2>${esc(M.item.name)} 유통 단계별 가격</h2><span class="gap"></span>${goA(drURL(L[0].id), "직거래 가격 계산", "more")}${goA(rtURL(), "전체 품목 소매가격", "more")}</div>
  <table class="tight stept"><thead><tr><th>품종<th class="n">공판장 평균<th class="n">중도매인 판매가격<th class="n">소매가격</tr></thead><tbody>${L.map((r) => `<tr><td>${esc(r.name)}<td class="n">${perUnit({ p: r.auc.p, u: "kg" })}${[r.who, r.ret].map((x) => `<td class="n">${perUnit(x)}${x?.m ? `<br><small>한 달 전보다</small> ${than(x, "m")}` : ""}`).join("")}</tr>`).join("")}</tbody></table>
  <p class="note">공판장은 ${md(L[0].auc.from)}~${md(L[0].auc.to)} 모든 등급의 평균, 중도매인·소매는 ${md(d)} 조사한 '상품' 등급입니다.</p>`);
}
// 소매·중도매인 판매가격 표
const rtURL = (side) => "?view=retail" + (side === "who" ? "&side=who" : ""), rtSort = { k: "", d: 1 }, RTV = { name: (r) => r.name, p: (r) => r.x.p, m: (r) => (r.x.m ? r.x.p / r.x.m : null), y: (r) => (r.x.y ? r.x.p / r.x.y : null) };
async function drawRetail() {
  const who = S, side = S.side, name = side === "who" ? "중도매인 판매가격" : "소매가격"; meta(`농산물 ${name}`, `농산물 품목별 ${name}과 한 달 전·1년 전 비교, 공판장 경매 평균.`, rtURL(side), false);
  const head = `<section id="retail">${subTabs("retail")}<h1>${name}</h1>`; if (!drData) { $("#page").innerHTML = `${head}<p class="wait">가격 자료를 불러오는 중입니다…</p></section>`; await drFile(); if (S !== who) return; }
  if (!drData?.length) return void ($("#page").innerHTML = `${head}<div class="empty"><p>가격 자료를 불러오지 못했습니다.</p>${btn("다시 불러오기", "again", "", "main")}</div></section>`);
  const L = drData.filter((r) => r[side]).map((r) => ({ ...r, x: r[side] })), f = RTV[rtSort.k], day = L.map((r) => r.x.d).sort().at(-1); if (f) L.sort((a, b) => { const x = f(a), y = f(b); return x == null || y == null ? (x == null) - (y == null) : rtSort.d * (typeof x === "string" ? x.localeCompare(y, "ko") : x - y); });
  const th = (k, t, n = "n") => `<th class="${n}" ${rtSort.k === k ? `aria-sort="${rtSort.d < 0 ? "descending" : "ascending"}"` : ""}>${btn(t + (rtSort.k === k ? (rtSort.d < 0 ? " ▼" : " ▲") : ""), "rtsort", k, "th")}`;
  $("#page").innerHTML = `${head}<div class="row"><span class="seg" role="group" aria-label="가격 종류">${[["ret", "소매가격"], ["who", "중도매인 판매가격"]].map(([k, t]) => btn(t, "rtside", k, "leg", `aria-pressed="${k === side}"`)).join("")}</span><span class="sub">${md(day)} 조사 · '상품' 등급</span><span class="gap"></span>${btn("CSV 저장", "rtcsv")}</div>
  <table class="tight stept" id="rtt"><thead><tr>${th("name", "품목", "")}${th("p", "가격")}${th("m", "한 달 전 대비")}${th("y", "1년 전 대비")}<th class="n">공판장 평균</tr></thead><tbody>${L.map((r) => `<tr><td>${itemLink(r.id.slice(0, 5), `<b>${esc(r.name)}</b>`)}${r.x.d === day ? "" : ` <small>${md(r.x.d)}</small>`}<td class="n">${perUnit(r.x)}<td class="n">${than(r.x, "m")}<td class="n">${than(r.x, "y")}<td class="n">${perUnit({ p: r.auc.p, u: "kg" })}</tr>`).join("")}</tbody></table>
  <p class="note">공판장 평균은 최근 7거래일 전국 경매의 모든 등급 평균입니다.</p></section>`;
}
function retailCSV() {
  const pct = (r, k) => (r?.[k] ? +((r.p / r[k] - 1) * 100).toFixed(1) : ""), H = (t) => [`${t}(원)`, `${t} 단위`, `${t} 조사일`, `${t} 한 달 전 대비(%)`, `${t} 1년 전 대비(%)`], C = (r) => [r?.p ?? "", r?.u ?? "", r?.d ?? "", pct(r, "m"), pct(r, "y")];
  download(`소매_중도매인_판매가격_${drData[0].ret.d}`, Calc.csv([["품목", "공판장 평균(원/kg)", ...H("중도매인 판매가격"), ...H("소매가격"), "데이터 출처"], ...drData.map((r) => [r.name, r.auc.p, ...C(r.who), ...C(r.ret), "한국농수산식품유통공사 최근일자 도·소매가격정보, 전국 공영도매시장 경매원천정보"])]), "text/csv;charset=utf-8"); toast(`CSV ${drData.length}행을 저장했습니다`);
}
function drInput(t) { const k = t.dataset.dr; if (k === "p") return go({ p: t.value }, "replace").then(() => $('#direct [data-dr="p"]')?.focus({ preventScroll: true })); dr[k] = t.value; drawDirectOut(); }
if (typeof module !== "undefined") module.exports = { directCalc };
