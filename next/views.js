// 홈·농산물 시세·랭킹·시장별·시세 분석 화면과 품목 화면 아래의 긴 기간·관련 품목.
// 등락·평균 대비·최고·연속·거래량은 scripts/build_home.py가 같은 규격끼리 비교해 만든 home.json의 값이다. 여기서는 선택하고 그리기만 한다.
const FLAT = 0.05;         // build_home.py의 FLAT, 화면의 '변동 없음'과 같다
const NICE = { 과실류: "사과·배·감귤", 과일과채류: "딸기·토마토·수박", 조미채소류: "고추·양파·마늘", 엽경채류: "잎·줄기채소", 과채류: "오이·호박·가지", 서류: "고구마·감자", 양채류: "파프리카·양상추", 근채류: "무·당근", 버섯류: "버섯", 산채류: "나물", 수실류: "밤·대추" };
// 순위 [이름, 값, 방향, 무엇을 비교한 값인가]
const RANKS = { up: ["가격 상승", (v) => v.same, -1, "직전 거래일과 같은 규격끼리"], down: ["가격 하락", (v) => v.same, 1, "직전 거래일과 같은 규격끼리"], swing: ["가격 변동폭", (v) => v.swing, -1, "이어진 최근 거래일의 하루 평균 등락 크기"], volup: ["거래량 증가", (v) => v.vol, -1, "두 날 모두 경매한 법인끼리"], voldn: ["거래량 감소", (v) => v.vol, 1, "두 날 모두 경매한 법인끼리"], amtup: ["거래대금 증가", (v) => v.amt, -1, "두 날 모두 경매한 법인끼리"], amtdn: ["거래대금 감소", (v) => v.amt, 1, "두 날 모두 경매한 법인끼리"], runup: ["연속 상승", (v) => v.trend?.run, -1, "날마다 바로 앞 거래일과 같은 규격끼리"], rundn: ["연속 하락", (v) => v.trend?.run, 1, "날마다 바로 앞 거래일과 같은 규격끼리"], amount: ["거래대금", (v) => v.amount, -1, "기준 거래일의 경매금액"] };
const KINDS = { farm: "농산물", fish: "수산물·축산물", all: "전체 품목", fruit: "과일", veg: "채소", sea: "수산물", mush: "버섯", grain: "서류·곡물", herb: "약용·인삼", etc: "기타" }, inKind = (v, k) => (k === "all" ? true : k === "farm" || k === "fish" ? v.fish === (k === "fish") : v.group === k);          // 뒤 일곱은 현황판의 분류(build_home.py GROUPS)와 같다
const BYCODE = { "06": "fruit", "07": "fruit", "08": "fruit", 17: "mush", 18: "herb", 19: "herb", 93: "sea" }, groupOf = (i) => { const c = i.slice(0, 2); return BYCODE[c] || (c >= "61" && c <= "89" ? "sea" : c >= "09" && c <= "14" ? "veg" : c >= "01" && c <= "05" ? "grain" : "etc"); }, catName = (c) => (NICE[c] ? `${NICE[c]}(${c})` : c);          // 묶음은 build_home.py GROUPS와 같다. 공공데이터의 분류명은 쉬운 이름 뒤에 적는다
const itemsOf = (kind = "farm", cat = "") => Object.entries(home.items).filter(([, v]) => inKind(v, kind) && (!cat || v.cat === cat));
function ranked(key, kind = "farm", cat = "") {
  const [, f, dir] = RANKS[key], good = { up: (x) => x >= FLAT, down: (x) => x <= -FLAT, volup: (x) => x > 0, voldn: (x) => x < 0, amtup: (x) => x > 0, amtdn: (x) => x < 0, runup: (x) => x >= 2, rundn: (x) => x <= -2 }[key];
  return itemsOf(kind, cat).filter(([, v]) => (key === "amount" || !v.skip) && f(v) != null && (!good || good(f(v)))).sort((a, b) => dir * (f(a[1]) - f(b[1])));
}
const goA = (u, t, cls = "", more = "") => `<a href="${esc(nice(u))}" data-go="${esc(u)}" ${cls ? `class="${cls}"` : ""} ${more}>${t}</a>`;

// ── 자료가 어느 날 것이고 얼마나 온전한가 ──
const goneOf = (d) => Object.values(ix.days[d].absent).reduce((a, x) => a + x.length, 0);
function dayState(d) { const x = ix.days[d], n = goneOf(d); return x.live && !x.missing.length ? [1, early(d) ? "집계 중" : "잠정 집계"] : x.missing.length ? [3, `시장 ${x.missing.length}곳 자료 미수집`] : n ? [2, `법인 ${n}곳 자료 미확인`] : !x.settled ? [1, "정정될 수 있음"] : [0, "누락 없음"]; }
function marketState(m, d = home.day) { const x = ix.days[d], n = (x.absent[m] || []).length; return x.missing.includes(m) ? [3, "자료 미수집"] : x.kept?.includes(m) ? [2, "앞서 받은 값 유지"] : x.live ? [1, home.markets[m] ? "잠정" : "아직 자료 없음"] : x.closed.includes(m) ? [0, "거래 없음"] : n ? [2, `법인 ${n}곳 미확인`] : !x.settled ? [1, "정정될 수 있음"] : [0, "이상 없음"]; }
const st = ([l, t], title = "") => `<span class="st l${l}" ${title ? `title="${esc(title)}"` : ""}>${esc(t)}</span>`;
// 기준일 뒤에 받은 날이 있으면 왜 그날이 아닌지, 오래됐으면 얼마나 됐는지 말한다. 이전 거래일 값을 오늘 값처럼 두지 않는다
function siteNotes() {
  const newest = Object.keys(ix.days).sort().at(-1), out = [], age = Math.round((Date.parse(today()) - Date.parse(home.day)) / 864e5);
  if (mixed) out.push([2, "자료를 갱신하는 중입니다.", "일부 값이 이전 자료일 수 있습니다. 잠시 뒤 다시 시도해 주세요."]);
  if (newest > home.day) out.push(ix.days[newest].missing.length ? [3, `${md(newest)} 자료가 수집되지 않았습니다.`, `그 전 거래일인 ${md(home.day)} 값을 표시합니다.`] : [1, `${md(newest)}은 거래가 없던 날입니다.`, `가장 가까운 거래일인 ${md(home.day)} 값을 표시합니다.`]);
  const w = (ix.waiting || []).filter((d) => d > home.day); if (w.length) out.push([2, `${w.map(md).join(", ")} 자료는 아직 수집이 완료되지 않았습니다.`, `${md(home.day)} 값을 표시합니다.`]);
  if (age > 3) out.push([3, `${age}일 전 자료입니다.`, "지금 시세와 다를 수 있습니다."]);
  return out.map(([l, a, b]) => `<p class="alert l${l}"><b>${a}</b> ${b}</p>`).join("");
}
// 자료마다 갱신 때가 다르다. 네 가지를 이름 붙여 따로 적는다(홈과 품목 화면이 함께 쓴다)
const at = (t) => `${md(t.slice(0, 10))} ${t.slice(11)}`, shownAt = () => { const a = LIVE(home.day)?.at || ""; return a > ix.built ? a : ix.built; };
function timesList() { const l = LIVE(home.day), f = md(fixed?.[1].day || home.day); return `<dt>당일 경매(잠정)<dd>${l ? `${at(l.until.replace(" ", "T"))} 낙찰분까지 · ${at(l.at)} 수집` : "표시 중인 당일 자료 없음"}</dd><dt>확정 경매<dd>${f} 거래분까지 · ${at(ix.built)} 갱신</dd><dt>긴 기간 흐름<dd>확정 경매만 사용(당일 잠정값 제외) · 품목마다 마지막 거래일까지</dd><dt>화면 최종 갱신<dd>${at(shownAt())}</dd>`; }
// 시장을 상태별로 나눈다. 당일 자료가 없는 곳은 휴장인지 늦는 것인지 원천이 알려 주지 않으므로, 마지막 확정일에 경매가 있었는지로만 나눈다
function coverage() {
  const x = ix.days[home.day], was = x.live && fixed?.[1], G = { fail: [], kept: [], ok: [], wait: [], none: [] };
  for (const m of Object.keys(ix.market_names)) G[x.missing.includes(m) ? "fail" : x.kept?.includes(m) ? "kept" : home.markets[m] ? "ok" : was?.markets[m] ? "wait" : "none"].push(m); return G;
}
function coverList() {
  const G = coverage(), l = LIVE(home.day), names = (a) => a.map((m) => goA("?view=market&market=" + m, esc(ix.market_names[m]))).join(", "), n = Object.keys(ix.market_names).length, row = (k, t) => (G[k].length ? `<li><b>${t} ${G[k].length}곳</b>: ${names(G[k])}</li>` : "");
  return `<p>대상 시장 ${n}곳 중 <b>${G.ok.length + G.kept.length}곳</b>의 농산물 경매 자료가 있습니다.</p><ul class="cover">${row("fail", "수집 실패")}${row("kept", "이번 수집 실패, 앞서 받은 값 표시")}${row("wait", l ? `아직 자료 없음(${md(fixed[1].day)}에는 경매가 있던 곳, 휴장 또는 등록 지연)` : "")}${row("none", l ? "마지막 확정일에도 농산물 경매가 없던 곳" : "농산물 경매 없음")}${row("ok", l ? "잠정 집계" : "수집 완료")}</ul>`;
}
function basisLine() {
  const x = ix.days[home.day], gone = Object.entries(x.absent).map(([m, c]) => `${ix.market_names[m]} ${c.join("·")}`);
  return `<details class="basis1"><summary>${st(dayState(home.day))}<span class="more">자료 설명</span></summary><dl><dt>실제 거래일<dd>${home.day} (${dow(home.day)}). ${x.live ? `${liveText(home.day)}한 값입니다. 처음 낙찰된 값이라 이후 조금 바뀔 수 있으며, 다음 날 새벽 확정 자료로 자동 교체됩니다.${x.live.dropped ? ` 자릿수가 틀린 것으로 보이는 전국 ${x.live.dropped}건은 제외했습니다.` : ""}` : "오늘 값이나 실시간 값이 아니라 해당 거래일에 완료된 경매 결과입니다."}</dd><dt>비교한 거래일<dd>${home.prev ? `${home.prev} (${dow(home.prev)}). 달력의 전날이 아니라 실제 거래가 있었던 직전 거래일입니다.` : "직전 거래일 자료가 없어 등락을 계산하지 않았습니다."}</dd>${timesList()}<dt>시장별 수집<dd>${coverList()}</dd><dt>누락 자료<dd>${x.missing.length ? `수집되지 않은 시장: ${x.missing.map((m) => esc(ix.market_names[m])).join(", ")}. ` : ""}${gone.length ? `평소 거래하던 법인 ${goneOf(home.day)}곳의 자료가 없습니다(휴장 또는 등록 지연 여부 미확인): ${esc(gone.join(", "))}. 거래금액과 거래량 합계는 실제보다 적을 수 있습니다.` : x.missing.length ? "" : x.live ? "아직 경매 중이거나 자료를 올리지 않은 시장이 있을 수 있습니다." : "평소 거래하던 시장과 법인의 자료가 모두 있습니다."}</dd><dt>정정<dd>${x.settled ? "정정될 수 있는 기간(8일)이 지났습니다." : "거래일부터 8일 동안은 원천기관이 자료를 정정할 수 있습니다."}</dd>${x.live ? "<dt>당일 자료에 없는 것<dd>등급·크기 구분과 수산물. 등급별 가격과 수산물은 마지막 확정 거래일의 값을 날짜와 함께 표시합니다. 등락은 등급 구분 없이 시장·법인·품종·무게·포장이 같은 거래끼리 비교합니다.</dd>" : ""}<dt>범위<dd>경매 거래만 합산합니다. 정가·수의매매와 전자거래는 포함하지 않습니다. 전국 현황은 ${x.live ? "당일 자료가 있는 농산물" : "수산물을 포함한 모든 분류"}이고, 시장별 시세와 시세 분석은 농산물만 집계합니다.</dd><dt>출처<dd>${esc(ix.source)}</dd></dl></details>`;
}

// ── 메뉴와 머리 ──
// 폰에서는 메뉴와 분류가 한 줄이다. 고른 것이 보이게 가운데로 민다
const mid = (sel) => { const m = $(sel), c = m?.querySelector("[aria-current]"); if (c) m.scrollLeft = c.offsetLeft - m.offsetLeft - (m.clientWidth - c.offsetWidth) / 2; };
function drawMenu() {
  const now = { item: "list", market: "markets", rank: "stats", compare: "stats", retail: "stats", flow: "home" }[S?.view] || S?.view, F = mem.favs.length, age = Math.round((Date.parse(today()) - Date.parse(home.day)) / 864e5);
  $("#menu").innerHTML = [["home", "시장 현황", "./"], ["list", "전체 시세", "?view=list"], ["markets", "시장별 시세", "?view=markets"], ["stats", "시세 분석", "?view=stats"], ["direct", "직거래 가격", "?view=direct"], ["fav", `관심 품목${F ? ` ${F}` : ""}`, "?view=fav"]].map(([k, t, u]) => goA(u, t, "", k === now ? 'aria-current="page"' : "")).join("");
  // 폰의 시장 현황은 세부 메뉴를 숨긴다. 거기서 '농산물 시세'를 누르면 메뉴가 있는 전체 시세로 간다
  if (typeof matchMedia === "function") { const g = $(".gnav a"), u = S?.view === "home" && matchMedia("(max-width: 640px)").matches ? "?view=list" : "./"; g.href = nice(u); g.dataset.go = u; }
  $("#fresh").innerHTML = `<b>${md(home.day)} 거래 기준</b> · ${age > 0 ? `${age}일 전` : "오늘"}<br><span class="upd">${((t) => `${md(t.slice(0, 10))} ${t.slice(11)}`)(LIVE(home.day)?.at || ix.built)} 갱신</span> · ${dayState(home.day)[1]}`;
}

// 시세 분석 메뉴 안의 세 화면
const subTabs = (at) => `<p class="subtabs">${[["stats", "특징 분석", "?view=stats"], ["rank", "시세 순위", "?view=rank"], ["compare", "품목 비교", "?view=compare"], ["retail", "소매가격", "?view=retail"]].map(([k, t, u]) => goA(u, t, "", k === at ? 'aria-current="true"' : "")).join("")}</p>`;
// ── 품목 표. 농산물 시세와 랭킹이 함께 쓴다 ──
const dash = (why) => `<span class="sub" title="${esc(why || "")}">—</span>`, cmpCell = (v, x) => (v.skip || x == null ? dash(v.skip || "비교 불가") : arrow(x)), avgOf7 = (v) => (v.trend?.avg && !v.trend.avg.skip ? v.trend.avg.pct : null);
// 열: [이름, 숫자인가, 그리기, 정렬 값]
const COL = {
  no: ["순위", 1, (i, v, k) => `<span class="sub">${k + 1}</span>`], item: ["품목", 0, (i, v) => itemLink(i, `<b>${dupName(i, v)}</b>`) + (v.day ? ` <small class="sub">${md(v.day)}</small>` : ""), (v) => v.name], cat: ["분류", 0, (i, v) => `<span class="sub" title="${esc(v.cat)}">${KINDS[v.group] || esc(v.cat)}</span>`, (v) => KINDS[v.group] || v.cat],
  price: ["평균(kg당)", 1, (i, v) => `<span class="p">${won(v.price)}</span>`, (v) => v.price], same: ["직전 거래일 대비", 1, (i, v) => cmpCell(v, v.same), (v) => (v.skip ? null : v.same)], raw: ["전체 평균 등락", 1, (i, v) => (v.raw == null ? "—" : `<span class="sub">${signed(v.raw, (x) => x.toFixed(1))}%</span>`), (v) => v.raw],
  avg: ["7거래일 평균 대비", 1, (i, v) => (avgOf7(v) == null ? dash(v.trend?.avg?.skip || "앞선 거래일 자료 부족") : arrow(avgOf7(v))), avgOf7], swing: ["하루 평균 변동", 1, (i, v) => (v.swing == null ? dash("연속 비교할 거래일 부족") : `<b>${v.swing.toFixed(1)}%</b>`), (v) => v.swing],
  kg: ["거래량", 1, (i, v) => ton(v.kg), (v) => v.kg], vol: ["거래량 변화", 1, (i, v) => cmpCell(v, v.vol), (v) => (v.skip ? null : v.vol)], amount: ["거래대금", 1, (i, v) => eok(v.amount), (v) => v.amount], trades: ["거래 건수", 1, (i, v) => n0(v.trades), (v) => v.trades],
  amt: ["거래대금 변화", 1, (i, v) => cmpCell(v, v.amt), (v) => (v.skip ? null : v.amt)], run: ["연속 일수", 1, (i, v) => `<b>${Math.abs(v.trend.run)}거래일${v.trend.runopen ? " 이상" : ""}</b>`],
  sample: ["비교한 거래", 1, (i, v) => `<span title="직전 거래일 / 기준 거래일">${n0(v.trades_before)} / ${n0(v.trades)}건</span>`], cover: ["같은 규격 물량", 1, (i, v) => (v.cover * 100).toFixed(0) + "%"], days: ["최근 흐름", 0, (i, v) => spark(v.days)], note: ["안내", 0, (i, v) => `<small>${esc(v.skip ? "비교 제외: " + v.skip : "")}</small>`],
};
const itemTable = (L, cols, sort) => `<div class="scroll"><table class="tight"><thead><tr>${cols.map((k) => { const [t, n, , f] = COL[k], on = sort?.[0] === k; return `<th class="${n ? "n" : ""} c-${k}" ${on ? `aria-sort="${sort[1] < 0 ? "descending" : "ascending"}"` : ""}>${sort && f ? btn(t + (on ? (sort[1] < 0 ? " ▼" : " ▲") : ""), "lsort", k, "th") : t}</th>`; }).join("")}</tr></thead><tbody>${L.map(([i, v], n) => `<tr data-open="${esc(toURL(fresh(i)))}">${cols.map((k) => `<td class="${COL[k][1] ? "n" : k === "note" ? "wraps" : ""} c-${k}">${COL[k][2](i, v, n)}`).join("")}</tr>`).join("") || `<tr><td colspan="${cols.length}">해당하는 품목이 없습니다. 이날 경매가 없던 품목은 위 검색창에서 찾아 주세요.</tr>`}</tbody></table></div>`;
// 과일·채소 같은 묶음을 먼저, 공공데이터의 분류는 묶음을 골랐을 때만 펼친다
const catChips = (view, cat, extra = "") => {
  const at = cat ? Object.values(home.items).find((v) => v.cat === cat)?.group : S.kind, L = itemsOf("all"), sub = [...new Set(L.filter(([, v]) => (["farm", "fish", "all"].includes(at) ? inKind(v, at) : v.group === at)).sort((a, b) => b[1].amount - a[1].amount).map(([, v]) => v.cat))], U = (k) => `?view=${view}${extra}${k === "farm" ? "" : "&kind=" + k}`;
  return `<div class="row chips cats">${["farm", "fruit", "veg", "mush", "grain", "herb", "etc", "sea", "fish", "all"].filter((k) => (k === "sea" ? at === k : ["farm", "fish", "all"].includes(k) || L.some(([, v]) => v.group === k))).map((k) => goA(U(k), KINDS[k], "", k === at ? 'aria-current="true"' : "")).join("")}</div>${sub.length > 1 ? `<details class="subcat" ${cat || !["farm", "fish", "all"].includes(at) ? "open" : ""}><summary>세부 분류</summary><div class="row chips cats">${sub.map((c) => goA(`?view=${view}${extra}&cat=${encodeURIComponent(c)}`, esc(catName(c)), "", c === cat ? 'aria-current="true"' : "")).join("")}</div></details>` : ""}`;
};
const kindQ = () => (S.kind && S.kind !== "farm" ? "&kind=" + S.kind : "");
let listQ = "";
function listRows() {
  const q = Core.bare(listQ), cho = /^[ㄱ-ㅎ]+$/.test(q), f = S.view === "list" && COL[S.sort][3], d = S.dir, by = ([, a], [, b]) => { const x = f(a), y = f(b); return x == null || y == null ? (x == null) - (y == null) : typeof x === "string" ? d * x.localeCompare(y, "ko") : d * (x - y); };
  const L = f ? itemsOf(S.kind, S.cat).sort(by) : ranked(S.sort, S.kind, S.cat); return q ? L.filter(([, v]) => (cho ? Calc.chosung(v.name) : Core.bare(v.name)).includes(q)) : L;
}
const LISTCOLS = ["item", "cat", "price", "same", "avg", "kg", "vol", "amount", "trades", "days", "note"], PRICECOLS = ["no", "item", "price", "same", "avg", "raw", "kg", "sample", "cover", "days"], AMTCOLS = ["no", "item", "amt", "amount", "price", "same", "kg", "vol", "sample", "days"], VOLCOLS = ["no", "item", "vol", "kg", "price", "same", "amount", "sample", "days"];
const RANKCOLS = { up: PRICECOLS, down: PRICECOLS, volup: VOLCOLS, voldn: VOLCOLS, amount: ["no", "item", "amount", "price", "same", "avg", "kg", "vol", "trades", "days"], amtup: AMTCOLS, amtdn: AMTCOLS, runup: ["no", "item", "run", ...PRICECOLS.slice(2)], rundn: ["no", "item", "run", ...PRICECOLS.slice(2)], swing: ["no", "item", "swing", "price", "same", "avg", "kg", "sample", "cover", "days"] };
function drawListRows() { const L = listRows(), rank = S.view === "rank"; $("#ltable").innerHTML = (rank && !home.prev && S.sort !== "amount" ? `<p class="alert l2">${noCompare()}</p>` : "") + itemTable(L, rank ? RANKCOLS[S.sort] : LISTCOLS, rank ? null : [S.sort, S.dir]) + `<p class="note" style="margin:8px 0">${L.length}개 품목${listQ ? ` · '${esc(listQ)}' 찾기` : ""}</p>`; }
const finderBox = () => `<input type="search" id="lq" placeholder="품목 이름 찾기" aria-label="품목 이름 찾기" value="${esc(listQ)}" style="width:170px">${btn("CSV 저장", "listcsv")}`;
// 현황판에서 분류를 눌러 온 화면. 홈과 같은 board 값을 그대로 적는다
function groupLine() { const b = home.board, g = S.kind === "all" ? b : b?.groups.find((x) => x.key === S.kind); return !g || S.cat ? "" : `<p class="qsum" id="gline"><b>${KINDS[S.kind]}</b> · 거래 품목 ${g.items}개 · 거래대금 ${eok(g.amount)} · 거래량 ${ton(g.kg)} · ${n0(g.trades)}건${g.nokg ? ` <small>(kg 환산 불가 ${g.nokg}건은 거래량과 아래 표에서 제외)</small>` : ""}</p>`; }
function drawList() {
  const rest = S.kind !== "farm" ? [] : [...PAGES].filter((u) => /^item\/[^/]+\/$/.test(u)).map((u) => u.split("/")[1]).filter((i) => !home.items[i] && ix.items[i] && (!S.cat || ix.items[i].cat === S.cat));
  meta(`${catName(S.cat) || "농산물"} 도매시장 시세`, `${home.day} 전국 도매시장 경매의 ${catName(S.cat) || "농산물"} 품목별 평균가격과 직전 거래일 대비 등락률, 거래량.`, "?view=list" + (S.cat ? "&cat=" + encodeURIComponent(S.cat) : ""), S.kind !== "farm" || S.sort !== "amount" || S.dir > 0);
  $("#page").innerHTML = `<section><div class="row"><h1>${esc(catName(S.cat) || KINDS[S.kind])} ${S.kind === "farm" || S.cat ? "시세" : "전체 시세"}</h1><span class="sub">${md(home.day)} 경매${home.prev ? ` · ${md(home.prev)}과 비교` : ""}</span><span class="gap"></span>${finderBox()}</div>${groupLine()}${catChips("list", S.cat)}<div id="ltable"></div>${rest.length ? `<p class="note">이날은 경매가 없던 품목: ${rest.map((i) => itemLink(i, esc(ix.items[i].name))).join(", ")}</p>` : ""}${rule()}</section>`; drawListRows();
}
function drawRank() {
  const [t, , , how] = RANKS[S.sort]; meta(`농산물 ${t} 순위`, `${home.day} 전국 도매시장 경매 ${t} 순위(${how}). 거래가 적거나 규격이 달라진 품목은 사유와 함께 순위에서 제외합니다.`, `?view=rank&sort=${S.sort}`, S.kind !== "farm" || !!S.cat);
  $("#page").innerHTML = `<section>${subTabs("rank")}<div class="row"><h1>시세 순위</h1><span class="sub">${home.prev ? `${md(home.prev)} → ` : ""}${md(home.day)} 경매 · ${how}</span><span class="gap"></span>${finderBox()}</div><div class="ranktabs">${Object.entries(RANKS).map(([k, r]) => goA(`?view=rank&sort=${k}${kindQ()}${S.cat ? "&cat=" + encodeURIComponent(S.cat) : ""}`, r[0], "", k === S.sort ? 'aria-current="true"' : "")).join("")}</div>${catChips("rank", S.cat, "&sort=" + S.sort)}<div id="ltable"></div></section>${rule(true)}`; drawListRows(); toHash();
}
// 순위 기준과 제외한 품목. 숨기지 않고 이유와 함께 센다
function rule(open) {
  const L = itemsOf(S.kind), out = L.filter(([, v]) => v.skip), why = {}, tag = open ? "section" : "div"; for (const [, v] of out) { const k = v.skip.replace(/\(.*|\s*\d+%뿐$/, "").trim(); why[k] = (why[k] || 0) + 1; }
  return `<${tag} id="rule"><details ${open ? "open" : ""}><summary><b>순위 산정 기준</b> <span class="sub">대상 ${L.length - out.length}개, 제외 ${out.length}개</span></summary><ul class="plainlist"><li><b>가격 등락</b>은 두 거래일에 모두 거래된 동일 조건(시장·법인·품종·중량·등급·크기·포장)의 거래만 비교합니다. 전체 평균의 등락과 다를 수 있습니다.</li><li><b>거래량</b>은 두 날 모두 경매한 법인끼리 비교합니다.</li><li><b>평균가격</b>은 경매금액 합계 ÷ 중량 합계입니다(kg당). 취소로 확인된 거래는 제외합니다.</li><li><b>7거래일 평균 대비</b>는 기준일을 제외한 이전 7거래일의 합계를 같은 규격끼리 비교합니다.</li><li>두 날 각각 거래 ${home.rule.trades}건·${home.rule.amount / 1e4}만원 이상, 두 날 모두 경매한 법인 ${home.rule.corps}곳 이상, 같은 규격으로 비교 가능한 물량이 ${home.rule.cover * 100}% 이상인 품목만 순위에 포함합니다. 등락이 ±${FLAT}%보다 작으면 보합입니다.</li></ul><p class="note">제외 사유: ${Object.entries(why).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${esc(k.replace("같은 규격으로 짝지은 물량이", "같은 규격 비교 물량 부족"))} ${n}개`).join(", ")}</p>${open ? `<div class="scroll" style="max-height:300px"><table class="tight"><thead><tr><th>제외한 품목<th class="n">전체 평균 등락<th class="n">직전 / 기준일 거래<th>제외 사유</tr></thead><tbody>${out.sort((a, b) => b[1].amount - a[1].amount).map(([i, v]) => `<tr><td>${itemLink(i, dupName(i, v))}<td class="n sub">${v.raw == null ? "—" : signed(v.raw, (x) => x.toFixed(1)) + "%"}<td class="n">${n0(v.trades_before || 0)} / ${n0(v.trades)}건<td>${esc(v.skip.replace(/같은 규격으로 짝지은 물량이 \d+%뿐/, `같은 규격 비교 물량 ${(v.cover * 100).toFixed(1)}%`))}</tr>`).join("")}</tbody></table></div>` : ""}</details></${tag}>`;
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
  return `<div class="scroll"><table class="tight mtab"><thead><tr><th>시장<th class="n">거래금액<th class="n">거래량${full ? '<th class="n">품목<th class="n">법인' : ""}<th>주요 품목<th class="n" title="직전 거래일과 같은 규격끼리">가격 변화<th class="n" title="두 날 모두 경매한 법인끼리">거래량 변화<th>자료 상태</tr></thead><tbody>${L.map(([m, v]) => { const u = `?view=market&market=${m}`; return `<tr data-open="${u}"><td>${goA(u, `<b>${esc(ix.market_names[m])}</b>`)}<td class="n p">${eok(v.amount)}<td class="n">${ton(v.kg)}${full ? `<td class="n">${v.items}개<td class="n">${v.corps}곳` : ""}<td>${v.top.map((i) => itemLink(i, esc(home.items[i].name), { market: [m] })).join(", ")}<td class="n">${v.same == null ? dash(`같은 규격으로 비교 가능한 물량이 ${(v.cover * 100).toFixed(0)}%이거나 표본이 부족하여 비교하지 않음`) : arrow(v.same)}<td class="n">${v.vol == null ? dash("직전 거래일에 거래한 법인이 없음") : arrow(v.vol)}<td>${st(marketState(m), (ix.days[home.day].absent[m] || []).join(", "))}</tr>`; }).join("")}</tbody></table></div>`;
}
function drawMarkets() {
  const L = marketL(); meta(`전국 도매시장별 농산물 시세`, `${home.day} 전국 공영도매시장 ${L.length}곳의 경매금액, 거래량, 주요 품목과 직전 거래일 대비 변화.`, "?view=markets", false);
  $("#page").innerHTML = `<section><div class="row"><h1>시장별 시세</h1><span class="sub">${md(home.day)} 농산물 경매${home.prev ? ` · ${md(home.prev)}과 비교` : ""}</span></div>${marketTable(L, true)}<p class="note" style="margin-top:10px">가격 변화는 같은 규격끼리, 거래량 변화는 두 날 모두 경매한 법인끼리 비교한 값입니다. 비교할 거래가 부족하면 —로 표시합니다.</p><details class="covers"><summary>시장별 수집 상태</summary>${coverList()}</details></section><section><h2>같은 품목을 시장끼리 비교</h2><div class="chips" style="margin-top:10px">${ranked("amount").slice(0, 14).map(([i, v]) => goA(toURL({ ...fresh(i), focus: true, by: "market" }), esc(v.name))).join("")}</div></section>`;
}

// ── 시세 분석: 이어진 최근 거래일에서 찾은 특징 [제목, 비교한 방법, 값, 해당하는가, 방향, 근거] ──
const cov7 = (v) => `같은 규격 물량 ${(v.trend.avg.cover * 100).toFixed(0)}%`, runOf = (v) => `${Math.abs(v.trend.run)}거래일${v.trend.runopen ? " 이상" : ""} 연속`, dayN = (v) => `${v.trend.peak.days}일과 비교`, corpN = (v) => `법인 ${v.trend.volavg.corps}곳`;
const STAT = {
  avghi: ["7거래일 평균보다 높은 품목", "", avgOf7, (v) => avgOf7(v) >= FLAT, -1, cov7], avglo: ["7거래일 평균보다 낮은 품목", "", avgOf7, (v) => avgOf7(v) !== null && avgOf7(v) <= -FLAT, 1, cov7],
  high: ["비교한 날보다 모두 높은 품목", "최근 7거래일 기준 · 가격 차이는 값이 가장 비슷한 날과 비교", (v) => v.trend.peak?.gap, (v) => v.trend.peak?.hit === "high", -1, dayN], low: ["비교한 날보다 모두 낮은 품목", "최근 7거래일 기준 · 가격 차이는 값이 가장 비슷한 날과 비교", (v) => v.trend.peak?.gap, (v) => v.trend.peak?.hit === "low", 1, dayN],
  runup: ["연속 상승 품목", "", (v) => v.same, (v) => v.trend.run >= 2, -1, runOf], rundown: ["연속 하락 품목", "", (v) => v.same, (v) => v.trend.run <= -2, 1, runOf],
  volhi: ["평소보다 많이 거래된 품목", "평소에도 거래한 법인의 이전 7거래일 하루 평균과 비교", (v) => v.trend.volavg?.pct, (v) => v.trend.volavg?.pct > 0, -1, corpN], vollo: ["평소보다 적게 거래된 품목", "평소에도 거래한 법인의 이전 7거래일 하루 평균과 비교", (v) => v.trend.volavg?.pct, (v) => v.trend.volavg?.pct < 0, 1, corpN],
};
const statOpen = new Set();
function drawStats() {
  const H = home.prev || !fixed?.[1].prev ? home : fixed[1];          // 오늘을 견줄 앞날이 없으면 마지막으로 분석할 수 있는 날로
  const at = mem.last || { item: "08-04" in ix.items ? "08-04" : ranked("amount")[0][0], cond: { trade: ["경매"] } }, to = (x) => toURL({ ...fresh(at.item), cond: at.cond, focus: true, ...x }), name = favName({ s: at, text: "" }).name, base = Object.entries(H.items).filter(([, v]) => inKind(v, "farm") && !v.skip);
  meta(`농산물 시세 분석`, `${H.day} 도매시장 경매에서 최근 평균보다 상승하거나 하락한 품목, 최고·최저, 연속 상승·하락, 거래량이 크게 달라진 품목.`, "?view=stats", false);
  $("#page").innerHTML = `<section>${subTabs("stats")}<div class="row"><h1>시세 분석</h1><span class="sub">${md(H.chain[0])}~${md(H.day)} ${H.chain.length}거래일 · 농산물 경매 · 가격은 같은 규격끼리 비교</span></div>${H === home ? "" : `<p class="alert l2" style="margin-top:10px"><b>${md(home.day)} 시세는 아직 분석할 수 없습니다.</b> ${noCompare()} 그때까지 마지막으로 분석할 수 있는 거래일인 ${md(H.day)} 기준으로 표시합니다.</p>`}<p class="row chips" style="margin-top:10px"><span class="sub">${esc(name)} 직접 분석</span>${[["시장·법인 비교", {}], ["같은 규격끼리 비교", { mode: "same" }], ["품종·규격 분석", { tab: "spec" }], ["가격분포", { tab: "dist" }], ["내 낙찰가격 평가", { tab: "mine" }], ["실수령액 비교", { tab: "net" }]].map(([t, x]) => goA(to(x), t)).join("")}</p></section>
  <section><h2>${md(H.day)} 시장 브리핑</h2><ul class="say two" id="anal">${Core.brief(H).slice(0, 9).map((x) => `<li>${goA(x.view || toURL(fresh(x.item)), esc(x.text))}<small>${esc(x.basis)}</small></li>`).join("")}</ul></section>
  <div class="stats">${Object.entries(STAT).map(([k, [t, how, f, ok, dir, ev]]) => {
    const run = k.startsWith("run"), L = base.filter(([, v]) => v.trend && ok(v)).sort((a, b) => (run && Math.abs(b[1].trend.run) - Math.abs(a[1].trend.run)) || dir * (f(a[1]) - f(b[1]))), all = statOpen.has(k), can = base.some(([, v]) => v.trend && f(v) != null);          // 계산하지 못한 것과 해당 품목이 없는 것을 가른다
    return `<section id="${k}"><h2>${t}${can ? ` <small>${L.length}개</small>` : ""}</h2>${how ? `<p class="sub">${how}</p>` : ""}${L.length ? `<table class="tight"><thead><tr><th>품목<th class="n">평균(kg당)<th class="n">${run ? "직전 대비" : k.startsWith("vol") ? "거래량 차이" : "가격 차이"}<th class="n">근거</tr></thead><tbody>${(all ? L : L.slice(0, 7)).map(([i, v]) => `<tr data-open="${esc(toURL(fresh(i)))}"><td class="wraps">${itemLink(i, `<b>${dupName(i, v)}</b>`)}<td class="n">${won(v.price)}<td class="n">${arrow(f(v))}<td class="n"><small>${ev(v)} · ${n0(v.trades)}건</small></tr>`).join("")}</tbody></table>${L.length > 7 ? btn(all ? "접기" : `${L.length}개 모두 보기`, "statmore", k, "link") : ""}` : `<p class="empty sub">${can ? "해당하는 품목이 없습니다." : k.startsWith("vol") && early(H.day) ? "전국 자료가 거의 모이는 11시 이후 표시합니다." : `비교할 거래일이 부족합니다. 이어진 거래일 ${H.chain.length}일을 확보했습니다.`}</p>`}</section>`; }).join("")}</div>`; toHash();
}

// ── 품목 화면 아래: 하루 한 값으로 본 1년 넘는 흐름(scripts/build_history.py). 화면 가까이 왔을 때만 받는다 ──
const longs = new Map(); let span6 = 365, watch;
const longMarket = () => (S.cond.market?.length === 1 ? S.cond.market[0] : null);
async function getLong(item) { if (!longs.has(item)) longs.set(item, Object.assign({}, ...(await Promise.all(Source.long(ix, item).map(async (u) => { const r = await fetch(u); if (!r.ok) throw Error(r.status); return r.json(); }))))); }
// {날짜: {시장: {품종: [kg, 금액]}}} → Core.long·compare가 읽는 {날짜: {u, q, a, m}}
function longDays(item, vars) {
  const out = {}; for (const [d, x] of Object.entries(longs.get(item))) { const o = (out[d] = { u: "kg", q: 0, a: 0, m: {} }); for (const [m, y] of Object.entries(x)) { const t = [0, 0]; for (const [v, [q, a]] of Object.entries(y)) if (!vars || vars.includes(v)) { t[0] += q; t[1] += a; } if (t[0]) { o.m[m] = t; o.q += t[0]; o.a += t[1]; } } }
  return out;
}
// 최근 7일 평균과 364일 전(같은 요일) 7일 평균. 두 쪽 모두 사흘 이상 거래가 있어야 한다
function yearAgo(R) { const to = R.at(-1).d, avg = (b) => { const L = R.filter((r) => r.d > shift(b, -7) && r.d <= b); return L.length < 3 ? null : L.reduce((s, r) => s + r.a, 0) / L.reduce((s, r) => s + r.kg, 0); }, now = avg(to), was = avg(shift(to, -364)); return now && was ? { now, was, pct: rate(now, was) } : null; }
function drawLong() {
  const el = $("#long"), item = S.item, here = () => S.item === item && S.view === "item"; watch?.disconnect(); if (longs.has(item)) return longBox(el, item, longMarket());
  if (el.dataset.baked) delete el.dataset.baked; else el.innerHTML = '<h2>긴 기간 흐름</h2><p class="wait">긴 기간 자료를 불러오는 중입니다…</p>';
  watch = new IntersectionObserver(async (e, me) => {
    if (!e.some((x) => x.isIntersecting)) return; me.disconnect();
    try { await getLong(item); } catch { if (here()) el.innerHTML = `<h2>긴 기간 흐름</h2><p>긴 기간 자료를 불러오지 못했습니다. ${btn("다시 불러오기", "longagain", "", "link")}</p>`; return; }
    if (here()) drawLong();
  }, { rootMargin: "300px" }); watch.observe(el);
}
const longName = (item) => ix.items[item].name + (S.cond.variety ? " " + S.cond.variety.map((v) => nameOf("variety", v)).join("·") : "");
function longBox(el, item, mk) {
  const L = Core.long(longDays(item, S.cond.variety), span6, mk), all = Core.long(longDays(item, S.cond.variety), 9999, mk), ya = all && yearAgo(all.rows), where = mk ? esc(ix.market_names[mk]) : "전국", name = esc(longName(item));
  const head = `<div class="row"><h2>${name} 긴 기간 흐름</h2><span class="sub">${where} · 경매 · ${S.cond.variety ? "" : "전체 품종 · "}규격을 나누지 않은 kg당 평균</span><span class="gap"></span><span class="seg" role="group" aria-label="긴 기간">${[[90, "3개월"], [180, "6개월"], [365, "1년"], [9999, "전체"]].map(([n, t]) => btn(t, "longspan", n, "leg", `aria-pressed="${span6 === n}"`)).join("")}</span>${L ? btn("CSV", "longcsv", "", "leg") : ""}</div>`;
  if (!L) { el.innerHTML = `${head}<p class="empty sub">${where}에는 이 기간에 kg으로 환산할 수 있는 경매 자료가 없습니다.</p>`; return; }
  const R = L.rows; el.innerHTML = `${head}<div class="longgrid"><div id="lplot"></div><div><dl class="facts"><div><dt>마지막 거래일<dd>${md(L.now.d)} <b>${won(L.now.p)}</b></div><div><dt>기간 평균<dd><b>${won(L.avg)}</b></div><div><dt>평균과의 차이<dd>${arrow(rate(L.now.p, L.avg))}</div><div><dt>최고가<dd>${md(L.high.d)} <b>${won(L.high.p)}</b></div><div><dt>최저가<dd>${md(L.low.d)} <b>${won(L.low.p)}</b></div>${L.below == null ? "" : `<div><dt>현재 위치<dd>${R.length}거래일 중 <b>${L.below.toFixed(0)}%</b>의 날보다 높음</div>`}<div><dt>1년 전 같은 때<dd>${ya ? `${arrow(ya.pct)}<br><small>최근 7일 평균 ${won(ya.now)}, 1년 전 ${won(ya.was)}</small>` : "<small>비교할 자료 없음</small>"}</div></dl><div class="scroll"><table class="tight"><thead><tr><th>월<th class="n">kg당 평균<th class="n">물량<th class="n">거래일</tr></thead><tbody>${L.months.toReversed().map((m) => `<tr><td>${m.month.slice(0, 4)}년 ${+m.month.slice(5)}월<td class="n">${won(m.a / m.kg)}<td class="n">${ton(m.kg)}<td class="n">${m.n}일</tr>`).join("")}</tbody></table></div></div></div><p class="note">선택한 규격과 당일 잠정값은 반영하지 않아 위쪽 추이와 값이 다를 수 있습니다. 고가 ${S.cond.variety ? "규격" : "품종"}의 비중이 큰 달은 높게 나타날 수 있습니다.${L.short ? " 선택한 기간보다 자료가 짧습니다." : ""}</p>`;
  const box = $("#lplot"), W = Math.max(300, box.clientWidth), H = innerWidth < 1180 ? 190 : 290, V = 50, P = 62, ps = R.map((r) => r.p), raw = (Math.max(...ps) - Math.min(...ps)) / 3 || Math.max(...ps) / 4, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((x) => x * mag).find((x) => x >= raw), lo = Math.max(0, Math.floor(Math.min(...ps) / step) * step), hi = Math.ceil(Math.max(...ps) / step) * step, t0 = Date.parse(R[0].d), t1 = Date.parse(L.now.d), X = (d) => P + 6 + ((Date.parse(d) - t0) / (t1 - t0 || 1)) * (W - P - 14), Y = (v) => 14 + ((hi - v) / (hi - lo || 1)) * (H - 24), top = Math.max(...R.map((r) => r.kg)), bw = Math.max(1, Math.min(10, ((W - P) / R.length) * 0.6)), g = [];
  for (let v = lo; v <= hi + step / 9; v += step) g.push(`<line x1="${P}" x2="${W}" y1="${Y(v)}" y2="${Y(v)}" stroke="#e1e7e4"/><text x="${P - 8}" y="${Y(v) + 4}" text-anchor="end">${n0(v)}</text>`);
  for (const r of R) g.push(`<rect x="${X(r.d) - bw / 2}" y="${H + V - (r.kg / top) * (V - 6)}" width="${bw}" height="${(r.kg / top) * (V - 6)}" fill="#b5cabf"/>`); g.push(`<polyline points="${R.map((r) => `${X(r.d).toFixed(1)},${Y(r.p).toFixed(1)}`).join(" ")}" fill="none" stroke="#116447" stroke-width="2"/>`);
  for (const [r, t, dy] of [[L.high, "최고", -7], [L.low, "최저", 17], [L.now, ""]]) g.push(`<circle cx="${X(r.d)}" cy="${Y(r.p)}" r="4" fill="#116447" stroke="#fff" stroke-width="1.5"/>${t && R.length > 2 ? `<text class="v" x="${Math.min(W - 46, Math.max(P + 46, X(r.d)))}" y="${Y(r.p) + dy}" text-anchor="middle">${t} ${n0(r.p)}</text>` : ""}`);
  [...new Set(R.map((r) => r.d.slice(0, 7)))].map((m) => R.find((r) => r.d.startsWith(m)).d).reduce((a, d) => (a.length && X(d) - X(a.at(-1)) < 52 ? a : [...a, d]), []).forEach((d) => g.push(`<text x="${Math.min(W - 24, X(d))}" y="${H + V + 17}" text-anchor="middle">${span6 > 90 ? `${d.slice(2, 4)}.${d.slice(5, 7)}` : d.slice(5)}</text>`));
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H + V + 22}" height="${H + V + 22}" role="img" aria-label="${name} ${span6 > 999 ? "전체 기간" : `최근 ${span6}일`} kg당 평균가격과 거래량. 월별 표에서 숫자를 볼 수 있습니다">${g.join("")}<line x1="${P}" x2="${W}" y1="${H + V}" y2="${H + V}" stroke="#8b9a94"/><text x="${P - 8}" y="${H + V - 2}" text-anchor="end">물량</text><line id="lcross" y1="8" y2="${H + V}" stroke="#18231f" visibility="hidden"/></svg>`;
  const svg = box.firstChild; svg.onpointermove = (e) => { const b = svg.getBoundingClientRect(), x = ((e.clientX - b.left) / b.width) * W, r = R.reduce((a, y) => (Math.abs(X(y.d) - x) < Math.abs(X(a.d) - x) ? y : a)), c = $("#lcross"); c.setAttribute("x1", X(r.d)); c.setAttribute("x2", X(r.d)); c.setAttribute("visibility", "visible"); tip(e, `<b>${r.d} (${dow(r.d)})</b><table><tr><td>kg당 평균<td>${won(r.p)}</tr><tr><td>거래량<td>${ton(r.kg)}</tr><tr><td>거래금액<td>${eok(r.a)}</tr></table>`); }; svg.onpointerleave = () => { tipOff(); $("#lcross")?.setAttribute("visibility", "hidden"); };
}
function longCSV() {
  const mk = longMarket(), L = Core.long(longDays(S.item, S.cond.variety), span6, mk), n = longName(S.item), w = mk ? ix.market_names[mk] : "전국";
  download(`${n}_${w}_긴기간흐름_${span6 > 999 ? "전체" : span6 + "일"}_${L.now.d}`, Calc.csv([["거래일", "품목", "시장", "kg당 평균(원)", "거래량(kg)", "거래금액(원)", "안내"], ...L.rows.map((r) => [r.d, n, w, r.p, r.kg, r.a, "경매원천 확정 자료. 규격 구분 없음"])]), "text/csv;charset=utf-8"); toast(`CSV ${L.rows.length}행을 저장했습니다`);
}

// ── 자주 묻는 것에 숫자로 답하는 글. 값과 자료 상태에 따라 문장이 달라지고, 자료가 모자란 물음은 아예 적지 않는다. 원인·전망은 쓰지 않는다 ──
const shortName = () => M.item.name + (S.cond.variety?.length === 1 ? " " + nameOf("variety", S.cond.variety[0]) : ""), diffText = (x, up = "올랐습니다", down = "내렸습니다") => (Math.abs(x) < FLAT ? "거의 같습니다" : `${Math.abs(x).toFixed(1)}% ${x > 0 ? up : down}`);
function drawStory() {
  const el = $("#story"); el.innerHTML = ""; if (!M.day || S.focus) return;
  const s = M.head, v = M.v(s), sp = M.sp(s), mk = S.cond.market?.length === 1 ? S.cond.market[0] : null, where = mk ? `${esc(ix.market_names[mk])} 도매시장` : S.cond.market ? "선택한 시장" : "전국 도매시장", name = esc(shortName()), now = within(M.sel, M.day), p = M.prev && M.byDay.get(M.prev), pv = M.v(p), out = [], J = (w, pair) => Core.josa(w, pair).slice(w.length), add = (q, ...a) => (a = a.filter(Boolean)).length && out.push(`<h3>${q}</h3><p>${a.join(" ")}</p>`), W = M.packOK ? "상자" : "kg", much = (x) => (M.packOK ? x.qty : x.kg || x.qty);
  if (v == null) return; const by = (d) => Calc.group(now, [d]).map((x) => ({ x, s: Calc.stats(x.sel) })).filter((o) => o.s.trades >= 30 && M.v(o.s) != null).sort((a, b) => much(b.s) - much(a.s)), list = (L) => L.map((o) => `${esc(o.n)} ${won(M.v(o.s))}`).join(", ");
  add(`${name} 도매가격은 얼마인가요?`, `${M.day} (${dow(M.day)}) ${where} ${tradeText(S.cond)}에서 ${esc(M.per)} 평균 <b>${won(v)}</b>에 거래되었습니다.`, s.trades >= 30 && sp && `거래의 중앙 50% 구간은 ${n0(sp.q25)}~${won(sp.q75)} 사이였습니다.`, s.trades < 30 && `거래가 ${s.trades}건으로 표본이 부족하여 거래 1~2건에 따라 평균이 크게 달라질 수 있습니다.`);
  const a7 = M.back(7), order = M.run.map((d) => M.v(M.byDay.get(d))).filter((x) => x != null), high = order.filter((x) => x > v).length, fair = !M.mt || M.mt.cover >= COVER;          // 규격 구성이 달라진 날의 평균은 7일 평균과도 비교하지 않는다
  if (pv != null && p.trades >= 5) add("이전 거래일보다 상승했나요?", M.mt && M.mt.cover >= COVER ? `직전 거래일 ${md(M.prev)}과 같은 규격끼리 비교하면 ${diffText(M.mt.pct)}. 전체 평균은 ${won(pv)}에서 ${won(v)}이 되었습니다.` : M.mt ? `전체 평균은 ${md(M.prev)} ${won(pv)}에서 ${won(v)}이 되었지만, 거래된 품종과 규격이 달라져 이 차이를 시세 변화로 볼 수 없습니다.` : `직전 거래일 ${md(M.prev)} ${won(pv)}과 비교하면 ${diffText(rate(v, pv))}.`, fair && a7.n === 7 && `최근 7거래일 평균 ${won(M.v(a7.stat))}과 비교하면 ${diffText(rate(v, M.v(a7.stat)), "높습니다", "낮습니다")}.`, fair && s.trades >= 30 && order.length >= 7 && (high === 0 ? `최근 연속 ${order.length}거래일 중 평균이 가장 높은 날입니다.` : high === order.length - 1 ? `최근 연속 ${order.length}거래일 중 평균이 가장 낮은 날입니다.` : `최근 연속 ${order.length}거래일 중 ${high + 1}번째로 높습니다.`));
  if (mk) { const c = { ...S.cond }; delete c.market; delete c.corp; const all = Calc.stats(within(Calc.pick(M.all, c), M.day)), av = M.v(all); if (av != null && all.count.market > 1) add(`전국 평균과 비교하면 어떤가요?`, `같은 날 전국 평균 ${won(av)}과 비교하면 ${diffText(rate(v, av), "높습니다", "낮습니다")}.`, `이곳의 물량은 전국 ${name} 경매의 ${((much(s) / much(all)) * 100).toFixed(1)}%입니다.`, s.mixed.some((k) => Calc.SPEC[k]) && "품종과 등급 구성은 맞추지 않은 비교입니다."); }
  else { const L = by("market").map((o) => ({ ...o, n: o.x.name.market })), r = [...L].sort((a, b) => M.v(b.s) - M.v(a.s)), at = (o) => goA("?view=market&market=" + o.x.key.market, esc(o.n)); if (L.length > 1) add("어느 도매시장 가격이 높은가요?", `30건 이상 거래된 ${L.length}곳의 평균은 ${n0(M.v(r.at(-1).s))}~${won(M.v(r[0].s))}이고, ${at(r[0])}${J(r[0].n, "이가")} 가장 높고 ${at(r.at(-1))}${J(r.at(-1).n, "이가")} 가장 낮았습니다.`, `물량이 가장 많은 곳은 ${at(L[0])}(${((much(L[0].s) / much(s)) * 100).toFixed(0)}%, 평균 ${won(M.v(L[0].s))})입니다.`, s.mixed.some((k) => Calc.SPEC[k]) && "품종과 등급 구성은 맞추지 않은 비교입니다."); }
  const G = by("grade").filter((o) => o.x.name.grade !== "표시 없음").slice(0, 4).map((o) => ({ ...o, n: o.x.name.grade })); if (sp && s.trades >= 10) add("최고가와 최저가는 얼마나 차이 나나요?", `${esc(M.per)} 최고 ${won(sp.max)}, 최저 ${won(sp.min)}입니다.`, s.trades >= 30 && `양끝 10%를 제외하면 ${n0(sp.q10)}~${won(sp.q90)} 사이에서 거래되었습니다.`, G.length > 1 && `등급별 평균은 ${list(G)}입니다.`);
  const gone = ix.days[M.day].missing.length || goneOf(M.day); if (p) add("거래량은 늘었나요?", `이날 ${n0(much(s))}${W}, ${n0(s.trades)}건이 거래되었습니다.`, ((x) => x != null && `두 거래일 모두 거래한 법인끼리 비교하면 직전 거래일보다 ${diffText(x, "많습니다", "적습니다")}.`)(volChange()), !mk && gone > 0 && "이날 자료가 들어오지 않은 법인이 있어 실제 거래량은 이보다 많을 수 있습니다.");
  const V = S.cond.variety ? [] : by("variety").filter((o) => !["기타", "품종 미구분"].includes(o.x.name.variety) && o.x.name.variety !== M.item.name && much(o.s) / much(s) >= 0.01).slice(0, 4); if (V.length > 1) add(`${name}${J(name, "은는")} 어떤 품종이 많이 거래되나요?`, `${mk ? "이 시장에서 " : ""}물량은 ${V.map((o) => `${goA(toURL(fresh(S.item, { variety: [o.x.key.variety] })), esc(o.x.name.variety))}(${((much(o.s) / much(s)) * 100).toFixed(0)}%, 평균 ${won(M.v(o.s))})`).join(", ")} 순입니다.`);
  el.innerHTML = `<details><summary><h2>${mk ? esc(ix.market_names[mk]) + " " : ""}${name} 시세 설명</h2></summary>${out.join("")}</details><p class="note">${PAGES.has("method/") ? '<a href="method/">가격 산출 기준</a>' : "가격 산출 기준"}에 따라 계산한 도매시장 낙찰가격이며, 가게에서 사는 소비자가격이 아닙니다.</p>`;
}

// ── 관련 품목. 이 품목의 가장 최근 거래일에 실제로 거래된 것만 잇는다 ──
function drawRel() {
  const i = S.item, it = ix.items[i], last = M.all.at(-1), v = S.cond.variety?.length === 1 ? S.cond.variety[0] : null, vn = v ? nameOf("variety", v) : "", full = esc([it.name, vn].filter(Boolean).join(" ")), au = S.cond.trade ? { trade: S.cond.trade } : {}, keep = v ? { variety: [v] } : {}, link = (c, t, x = {}) => goA(toURL({ ...fresh(i), cond: { ...au, ...c }, ...x }), t), box = (t, L) => (L.length ? `<div><h3>${t}</h3><p class="chips">${L.join("")}</p></div>` : "");
  const top = (dim, cond, not) => (last ? [...Calc.options([last], cond, dim)].filter(([k, o]) => o.trades && k !== not).sort((a, b) => b[1].trades - a[1].trades) : []), V = top("variety", au, v).filter(([, o]) => !["기타", "품종 미구분"].includes(o.name) && o.name !== it.name).slice(0, 8), mk = top("market", { ...au, ...keep }, S.cond.market?.[0]).slice(0, 8), more = (dim, have, not) => [...PAGES].filter((u) => u.startsWith(`item/${i}/${dim}/`)).map((u) => u.split("/")[3]).filter((k) => k !== not && !have.has(k)), Vm = more("variety", new Set(V.map(([k]) => k)), v), mm = v ? [] : more("market", new Set(top("market", au).map(([k]) => k)), S.cond.market?.[0]),          // 이날 거래가 없었거나 순서가 뒤라 빠진 쪽도 이어 준다
    near = itemsOf(home.items[i]?.fish ? "fish" : "farm", it.cat).filter(([k]) => k !== i).sort((a, b) => b[1].amount - a[1].amount).slice(0, 8);
  $("#rel").innerHTML = `<h2>관련 시세</h2><div class="rel">${box(`${esc(it.name)} 품종별`, [...(v ? [link({}, `${esc(it.name)} 전체`)] : []), ...V.map(([k, o]) => link({ variety: [k] }, esc(o.name))), ...Vm.map((k) => link({ variety: [k] }, esc(it.vars[k] || k)))])}${box(`시장별 ${full}`, [...mk.map(([m, o]) => [m, o.name]), ...mm.map((m) => [m, ix.market_names[m]])].map(([m, t]) => link({ ...keep, market: [m] }, `${esc(t)} ${full}`)))}${S.focus ? box(`${full} 더 살펴보기`, [link(keep, "시장별 비교", { by: "market" }), link(keep, "같은 규격끼리 비교", { mode: "same" }), link(keep, "등급별 가격", { tab: "spec", dim: "grade" }), link(keep, "가격분포", { tab: "dist" }), link(keep, "상세 거래내역", { by: "full" })]) : ""}${box("비슷한 품목", near.map(([k, x]) => itemLink(k, esc(x.name))))}</div>`;
}
Object.assign(ACT, {
  statmore: (k) => { statOpen.has(k) ? statOpen.delete(k) : statOpen.add(k); const y = scrollY; drawStats(); scrollTo(0, y); }, listcsv: listCSV, rtcsv: () => retailCSV(), rtgroup: (k) => { rtG = k; drawRetail(); $(`#retail [data-act=rtgroup][data-x="${k}"]`)?.focus({ preventScroll: true }); }, stset: (x) => stSet(x),
  lsort: (k) => go({ sort: k, dir: S.sort === k ? -S.dir : COL[k][1] ? -1 : 1 }, "replace").then(() => $(`#ltable [data-x=${k}]`)?.focus({ preventScroll: true })), longspan: (n) => { span6 = +n; drawLong(); }, longgo: (n) => { span6 = +n; drawLong(); $("#long").scrollIntoView({ block: "start" }); }, longagain: drawLong, longcsv: longCSV, again: drawPage, rtside: (k) => go({ side: k }, "replace").then(() => $(`#retail [data-x=${k}]`)?.focus({ preventScroll: true })), rtsort: (k) => { rtSort.d = rtSort.k === k ? -rtSort.d : 1; rtSort.k = k; drawRetail().then(() => $(`#rtt [data-x=${k}]`)?.focus({ preventScroll: true })); }, reload: () => location.reload(),
});
