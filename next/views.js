// 홈·농산물 시세·랭킹·시장별·시세 분석 화면과 품목 화면 아래의 긴 기간·관련 품목.
// 등락·평균 대비·최고·연속·거래량은 scripts/build_home.py가 같은 규격끼리 비교해 만든 home.json의 값이다. 여기서는 선택하고 그리기만 한다.
const FLAT = 0.05;         // build_home.py의 FLAT, 화면의 '변동 없음'과 같다
const NICE = { 과실류: "과일", 과일과채류: "딸기·토마토·수박", 조미채소류: "고추·양파·마늘", 엽경채류: "잎·줄기채소", 과채류: "오이·호박·가지", 서류: "고구마·감자", 양채류: "파프리카·양상추", 근채류: "무·당근", 버섯류: "버섯", 산채류: "나물" };
// 순위 [이름, 값, 방향, 무엇을 비교한 값인가]
const RANKS = { up: ["가격 상승", (v) => v.same, -1, "직전 거래일과 같은 규격끼리"], down: ["가격 하락", (v) => v.same, 1, "직전 거래일과 같은 규격끼리"], swing: ["가격 변동폭", (v) => v.swing, -1, "이어진 최근 거래일의 하루 평균 등락 크기"], volup: ["거래량 증가", (v) => v.vol, -1, "두 날 모두 경매한 법인끼리"], voldn: ["거래량 감소", (v) => v.vol, 1, "두 날 모두 경매한 법인끼리"], amount: ["거래금액", (v) => v.amount, -1, "기준 거래일의 경매금액"] };
const KINDS = { farm: "농산물", fish: "수산물 등", all: "전체" }, inKind = (v, k) => k === "all" || v.fish === (k === "fish");
const itemsOf = (kind = "farm", cat = "") => Object.entries(home.items).filter(([, v]) => inKind(v, kind) && (!cat || v.cat === cat));
function ranked(key, kind = "farm", cat = "") {
  const [, f, dir] = RANKS[key], good = { up: (x) => x >= FLAT, down: (x) => x <= -FLAT, volup: (x) => x > 0, voldn: (x) => x < 0 }[key];
  return itemsOf(kind, cat).filter(([, v]) => (key === "amount" || !v.skip) && f(v) != null && (!good || good(f(v)))).sort((a, b) => dir * (f(a[1]) - f(b[1])));
}
const goA = (u, t, cls = "", more = "") => `<a href="${esc(nice(u))}" data-go="${esc(u)}" ${cls ? `class="${cls}"` : ""} ${more}>${t}</a>`;

// ── 자료가 어느 날 것이고 얼마나 온전한가 ──
const goneOf = (d) => Object.values(ix.days[d].absent).reduce((a, x) => a + x.length, 0);
function dayState(d) { const x = ix.days[d], n = goneOf(d); return x.missing.length ? [3, `시장 ${x.missing.length}곳 자료 미수집`] : n ? [2, `법인 ${n}곳 자료 미확인`] : !x.settled ? [1, "정정될 수 있음"] : [0, "누락 없음"]; }
function marketState(m, d = home.day) { const x = ix.days[d], n = (x.absent[m] || []).length; return x.missing.includes(m) ? [3, "자료 미수집"] : x.closed.includes(m) ? [0, "거래 없음"] : n ? [2, `법인 ${n}곳 미확인`] : !x.settled ? [1, "정정될 수 있음"] : [0, "이상 없음"]; }
const st = ([l, t], title = "") => `<span class="st l${l}" ${title ? `title="${esc(title)}"` : ""}>${esc(t)}</span>`;
// 기준일 뒤에 받은 날이 있으면 왜 그날이 아닌지, 오래됐으면 얼마나 됐는지 말한다. 이전 거래일 값을 오늘 값처럼 두지 않는다
function siteNotes() {
  const newest = Object.keys(ix.days).sort().at(-1), out = [], age = Math.round((Date.parse(today()) - Date.parse(home.day)) / 864e5);
  if (mixed) out.push([2, "자료를 갱신하는 중입니다.", "일부 값이 이전 자료일 수 있습니다. 잠시 뒤 다시 시도해 주세요."]);
  if (newest > home.day) out.push(ix.days[newest].missing.length ? [3, `${md(newest)} 자료가 수집되지 않았습니다.`, `그 전 거래일인 ${md(home.day)} 값을 표시합니다.`] : [1, `${md(newest)}은 거래가 없던 날입니다.`, `가장 가까운 거래일인 ${md(home.day)} 값을 표시합니다.`]);
  const w = (ix.waiting || []).filter((d) => d > home.day); if (w.length) out.push([2, `${w.map(md).join(", ")} 자료는 아직 수집이 완료되지 않았습니다.`, `${md(home.day)} 값을 표시합니다.`]);
  if (age > 3) out.push([3, `${age}일 전 자료입니다.`, `마지막으로 받은 거래일이 ${md(home.day)}입니다. 지금 시세와 다를 수 있습니다.`]);
  return out.map(([l, a, b]) => `<p class="alert l${l}"><b>${a}</b> ${b}</p>`).join("");
}
function basisLine() {
  const x = ix.days[home.day], at = (t) => `${md(t.slice(0, 10))} ${t.slice(11)}`, gone = Object.entries(x.absent).map(([m, c]) => `${ix.market_names[m]} ${c.join("·")}`);
  return `<details class="basis1"><summary><span><b>${md(home.day)} 거래</b> 기준</span><span>${home.prev ? `${md(home.prev)}과 비교` : "비교할 직전 거래일 없음"}</span><span>전국 도매시장 경매</span>${st(dayState(home.day))}<span class="more">자료 설명</span></summary><dl><dt>실제 거래일<dd>${home.day} (${dow(home.day)}). 오늘 값이나 실시간 값이 아니라 해당 거래일에 완료된 경매 결과입니다.</dd><dt>비교한 거래일<dd>${home.prev ? `${home.prev} (${dow(home.prev)}). 달력의 전날이 아니라 실제 거래가 있었던 직전 거래일입니다.` : "직전 거래일 자료가 없어 등락을 계산하지 않았습니다."}</dd><dt>수집 일시<dd>${at(x.collected)}</dd><dt>마지막 정상 갱신<dd>${at(ix.built)}</dd><dt>누락 자료<dd>${x.missing.length ? `수집되지 않은 시장: ${x.missing.map((m) => ix.market_names[m]).join(", ")}. ` : ""}${gone.length ? `평소 거래하던 법인 ${goneOf(home.day)}곳의 자료가 없습니다(휴장 또는 등록 지연 여부 미확인): ${esc(gone.join(", "))}. 거래금액과 거래량 합계는 실제보다 적을 수 있습니다.` : x.missing.length ? "" : "평소 거래하던 시장과 법인의 자료가 모두 있습니다."}</dd><dt>정정<dd>${x.settled ? "정정될 수 있는 기간(8일)이 지났습니다." : "거래일부터 8일 동안은 원천기관이 자료를 정정할 수 있습니다."}</dd><dt>범위<dd>농산물의 경매 거래만 합산합니다. 정가·수의매매, 전자거래, 수산물은 포함하지 않습니다.</dd><dt>출처<dd>${esc(ix.source)}</dd></dl></details>`;
}

// ── 메뉴와 머리 ──
function drawMenu() {
  const now = { item: "list", market: "markets" }[S?.view] || S?.view, F = mem.favs.length, age = Math.round((Date.parse(today()) - Date.parse(home.day)) / 864e5);
  $("#menu").innerHTML = [["home", "전국 시세", "./"], ["list", "품목별 시세", "?view=list"], ["markets", "시장별 시세", "?view=markets"], ["rank", "시세 순위", "?view=rank"], ["stats", "시세 분석", "?view=stats"], ["compare", "품목 비교", "?view=compare"], ["fav", `관심 품목${F ? ` ${F}` : ""}`, "?view=fav"]].map(([k, t, u]) => goA(u, t, "", k === now ? 'aria-current="page"' : "")).join("");
  $("#fresh").innerHTML = `<b>${md(home.day)} 거래 기준</b> · ${age > 0 ? `${age}일 전` : "오늘"}<br>${md(ix.built.slice(0, 10))} ${ix.built.slice(11)} 갱신 · ${dayState(home.day)[1]}`; $("#favlink").innerHTML = `★ 관심 ${F}`;
}

// ── 품목 표. 농산물 시세와 랭킹이 함께 쓴다 ──
const dash = (why) => `<span class="sub" title="${esc(why || "")}">—</span>`, cmpCell = (v, x) => (v.skip || x == null ? dash(v.skip || "비교 불가") : arrow(x)), avgOf7 = (v) => (v.trend?.avg && !v.trend.avg.skip ? v.trend.avg.pct : null);
// 열: [이름, 숫자인가, 그리기, 정렬 값]
const COL = {
  no: ["순위", 1, (i, v, k) => `<span class="sub">${k + 1}</span>`], item: ["품목", 0, (i, v) => itemLink(i, `<b>${dupName(i, v)}</b>`), (v) => v.name], cat: ["분류", 0, (i, v) => `<span class="sub">${esc(v.cat)}</span>`, (v) => v.cat],
  price: ["평균(kg당)", 1, (i, v) => `<span class="p">${won(v.price)}</span>`, (v) => v.price], same: ["직전 거래일 대비", 1, (i, v) => cmpCell(v, v.same), (v) => (v.skip ? null : v.same)], raw: ["전체 평균 등락", 1, (i, v) => (v.raw == null ? "—" : `<span class="sub">${signed(v.raw, (x) => x.toFixed(1))}%</span>`), (v) => v.raw],
  avg: ["7거래일 평균 대비", 1, (i, v) => (avgOf7(v) == null ? dash(v.trend?.avg?.skip || "앞선 거래일 자료 부족") : arrow(avgOf7(v))), avgOf7], swing: ["하루 평균 변동", 1, (i, v) => (v.swing == null ? dash("연속 비교할 거래일 부족") : `<b>${v.swing.toFixed(1)}%</b>`), (v) => v.swing],
  kg: ["거래량", 1, (i, v) => ton(v.kg), (v) => v.kg], vol: ["거래량 변화", 1, (i, v) => cmpCell(v, v.vol), (v) => (v.skip ? null : v.vol)], amount: ["거래금액", 1, (i, v) => eok(v.amount), (v) => v.amount], trades: ["거래 건수", 1, (i, v) => n0(v.trades), (v) => v.trades],
  sample: ["비교한 거래", 1, (i, v) => `<span title="직전 거래일 / 기준 거래일">${n0(v.trades_before)} / ${n0(v.trades)}건</span>`], cover: ["같은 규격 물량", 1, (i, v) => (v.cover * 100).toFixed(0) + "%"], days: ["최근 흐름", 0, (i, v) => spark(v.days)], note: ["안내", 0, (i, v) => `<small>${esc(v.skip ? "비교 제외: " + v.skip : "")}</small>`],
};
const itemTable = (L, cols, sort) => `<div class="scroll"><table class="tight"><thead><tr>${cols.map((k) => { const [t, n, , f] = COL[k], on = sort?.[0] === k; return `<th class="${n ? "n" : ""} c-${k}" ${on ? `aria-sort="${sort[1] < 0 ? "descending" : "ascending"}"` : ""}>${sort && f ? btn(t + (on ? (sort[1] < 0 ? " ▼" : " ▲") : ""), "lsort", k, "th") : t}</th>`; }).join("")}</tr></thead><tbody>${L.map(([i, v], n) => `<tr data-open="${esc(toURL(fresh(i)))}">${cols.map((k) => `<td class="${COL[k][1] ? "n" : k === "note" ? "wraps" : ""} c-${k}">${COL[k][2](i, v, n)}`).join("")}</tr>`).join("") || `<tr><td colspan="${cols.length}">해당하는 품목이 없습니다. 이날 경매가 없던 품목은 위 검색창에서 찾아 주세요.</tr>`}</tbody></table></div>`;
const catChips = (view, cat, extra = "") => `<div class="row chips cats">${goA(`?view=${view}${extra}`, "전체 분류", "", cat ? "" : 'aria-current="true"')}${[...new Set(ranked("amount").map(([, v]) => v.cat))].map((c) => goA(`?view=${view}${extra}&cat=${encodeURIComponent(c)}`, esc(c), "", c === cat ? 'aria-current="true"' : "")).join("")}</div>`;
let listQ = "";
function listRows() {
  const q = Core.bare(listQ), cho = /^[ㄱ-ㅎ]+$/.test(q), f = S.view === "list" && COL[S.sort][3], d = S.dir, by = ([, a], [, b]) => { const x = f(a), y = f(b); return x == null || y == null ? (x == null) - (y == null) : typeof x === "string" ? d * x.localeCompare(y, "ko") : d * (x - y); };
  const L = f ? itemsOf(S.kind, S.cat).sort(by) : ranked(S.sort, S.kind, S.cat); return q ? L.filter(([, v]) => (cho ? Calc.chosung(v.name) : Core.bare(v.name)).includes(q)) : L;
}
const LISTCOLS = ["item", "cat", "price", "same", "avg", "kg", "vol", "amount", "trades", "days", "note"], PRICECOLS = ["no", "item", "price", "same", "avg", "raw", "kg", "sample", "cover", "days"], VOLCOLS = ["no", "item", "vol", "kg", "price", "same", "amount", "sample", "days"];
const RANKCOLS = { up: PRICECOLS, down: PRICECOLS, volup: VOLCOLS, voldn: VOLCOLS, amount: ["no", "item", "amount", "price", "same", "avg", "kg", "vol", "trades", "days"], swing: ["no", "item", "swing", "price", "same", "avg", "kg", "sample", "cover", "days"] };
function drawListRows() { const L = listRows(), rank = S.view === "rank"; $("#ltable").innerHTML = itemTable(L, rank ? RANKCOLS[S.sort] : LISTCOLS, rank ? null : [S.sort, S.dir]) + `<p class="note" style="margin:8px 0">${L.length}개 품목${listQ ? ` · '${esc(listQ)}' 찾기` : ""}</p>`; }
const finderBox = () => `<input type="search" id="lq" placeholder="품목 이름 찾기" aria-label="품목 이름 찾기" value="${esc(listQ)}" style="width:170px"><select id="lk" aria-label="농산물·수산물">${opt(Object.entries(KINDS), S.kind)}</select>${btn("CSV 저장", "listcsv")}`;
function drawList() {
  const rest = S.kind !== "farm" ? [] : [...PAGES].filter((u) => /^item\/[^/]+\/$/.test(u)).map((u) => u.split("/")[1]).filter((i) => !home.items[i] && ix.items[i] && (!S.cat || ix.items[i].cat === S.cat));
  meta(`${S.cat || "농산물"} 도매시장 시세`, `${home.day} 전국 도매시장 경매의 ${S.cat || "농산물"} 품목별 평균가격과 직전 거래일 대비 등락률, 거래량.`, "?view=list" + (S.cat ? "&cat=" + encodeURIComponent(S.cat) : ""), S.kind !== "farm" || S.sort !== "amount" || S.dir > 0);
  $("#page").innerHTML = `<section><div class="row"><h1>${esc(S.cat || "농산물")} 시세</h1><span class="sub">${md(home.day)} 경매${home.prev ? ` · ${md(home.prev)}과 비교` : ""}</span><span class="gap"></span>${finderBox()}</div>${catChips("list", S.cat)}<div id="ltable"></div>${rest.length ? `<p class="note">이날은 경매가 없던 품목: ${rest.map((i) => itemLink(i, esc(ix.items[i].name))).join(", ")}</p>` : ""}${rule()}</section>`; drawListRows();
}
function drawRank() {
  const [t, , , how] = RANKS[S.sort]; meta(`농산물 ${t} 순위`, `${home.day} 전국 도매시장 경매 ${t} 순위(${how}). 거래가 적거나 규격이 달라진 품목은 사유와 함께 순위에서 제외합니다.`, `?view=rank&sort=${S.sort}`, S.kind !== "farm" || !!S.cat);
  $("#page").innerHTML = `<section><div class="row"><h1>시세 순위</h1><span class="sub">${home.prev ? `${md(home.prev)} → ` : ""}${md(home.day)} 경매 · ${how}</span><span class="gap"></span>${finderBox()}</div><div class="ranktabs">${Object.entries(RANKS).map(([k, r]) => goA(`?view=rank&sort=${k}${S.cat ? "&cat=" + encodeURIComponent(S.cat) : ""}`, r[0], "", k === S.sort ? 'aria-current="true"' : "")).join("")}</div>${catChips("rank", S.cat, "&sort=" + S.sort)}<div id="ltable"></div></section>${rule(true)}`; drawListRows(); toHash();
}
// 순위 기준과 제외한 품목. 숨기지 않고 이유와 함께 센다
function rule(open) {
  const L = itemsOf(), out = L.filter(([, v]) => v.skip), why = {}, tag = open ? "section" : "div"; for (const [, v] of out) { const k = v.skip.replace(/\(.*|\s*\d+%뿐$/, "").trim(); why[k] = (why[k] || 0) + 1; }
  return `<${tag} id="rule"><details ${open ? "open" : ""}><summary><b>순위 산정 기준</b> <span class="sub">대상 ${L.length - out.length}개, 제외 ${out.length}개</span></summary><ul class="plainlist"><li><b>가격 등락</b>은 두 거래일에 모두 거래된 동일 조건(시장·법인·품종·중량·등급·크기·포장)의 거래만 비교합니다. 고가 규격의 비중 변화가 등락에 반영되지 않도록 하기 위한 기준이며, 전체 평균의 등락과 다를 수 있습니다.</li><li><b>거래량</b>은 두 날 모두 경매한 법인끼리 비교합니다. 일부 법인의 자료 누락이 거래량 감소로 집계되지 않도록 합니다.</li><li><b>평균가격</b>은 경매금액 합계 ÷ 중량 합계입니다(kg당). 취소로 확인된 거래는 제외합니다.</li><li><b>7거래일 평균 대비</b>는 기준일을 제외한 이전 7거래일의 합계를 같은 규격끼리 비교합니다.</li><li>두 날 각각 거래 ${home.rule.trades}건·${home.rule.amount / 1e4}만원 이상, 두 날 모두 경매한 법인 ${home.rule.corps}곳 이상, 같은 규격으로 비교 가능한 물량이 ${home.rule.cover * 100}% 이상인 품목만 순위에 포함합니다. 등락이 ±${FLAT}%보다 작으면 보합입니다.</li></ul><p class="note">제외 사유:${Object.entries(why).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${esc(k.replace("같은 규격으로 짝지은 물량이", "같은 규격 비교 물량 부족"))} ${n}개`).join(", ")}</p>${open ? `<div class="scroll" style="max-height:300px"><table class="tight"><thead><tr><th>제외한 품목<th class="n">전체 평균 등락<th class="n">직전 / 기준일 거래<th>제외 사유</tr></thead><tbody>${out.sort((a, b) => b[1].amount - a[1].amount).map(([i, v]) => `<tr><td>${itemLink(i, dupName(i, v))}<td class="n sub">${v.raw == null ? "—" : signed(v.raw, (x) => x.toFixed(1)) + "%"}<td class="n">${n0(v.trades_before || 0)} / ${n0(v.trades)}건<td>${esc(v.skip.replace(/같은 규격으로 짝지은 물량이 \d+%뿐/, `같은 규격 비교 물량 ${(v.cover * 100).toFixed(1)}%`))}</tr>`).join("")}</tbody></table></div>` : ""}</details></${tag}>`;
}
let jump = location.hash.slice(1);          // 주소 끝의 #칸 이름. 한 번 쓰고 비운다
const toHash = () => { const k = jump, el = k && document.getElementById(k); if (el) el.scrollIntoView({ block: "center" }); jump = ""; };
function listCSV() {
  const L = listRows(), t = S.view === "rank" ? RANKS[S.sort][0] : "농산물시세";
  download(`${t}_${S.cat || KINDS[S.kind]}_${home.day}`, Calc.csv([["거래일", "직전 거래일", "거래 방식", "품목", "분류", "평균(원/kg)", "같은 규격 등락(%)", "전체 평균 등락(%)", "짝지은 물량 비율(%)", "7거래일 평균 대비(%)", "거래량(kg)", "거래량 변화(%)", "거래금액(원)", "거래 건수", "직전 거래 건수", "순위 제외 사유", "자료 상태", "데이터 출처"], ...L.map(([, v]) => [home.day, home.prev, home.trade, v.name, v.cat, v.price, v.same, v.raw, v.cover * 100, avgOf7(v), v.kg, v.vol, v.amount, v.trades, v.trades_before, v.skip || "", dayState(home.day)[1], ix.source])]), "text/csv;charset=utf-8"); toast(`CSV ${L.length}행을 저장했습니다`);
}

// ── 시장별 시세 ──
const marketL = () => Object.entries(home.markets).sort((a, b) => b[1].amount - a[1].amount);
function marketTable(L, full) {
  return `<div class="scroll"><table class="tight mtab"><thead><tr><th>시장<th class="n">거래금액<th class="n">거래량${full ? '<th class="n">품목<th class="n">법인' : ""}<th>주요 품목<th class="n" title="직전 거래일과 같은 규격끼리">가격 변화<th class="n" title="두 날 모두 경매한 법인끼리">거래량 변화<th>자료 상태</tr></thead><tbody>${L.map(([m, v]) => { const u = `?view=market&market=${m}`; return `<tr data-open="${u}"><td>${goA(u, `<b>${ix.market_names[m]}</b>`)}<td class="n p">${eok(v.amount)}<td class="n">${ton(v.kg)}${full ? `<td class="n">${v.items}개<td class="n">${v.corps}곳` : ""}<td>${v.top.map((i) => itemLink(i, esc(home.items[i].name), { market: [m] })).join(", ")}<td class="n">${v.same == null ? dash(`같은 규격으로 비교 가능한 물량이 ${(v.cover * 100).toFixed(0)}%이거나 표본이 부족하여 비교하지 않음`) : arrow(v.same)}<td class="n">${v.vol == null ? dash("직전 거래일에 거래한 법인이 없음") : arrow(v.vol)}<td>${st(marketState(m), (ix.days[home.day].absent[m] || []).join(", "))}</tr>`; }).join("")}</tbody></table></div>`;
}
function drawMarkets() {
  const L = marketL(), none = Object.keys(ix.market_names).filter((m) => !home.markets[m]); meta(`전국 도매시장별 농산물 시세`, `${home.day} 전국 공영도매시장 ${L.length}곳의 경매금액, 거래량, 주요 품목과 직전 거래일 대비 변화.`, "?view=markets", false);
  $("#page").innerHTML = `<section><div class="row"><h1>시장별 시세</h1><span class="sub">${md(home.day)} 농산물 경매${home.prev ? ` · ${md(home.prev)}과 비교` : ""} · 거래금액 많은 순</span></div>${marketTable(L, true)}<p class="note" style="margin-top:10px">가격 변화는 두 날에 모두 거래된 같은 규격끼리, 거래량 변화는 두 날 모두 경매한 법인끼리 비교한 값입니다. 비교 가능한 물량이 50% 미만이거나 거래가 적은 시장은 가격 변화를 표시하지 않습니다.</p>${none.length ? `<p class="note">이날 농산물 경매 자료가 없는 곳: ${none.map((m) => `${goA("?view=market&market=" + m, ix.market_names[m])}(${marketState(m)[0] === 1 ? "경매 거래 없음" : marketState(m)[1]})`).join(", ")}</p>` : ""}</section><section><h2>같은 품목을 시장끼리 비교</h2><p class="sub" style="margin:4px 0 10px">품목을 선택하면 시장별 평균과 같은 규격의 비교 결과를 표시합니다.</p><div class="chips">${ranked("amount").slice(0, 14).map(([i, v]) => goA(toURL({ ...fresh(i), focus: true, by: "market" }), esc(v.name))).join("")}</div></section>`;
}

// ── 시세 분석: 이어진 최근 거래일에서 찾은 특징 [제목, 비교한 방법, 값, 해당하는가, 방향, 근거] ──
const cov7 = (v) => `같은 규격 물량 ${(v.trend.avg.cover * 100).toFixed(0)}%`, runOf = (v) => `${Math.abs(v.trend.run)}거래일${v.trend.runopen ? " 이상" : ""} 연속`, dayN = (v) => `${v.trend.peak.days}일과 비교`, corpN = (v) => `법인 ${v.trend.volavg.corps}곳`;
const STAT = {
  avghi: ["7거래일 평균보다 높은 품목", "기준일을 제외한 이전 7거래일과 같은 규격끼리", avgOf7, (v) => avgOf7(v) >= FLAT, -1, cov7], avglo: ["7거래일 평균보다 낮은 품목", "기준일을 제외한 이전 7거래일과 같은 규격끼리", avgOf7, (v) => avgOf7(v) !== null && avgOf7(v) <= -FLAT, 1, cov7],
  high: ["비교한 날보다 모두 높은 품목", "7거래일 중 같은 규격으로 비교할 수 있었던 날(4~6일)보다 모두 높음. 값이 가장 비슷한 날과의 차이", (v) => v.trend.peak?.gap, (v) => v.trend.peak?.hit === "high", -1, dayN], low: ["비교한 날보다 모두 낮은 품목", "7거래일 중 같은 규격으로 비교할 수 있었던 날(4~6일)보다 모두 낮음. 값이 가장 비슷한 날과의 차이", (v) => v.trend.peak?.gap, (v) => v.trend.peak?.hit === "low", 1, dayN],
  runup: ["연속 상승 품목", "날마다 바로 앞 거래일과 같은 규격끼리", (v) => v.same, (v) => v.trend.run >= 2, -1, runOf], rundown: ["연속 하락 품목", "날마다 바로 앞 거래일과 같은 규격끼리", (v) => v.same, (v) => v.trend.run <= -2, 1, runOf],
  volhi: ["평소보다 많이 거래된 품목", "평소에도 거래한 법인의 이전 7거래일 하루 평균과 비교", (v) => v.trend.volavg?.pct, (v) => v.trend.volavg?.pct > 0, -1, corpN], vollo: ["평소보다 적게 거래된 품목", "평소에도 거래한 법인의 이전 7거래일 하루 평균과 비교", (v) => v.trend.volavg?.pct, (v) => v.trend.volavg?.pct < 0, 1, corpN],
};
const statOpen = new Set();
function drawStats() {
  const at = mem.last || { item: "08-04" in ix.items ? "08-04" : ranked("amount")[0][0], cond: { trade: ["경매"] } }, to = (x) => toURL({ ...fresh(at.item), cond: at.cond, focus: true, ...x }), name = favName({ s: at, text: "" }).name, base = itemsOf().filter(([, v]) => !v.skip);
  meta(`농산물 시세 분석`, `${home.day} 도매시장 경매에서 최근 평균보다 상승하거나 하락한 품목, 최고·최저, 연속 상승·하락, 거래량이 크게 달라진 품목.`, "?view=stats", false);
  $("#page").innerHTML = `<section><div class="row"><h1>시세 분석</h1><span class="sub">${md(home.chain[0])}~${md(home.day)} 이어진 ${home.chain.length}거래일 · 농산물 경매 · 비교할 수 있는 ${base.length}개 품목</span></div><p class="row chips" style="margin-top:10px"><span class="sub">${esc(name)} 직접 분석</span>${[["시장·법인 비교", {}], ["같은 규격끼리 비교", { mode: "same" }], ["품종·규격 분석", { tab: "spec" }], ["가격분포", { tab: "dist" }], ["내 낙찰가격 평가", { tab: "mine" }], ["실수령액 비교", { tab: "net" }]].map(([t, x]) => goA(to(x), t)).join("")}</p></section>
  <div class="stats">${Object.entries(STAT).map(([k, [t, how, f, ok, dir, ev]]) => {
    const run = k.startsWith("run"), L = base.filter(([, v]) => v.trend && ok(v)).sort((a, b) => (run && Math.abs(b[1].trend.run) - Math.abs(a[1].trend.run)) || dir * (f(a[1]) - f(b[1]))), all = statOpen.has(k);
    return `<section id="${k}"><h2>${t} <small>${L.length}개</small></h2><p class="sub">${how}</p>${L.length ? `<table class="tight"><thead><tr><th>품목<th class="n">평균(kg당)<th class="n">${run ? "직전 대비" : k.startsWith("vol") ? "거래량 차이" : "가격 차이"}<th class="n">근거</tr></thead><tbody>${(all ? L : L.slice(0, 7)).map(([i, v]) => `<tr data-open="${esc(toURL(fresh(i)))}"><td class="wraps">${itemLink(i, `<b>${dupName(i, v)}</b>`)}<td class="n">${won(v.price)}<td class="n">${arrow(f(v))}<td class="n"><small>${ev(v)} · ${n0(v.trades)}건</small></tr>`).join("")}</tbody></table>${L.length > 7 ? btn(all ? "접기" : `${L.length}개 모두 보기`, "statmore", k, "link") : ""}` : '<p class="empty sub">해당하는 품목이 없습니다.</p>'}</section>`; }).join("")}</div>
  <section><h2>아직 제공하지 않는 정보</h2><p class="note" style="margin-top:4px">30거래일 최고·최저, 전년 동기, 계절 평균은 연속된 자료가 부족하여 제공하지 않습니다. 품목 화면 아래의 '6개월 흐름'은 규격을 구분하지 않은 정산자료이므로 이 표와 별도로 제공합니다. 가격 변동의 원인과 향후 가격은 자료로 확인할 수 없어 제공하지 않습니다.</p></section>`; toHash();
}

// ── 홈 ──
let rankTab = "up"; const HOMEFAV = 10;
function drawRankBox() {
  const L = ranked(rankTab).slice(0, 8), n = itemsOf().filter(([, v]) => !v.skip).length, val = (v) => (rankTab === "amount" ? `<b>${eok(v.amount)}</b>` : rankTab === "swing" ? `<b>${v.swing.toFixed(1)}%</b>` : arrow(RANKS[rankTab][1](v))), ev = (v) => (rankTab.startsWith("vol") ? `${ton(v.kg)} · 법인 ${v.both}곳` : rankTab === "swing" ? `${v.swing_n}번 평균` : `${n0(v.trades)}건`);
  $("#ranks").innerHTML = `<div class="row"><h2>시세 순위</h2><span class="gap"></span>${goA(`?view=rank&sort=${rankTab}`, "전체 보기")}</div><div class="ranktabs" role="group" aria-label="순위 종류">${Object.entries(RANKS).map(([k, r]) => btn(r[0], "ranktab", k, "", `aria-pressed="${k === rankTab}"`)).join("")}</div><table class="tight"><tbody>${L.map(([i, v], k) => `<tr data-open="${esc(toURL(fresh(i)))}"><td class="n sub">${k + 1}<td class="wraps">${itemLink(i, `<b>${dupName(i, v)}</b>`)}<br><small>${ev(v)}</small><td class="n">${won(v.price)}<td class="n">${val(v)}</tr>`).join("") || "<tr><td>해당 품목 없음</tr>"}</tbody></table><p class="note">${RANKS[rankTab][3]}${rankTab === "amount" ? "" : ` · ${n}개 품목 대상`}. 가격은 kg당 평균입니다. ${goA(`?view=rank&sort=${rankTab}#rule`, "기준과 제외 품목")}</p>`;
}
function summaryBar() {
  const s = home.sum, c = (t, v, u = "") => `<div><dt>${t}<dd>${u ? goA(u, v) : v}</div>`;
  return `<section id="nation" aria-label="전국 시장 요약"><dl>${c("총거래금액", eok(s.amount))}${c("총거래량", ton(s.kg))}${c("거래 품목", `${s.items}개`, "?view=list")}${home.prev ? c("상승 품목", `<span class="up">▲ ${s.up}개</span>`, "?view=rank&sort=up") + c("하락 품목", `<span class="down">▼ ${s.down}개</span>`, "?view=rank&sort=down") + c("보합", `― ${s.flat}개`) + c("비교 제외", `${s.none}개`, "?view=rank&sort=up#rule") : ""}${c("거래 시장", `${s.markets}곳`, "?view=markets")}</dl>${basisLine()}</section>`;
}
const recentList = () => mem.recent.map((r) => ({ r, s: itemURL(new URLSearchParams(r.url)) })).filter((x) => x.s && !mem.favs.some((f) => f.id === favId(x.s))).slice(0, 4).map(({ r, s }) => ({ id: favId(s), text: r.text, s: { item: s.item, cond: s.cond, unit: s.unit }, seen: null, cur: null }));
async function drawHome() {
  const F = mem.favs, R = recentList(), top = ranked("amount"), opts = [...F.map((f, i) => [`f${i}`, f.text.replaceAll(" / ", " · ")]), ...(mem.last && !F.some((f) => f.id === favId(mem.last)) ? [["last", mem.recent[0]?.text.replaceAll(" / ", " · ") || "마지막에 본 조건"]] : [])], cats = {};
  meta("전국 도매시장 경매가격", "딸기·사과·양파 등 농산물의 전국 도매시장 경매가격을 품종·등급·중량까지 같은 조건으로 비교합니다. 직전 거래일 대비 등락, 시세 순위, 시장별 시세를 회원가입 없이 조회할 수 있습니다.", "", false);
  for (const [i, v] of top) (cats[v.cat] ||= []).push([i, v]);
  $("#page").innerHTML = `<h1 class="vh">전국 농산물 도매시장 시세</h1>${siteNotes()}${summaryBar()}
  <div class="home"><div class="side main-side">
    ${F.length ? `<section id="mine-list"><div class="row"><h2>관심 품목</h2><span class="gap"></span>${goA("?view=fav", F.length > HOMEFAV ? `${F.length}개 모두 보기` : "순서 변경·편집")}</div><div id="favbox"></div><ul class="say" id="since"></ul></section>` : ""}
    ${R.length ? `<section id="recent"><div class="row"><h2>최근에 본 품목</h2><span class="gap"></span>${btn("삭제", "norecent", "", "link")}</div><div id="recbox"></div></section>` : ""}
    <section id="top-list"><div class="row"><h2>${md(home.day)} 많이 거래된 농산물</h2><span class="sub">경매금액 순</span><span class="gap"></span>${goA("?view=list", `${home.sum.items}개 모두 보기`)}</div>${itemTable(top.slice(0, F.length || R.length ? 5 : 8), ["item", "price", "same", "avg", "kg", "amount", "days"])}${F.length ? "" : '<p class="note" style="margin-top:8px">품목 화면에서 <b>관심 등록</b>을 선택하면 다음 방문 시 해당 품목의 시세와 변동 내용이 이 위치에 먼저 표시됩니다. 회원가입은 필요하지 않습니다.</p>'}</section>
    <section><h2>${md(home.day)} 시장 브리핑</h2><ul class="say two" id="anal"><li class="wait">계산하는 중입니다…</li></ul></section>
    <section id="marketbox"><div class="row"><h2>시장별 현황</h2><span class="sub">농산물 경매금액 순</span><span class="gap"></span>${goA("?view=markets", `${home.sum.markets}곳 모두 보기`)}</div>${marketTable(marketL().slice(0, 8))}</section>
  </div><div class="side">
    <section id="ranks"></section>
    <section><h2>품목 찾아보기</h2><table class="tight browse"><tbody>${Object.entries(cats).slice(0, 9).map(([c, l]) => `<tr><th scope="row">${goA(`?view=list&cat=${encodeURIComponent(c)}`, NICE[c] || esc(c))}<td class="wraps">${l.slice(0, 4).map(([i, v]) => itemLink(i, esc(v.name))).join(", ")}</tr>`).join("")}</tbody></table></section>
    <section id="mybox"><h2>내 낙찰가격 평가</h2>${opts.length ? `<form data-form="home"><label class="sub" for="hc">비교할 조건</label><select id="hc">${opt(opts, opts[0][0])}</select><label class="sub" for="hp">내 낙찰가격(한 상자, 원)</label><div class="pairs"><input id="hp" inputmode="numeric" autocomplete="off" placeholder="예) 45,000"><button class="main">평가하기</button></div></form>` : `<p class="sub">같은 조건의 경매 거래에서 내 가격의 위치를 확인할 수 있습니다. 품목을 선택해 주세요.</p><div class="chips">${top.slice(0, 5).map(([i, v]) => goA(toURL({ ...fresh(i), focus: true, tab: "mine" }), esc(v.name))).join("")}</div>`}<p class="note">입력한 가격은 저장하거나 전송하지 않습니다.</p></section>
    <section id="jbox"><h2>내 출하일지</h2><p class="row"><a href="../journal/#quick">출하 등록</a><a href="../journal/#list">출하 현황</a><a href="../journal/#stats">출하 실적</a></p></section>
  </div></div>`;
  drawRankBox(); drawMyShips(); const who = S; let out = [];
  if (R.length) drawFavs($("#recbox"), false, R);
  if (F.length) { out = await drawFavs($("#favbox"), false, F.slice(0, HOMEFAV)); if (!out || S !== who) return; $("#since").innerHTML = changeLines(out).join(""); }
  if (S === who && $("#anal")) $("#anal").innerHTML = [...favBrief(out), ...Core.brief(home).map((x) => [x.text, x.basis, x.view || toURL(fresh(x.item))])].slice(0, 9).map(([t, b, u]) => `<li>${goA(u, esc(t))}<small>${esc(b)}</small></li>`).join("");
}
// 관심 품목의 문장. 규격 구성이 달라졌으면 평균의 등락을 시세 변화라고 하지 않는다
function favBrief(out) {
  const L = []; for (const { f, r } of out.slice(0, 3)) {
    const n = favName(f), u = favURL(f), base = `관심 품목 · ${md(r.day)} ${n.rest} · ${n0(r.s.trades)}건`; if (r.s.trades < 5) { L.push([`${Core.josa(n.name, "은는")} ${md(r.day)} 거래가 ${r.s.trades}건으로 표본이 부족하여 분석하지 않았습니다.`, base, u]); continue; }
    if (r.prev) { const sm = r.same && r.same.cover >= COVER, x = sm ? r.same.pct : rate(r.v, r.prev); L.push([`${n.name} ${sm ? "가격은 같은 규격끼리 비교하면" : "평균가격은"} 직전 거래일보다 ${Math.abs(x) < FLAT ? "거의 그대로입니다" : `${Math.abs(x).toFixed(1)}% ${x > 0 ? "올랐습니다" : "내렸습니다"}`}.${r.same && !sm ? " 다만 거래된 규격 구성이 달라져 시세 변화만은 아닙니다." : ""}${r.avg7 && r.n7 === 7 ? ` 최근 7거래일 평균보다는 ${Math.abs(rate(r.v, r.avg7)).toFixed(1)}% ${r.v > r.avg7 ? "높습니다" : "낮습니다"}.` : ""}`, `${base} · ${md(r.prevDay)} ${won(r.prev)} → ${won(r.v)}${r.per === "kg당" ? "(kg당)" : ""}`, u]); }
  }
  return L;
}

// ── 품목 화면 아래: 정산자료로 본 6개월. 화면 가까이 왔을 때만 받는다 ──
const longs = new Map(); let span6 = 180, watch;
const longMarket = () => (S.cond.market?.length === 1 ? S.cond.market[0] : null);
function drawLong() {
  const el = $("#long"), item = S.item, here = () => S.item === item && S.view === "item"; watch?.disconnect(); if (longs.has(item)) return longBox(el, item, longMarket());
  if (el.dataset.baked) delete el.dataset.baked; else el.innerHTML = '<h2>6개월 흐름</h2><p class="wait">정산자료를 불러오는 중입니다…</p>';
  watch = new IntersectionObserver(async (e, me) => {
    if (!e.some((x) => x.isIntersecting)) return; me.disconnect();
    try { const r = await fetch(Source.sale(ix, item)); if (r.status !== 404 && !r.ok) throw Error(r.status); longs.set(item, r.ok ? (await r.json()).days : {}); } catch { if (here()) el.innerHTML = `<h2>6개월 흐름</h2><p>정산자료를 불러오지 못했습니다. ${btn("다시 불러오기", "longagain", "", "link")}</p>`; return; }
    if (here()) drawLong();
  }, { rootMargin: "300px" }); watch.observe(el);
}
function longBox(el, item, mk) {
  const L = Core.long(longs.get(item), span6, mk), where = mk ? ix.market_names[mk] : "전국", name = esc(ix.items[item].name);
  const head = `<div class="row"><h2>${name} 6개월 흐름</h2><span class="st l1">정산자료</span><span class="sub">${where} · 품종·규격·거래 방식을 나누지 않은 kg당 평균</span><span class="gap"></span><span class="seg" role="group" aria-label="긴 기간">${[[30, "30일"], [90, "90일"], [180, "180일"], [365, "1년"]].map(([n, t]) => btn(t, "longspan", n, "leg", `aria-pressed="${span6 === n}" ${n > 188 ? 'disabled title="정산자료도 1년치는 아직 없습니다"' : ""}`)).join("")}</span>${L ? btn("CSV", "longcsv", "", "leg") : ""}</div>`;
  if (!L) { el.innerHTML = `${head}<p class="empty sub">${where}에는 이 기간에 이 품목의 정산자료가 없습니다.</p>`; return; }
  const R = L.rows; el.innerHTML = `${head}<div class="longgrid"><div id="lplot"></div><div><dl class="facts"><div><dt>마지막 정산일<dd>${md(L.now.d)} <b>${won(L.now.p)}</b></div><div><dt>기간 평균<dd><b>${won(L.avg)}</b></div><div><dt>평균과의 차이<dd>${arrow(rate(L.now.p, L.avg))}</div><div><dt>최고가<dd>${md(L.high.d)} <b>${won(L.high.p)}</b></div><div><dt>최저가<dd>${md(L.low.d)} <b>${won(L.low.p)}</b></div>${L.below == null ? "" : `<div><dt>현재 위치<dd>${R.length}거래일 중 <b>${L.below.toFixed(0)}%</b>의 날보다 높음</div>`}</dl><div class="scroll"><table class="tight"><thead><tr><th>월<th class="n">kg당 평균<th class="n">물량<th class="n">거래일</tr></thead><tbody>${L.months.toReversed().map((m) => `<tr><td>${m.month.slice(0, 4)}년 ${+m.month.slice(5)}월<td class="n">${won(m.a / m.kg)}<td class="n">${ton(m.kg)}<td class="n">${m.n}일</tr>`).join("")}</tbody></table></div></div></div><p class="note">정산자료는 ${L.first}부터 있습니다. 규격을 구분하지 않은 평균이므로 고가 품종의 비중이 큰 달에 높게 나타날 수 있습니다. 위의 경매가격과 집계 범위가 달라 직접 비교할 수 없습니다. 첫 달과 이번 달은 일부 기간의 자료만 포함할 수 있습니다.${L.short ? " 선택한 기간보다 자료가 짧습니다." : ""}</p>`;
  const box = $("#lplot"), W = Math.max(300, box.clientWidth), H = innerWidth < 1180 ? 190 : 290, V = 50, P = 62, ps = R.map((r) => r.p), raw = (Math.max(...ps) - Math.min(...ps)) / 3 || Math.max(...ps) / 4, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((x) => x * mag).find((x) => x >= raw), lo = Math.max(0, Math.floor(Math.min(...ps) / step) * step), hi = Math.ceil(Math.max(...ps) / step) * step, t0 = Date.parse(R[0].d), t1 = Date.parse(L.now.d), X = (d) => P + 6 + ((Date.parse(d) - t0) / (t1 - t0 || 1)) * (W - P - 14), Y = (v) => 14 + ((hi - v) / (hi - lo || 1)) * (H - 24), top = Math.max(...R.map((r) => r.kg)), bw = Math.max(1, Math.min(10, ((W - P) / R.length) * 0.6)), g = [];
  for (let v = lo; v <= hi + step / 9; v += step) g.push(`<line x1="${P}" x2="${W}" y1="${Y(v)}" y2="${Y(v)}" stroke="#e1e7e4"/><text x="${P - 8}" y="${Y(v) + 4}" text-anchor="end">${n0(v)}</text>`);
  for (const r of R) g.push(`<rect x="${X(r.d) - bw / 2}" y="${H + V - (r.kg / top) * (V - 6)}" width="${bw}" height="${(r.kg / top) * (V - 6)}" fill="#b5cabf"/>`); g.push(`<polyline points="${R.map((r) => `${X(r.d).toFixed(1)},${Y(r.p).toFixed(1)}`).join(" ")}" fill="none" stroke="#116447" stroke-width="2"/>`);
  for (const [r, t, dy] of [[L.high, "최고", -7], [L.low, "최저", 17], [L.now, ""]]) g.push(`<circle cx="${X(r.d)}" cy="${Y(r.p)}" r="4" fill="#116447" stroke="#fff" stroke-width="1.5"/>${t && R.length > 2 ? `<text class="v" x="${Math.min(W - 46, Math.max(P + 46, X(r.d)))}" y="${Y(r.p) + dy}" text-anchor="middle">${t} ${n0(r.p)}</text>` : ""}`);
  [...new Set(R.map((r) => r.d.slice(0, 7)))].map((m) => R.find((r) => r.d.startsWith(m)).d).filter((d, i, a) => !i || X(d) - X(a[i - 1]) > 46).forEach((d) => g.push(`<text x="${Math.min(W - 24, X(d))}" y="${H + V + 17}" text-anchor="middle">${d.slice(5)}</text>`));
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H + V + 22}" height="${H + V + 22}" role="img" aria-label="${name} 최근 ${span6}일 kg당 평균가격과 거래량. 월별 표에서 숫자를 볼 수 있습니다">${g.join("")}<line x1="${P}" x2="${W}" y1="${H + V}" y2="${H + V}" stroke="#8b9a94"/><text x="${P - 8}" y="${H + V - 2}" text-anchor="end">물량</text><line id="lcross" y1="8" y2="${H + V}" stroke="#18231f" visibility="hidden"/></svg>`;
  const svg = box.firstChild; svg.onpointermove = (e) => { const b = svg.getBoundingClientRect(), x = ((e.clientX - b.left) / b.width) * W, r = R.reduce((a, y) => (Math.abs(X(y.d) - x) < Math.abs(X(a.d) - x) ? y : a)), c = $("#lcross"); c.setAttribute("x1", X(r.d)); c.setAttribute("x2", X(r.d)); c.setAttribute("visibility", "visible"); tip(e, `<b>${r.d} (${dow(r.d)})</b><table><tr><td>kg당 평균<td>${won(r.p)}</tr><tr><td>거래량<td>${ton(r.kg)}</tr><tr><td>거래금액<td>${eok(r.a)}</tr></table>`); }; svg.onpointerleave = () => { tipOff(); $("#lcross")?.setAttribute("visibility", "hidden"); };
}
function longCSV() {
  const mk = longMarket(), L = Core.long(longs.get(S.item), span6, mk), n = ix.items[S.item].name, w = mk ? ix.market_names[mk] : "전국";
  download(`${n}_${w}_정산자료_${span6}일_${L.now.d}`, Calc.csv([["정산일", "품목", "시장", "kg당 평균(원)", "거래량(kg)", "거래금액(원)", "안내"], ...L.rows.map((r) => [r.d, n, w, r.p, r.kg, r.a, "정산정보. 품종·규격·거래 방식 구분 없음"])]), "text/csv;charset=utf-8"); toast(`CSV ${L.rows.length}행을 저장했습니다`);
}

// ── 자주 묻는 것에 숫자로 답하는 글. 값과 자료 상태에 따라 문장이 달라지고, 자료가 모자란 물음은 아예 적지 않는다. 원인·전망은 쓰지 않는다 ──
const shortName = () => M.item.name + (S.cond.variety?.length === 1 ? " " + nameOf("variety", S.cond.variety[0]) : ""), diffText = (x, up = "올랐습니다", down = "내렸습니다") => (Math.abs(x) < FLAT ? "거의 같습니다" : `${Math.abs(x).toFixed(1)}% ${x > 0 ? up : down}`);
function drawStory() {
  const el = $("#story"); el.innerHTML = ""; if (!M.day || S.focus) return;
  const s = M.head, v = M.v(s), sp = M.sp(s), mk = S.cond.market?.length === 1 ? S.cond.market[0] : null, where = mk ? `${ix.market_names[mk]} 도매시장` : S.cond.market ? "선택한 시장" : "전국 도매시장", name = esc(shortName()), now = within(M.sel, M.day), p = M.prev && M.byDay.get(M.prev), pv = M.v(p), out = [], J = (w, pair) => Core.josa(w, pair).slice(w.length), add = (q, ...a) => (a = a.filter(Boolean)).length && out.push(`<h3>${q}</h3><p>${a.join(" ")}</p>`), W = M.packOK ? "상자" : "kg", much = (x) => (M.packOK ? x.qty : x.kg || x.qty);
  if (v == null) return; const by = (d) => Calc.group(now, [d]).map((x) => ({ x, s: Calc.stats(x.sel) })).filter((o) => o.s.trades >= 30 && M.v(o.s) != null).sort((a, b) => much(b.s) - much(a.s)), list = (L) => L.map((o) => `${esc(o.n)} ${won(M.v(o.s))}`).join(", ");
  add(`${name} 도매가격은 얼마인가요?`, `${M.day} (${dow(M.day)}) ${where} ${tradeText(S.cond)}에서 ${esc(M.per)} 평균 <b>${won(v)}</b>에 거래되었습니다.`, s.trades >= 30 && sp && `거래의 중앙 50% 구간은 ${n0(sp.q25)}~${won(sp.q75)} 사이였습니다.`, s.trades < 30 && `거래가 ${s.trades}건으로 표본이 부족하여 거래 1~2건에 따라 평균이 크게 달라질 수 있습니다.`);
  const a7 = M.back(7), order = M.run.map((d) => M.v(M.byDay.get(d))).filter((x) => x != null), high = order.filter((x) => x > v).length, fair = !M.mt || M.mt.cover >= COVER;          // 규격 구성이 달라진 날의 평균은 7일 평균과도 비교하지 않는다
  if (pv != null && p.trades >= 5) add("이전 거래일보다 상승했나요?", M.mt && M.mt.cover >= COVER ? `직전 거래일 ${md(M.prev)}과 같은 규격끼리 비교하면 ${diffText(M.mt.pct)}. 전체 평균은 ${won(pv)}에서 ${won(v)}이 되었습니다.` : M.mt ? `전체 평균은 ${md(M.prev)} ${won(pv)}에서 ${won(v)}이 되었지만, 거래된 품종과 규격이 달라져 이 차이를 시세 변화로 볼 수 없습니다.` : `직전 거래일 ${md(M.prev)} ${won(pv)}과 비교하면 ${diffText(rate(v, pv))}.`, fair && a7.n === 7 && `최근 7거래일 평균 ${won(M.v(a7.stat))}과 비교하면 ${diffText(rate(v, M.v(a7.stat)), "높습니다", "낮습니다")}.`, fair && s.trades >= 30 && order.length >= 7 && (high === 0 ? `최근 연속 ${order.length}거래일 중 평균이 가장 높은 날입니다.` : high === order.length - 1 ? `최근 연속 ${order.length}거래일 중 평균이 가장 낮은 날입니다.` : `최근 연속 ${order.length}거래일 중 ${high + 1}번째로 높습니다.`));
  if (mk) { const c = { ...S.cond }; delete c.market; delete c.corp; const all = Calc.stats(within(Calc.pick(M.all, c), M.day)), av = M.v(all); if (av != null && all.count.market > 1) add(`전국 평균과 비교하면 어떤가요?`, `같은 날 전국 평균 ${won(av)}과 비교하면 ${diffText(rate(v, av), "높습니다", "낮습니다")}.`, `이곳의 물량은 전국 ${name} 경매의 ${((much(s) / much(all)) * 100).toFixed(1)}%입니다.`, s.mixed.some((k) => Calc.SPEC[k]) && "품종과 등급 구성은 맞추지 않은 비교입니다."); }
  else { const L = by("market").map((o) => ({ ...o, n: o.x.name.market })), r = [...L].sort((a, b) => M.v(b.s) - M.v(a.s)), at = (o) => goA("?view=market&market=" + o.x.key.market, esc(o.n)); if (L.length > 1) add("어느 도매시장 가격이 높은가요?", `30건 이상 거래된 ${L.length}곳의 평균은 ${n0(M.v(r.at(-1).s))}~${won(M.v(r[0].s))}이고, ${at(r[0])}${J(r[0].n, "이가")} 가장 높고 ${at(r.at(-1))}${J(r.at(-1).n, "이가")} 가장 낮았습니다.`, `물량이 가장 많은 곳은 ${at(L[0])}(${((much(L[0].s) / much(s)) * 100).toFixed(0)}%, 평균 ${won(M.v(L[0].s))})입니다.`, s.mixed.some((k) => Calc.SPEC[k]) && "품종과 등급 구성은 맞추지 않은 비교입니다."); }
  const G = by("grade").filter((o) => o.x.name.grade !== "표시 없음").slice(0, 4).map((o) => ({ ...o, n: o.x.name.grade })); if (sp && s.trades >= 10) add("최고가와 최저가는 얼마나 차이 나나요?", `${esc(M.per)} 최고 ${won(sp.max)}, 최저 ${won(sp.min)}입니다.`, s.trades >= 30 && `양끝 10%를 제외하면 ${n0(sp.q10)}~${won(sp.q90)} 사이에서 거래되었습니다.`, G.length > 1 && `등급별 평균은 ${list(G)}입니다.`);
  const q7 = M.run.filter((d) => d < M.day).slice(-7).map((d) => much(M.byDay.get(d))), gone = ix.days[M.day].missing.length || goneOf(M.day); if (p) add("거래량은 늘었나요?", `이날 ${n0(much(s))}${W}, ${n0(s.trades)}건이 거래되었습니다.`, much(p) > 0 && `직전 거래일과 비교하면 ${diffText(rate(much(s), much(p)), "많고", "적고").replace("같습니다", "같고")}, 앞선 ${q7.length}거래일 하루 평균(${n0(q7.reduce((a, b) => a + b, 0) / q7.length)}${W})과 비교하면 ${diffText(rate(much(s), q7.reduce((a, b) => a + b, 0) / q7.length), "많습니다", "적습니다")}.`, !mk && gone > 0 && "이날 자료가 들어오지 않은 법인이 있어 실제 거래량은 이보다 많을 수 있습니다.");
  const V = S.cond.variety ? [] : by("variety").filter((o) => o.x.name.variety !== "기타" && o.x.name.variety !== M.item.name && much(o.s) / much(s) >= 0.01).slice(0, 4); if (V.length > 1) add(`${name}${J(name, "은는")} 어떤 품종이 많이 거래되나요?`, `${mk ? "이 시장에서 " : ""}물량은 ${V.map((o) => `${goA(toURL(fresh(S.item, { variety: [o.x.key.variety] })), esc(o.x.name.variety))}(${((much(o.s) / much(s)) * 100).toFixed(0)}%, 평균 ${won(M.v(o.s))})`).join(", ")} 순입니다.`);
  el.innerHTML = `<h2>${mk ? esc(ix.market_names[mk]) + " " : ""}${name} 시세 설명</h2>${out.join("")}<p class="note">${PAGES.has("method/") ? '<a href="method/">가격 산출 기준</a>' : "가격 산출 기준"}에 따라 계산한 도매시장 낙찰가격이며, 가게에서 사는 소비자가격이 아닙니다.</p>`;
}

// ── 관련 품목. 이 품목의 가장 최근 거래일에 실제로 거래된 것만 잇는다 ──
function drawRel() {
  const i = S.item, it = ix.items[i], last = M.all.at(-1), v = S.cond.variety?.length === 1 ? S.cond.variety[0] : null, vn = v ? nameOf("variety", v) : "", full = esc([it.name, vn].filter(Boolean).join(" ")), au = S.cond.trade ? { trade: S.cond.trade } : {}, keep = v ? { variety: [v] } : {}, link = (c, t, x = {}) => goA(toURL({ ...fresh(i), cond: { ...au, ...c }, ...x }), t), box = (t, L) => (L.length ? `<div><h3>${t}</h3><p class="chips">${L.join("")}</p></div>` : "");
  const top = (dim, cond, not) => (last ? [...Calc.options([last], cond, dim)].filter(([k, o]) => o.trades && k !== not).sort((a, b) => b[1].trades - a[1].trades) : []), V = top("variety", au, v).filter(([, o]) => o.name !== "기타" && o.name !== it.name).slice(0, 8), mk = top("market", { ...au, ...keep }, S.cond.market?.[0]).slice(0, 8), more = (dim, have, not) => [...PAGES].filter((u) => u.startsWith(`item/${i}/${dim}/`)).map((u) => u.split("/")[3]).filter((k) => k !== not && !have.has(k)), Vm = more("variety", new Set(V.map(([k]) => k)), v), mm = v ? [] : more("market", new Set(top("market", au).map(([k]) => k)), S.cond.market?.[0]),          // 이날 거래가 없었거나 순서가 뒤라 빠진 쪽도 이어 준다
    near = itemsOf(home.items[i]?.fish ? "fish" : "farm", it.cat).filter(([k]) => k !== i).sort((a, b) => b[1].amount - a[1].amount).slice(0, 8);
  $("#rel").innerHTML = `<h2>관련 시세</h2><div class="rel">${box(`${esc(it.name)} 품종별`, [...(v ? [link({}, `${esc(it.name)} 전체`)] : []), ...V.map(([k, o]) => link({ variety: [k] }, esc(o.name))), ...Vm.map((k) => link({ variety: [k] }, esc(it.vars[k] || k)))])}${box(`시장별 ${full}`, [...mk.map(([m, o]) => [m, o.name]), ...mm.map((m) => [m, ix.market_names[m]])].map(([m, t]) => link({ ...keep, market: [m] }, `${esc(t)} ${full}`)))}${box(`${full} 더 살펴보기`, [link(keep, "시장별 비교", { by: "market" }), link(keep, "같은 규격끼리 비교", { mode: "same" }), link(keep, "등급별 가격", { tab: "spec", dim: "grade" }), link(keep, "가격분포", { tab: "dist" }), link(keep, "상세 거래내역", { by: "full" })])}${box(`${esc(it.cat)} 다른 품목`, near.map(([k, x]) => itemLink(k, esc(x.name))))}</div>`;
}
Object.assign(ACT, {
  ranktab: (k) => { rankTab = k; drawRankBox(); $(`#ranks [data-x=${k}]`).focus({ preventScroll: true }); }, statmore: (k) => { statOpen.has(k) ? statOpen.delete(k) : statOpen.add(k); const y = scrollY; drawStats(); scrollTo(0, y); }, listcsv: listCSV,
  lsort: (k) => go({ sort: k, dir: S.sort === k ? -S.dir : COL[k][1] ? -1 : 1 }, "replace").then(() => $(`#ltable [data-x=${k}]`)?.focus({ preventScroll: true })), longspan: (n) => { span6 = +n; drawLong(); }, longagain: drawLong, longcsv: longCSV, again: drawPage, reload: () => location.reload(),
});
