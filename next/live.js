// 당일 경매(잠정). scripts/live.py가 30분마다 올리는 live.json을 홈·시장·품목 화면 맨 앞에 보여 준다. 확정 자료와 계산을 섞지 않는다.
// 확정 자료가 그날까지 나오면 저절로 사라진다. 등급·크기는 이 자료에 없어 시장·품종·상자 무게로만 선택한다.
const LIVEMIN = 10, LIVEPAIR = 30;          // 평균을 내는 최소 건수, 등락을 내는 최소 건수
let live = null, liveSort = "amount", liveAll = false;
const LIVESORT = { amount: "거래금액 순", up: "상승 품목", down: "하락 품목" };
// 줄: [시장, 품종, 상자 kg, 건수, 상자, kg, 금액, 비교한 오늘, 비교한 앞 날, 비교한 kg]
function liveStat(rows) {
  const s = [0, 0, 0, 0, 0, 0, 0]; for (const r of rows) for (let i = 0; i < 7; i++) s[i] += r[i + 3]; const [n, box, kg, a, now, was, pair] = s;
  return { n, box, kg, a, avg: n >= LIVEMIN && kg ? a / kg : null, per: n >= LIVEMIN && box ? a / box : null, pct: n >= LIVEPAIR && was && pair / kg >= COVER ? (now / was - 1) * 100 : null, mk: new Set(rows.map((r) => r[0])).size };
}
const liveWt = (c) => (c.wt || []).map((x) => x.split("|")).map(([w, u]) => (u === "12" ? +w : NaN));          // 단위 12 = kg
const liveFor = (item, c) => (live.items[item]?.rows || []).filter((r) => (!c.market || c.market.includes(r[0])) && (!c.variety || c.variety.includes(r[1])) && (!c.wt || liveWt(c).includes(r[2])));
const liveOn = () => !!live && live.day > home.day, liveTime = (t) => (t ? `${t.slice(0, 10) === live.day ? "" : md(t.slice(0, 10)) + " "}${t.slice(11)} 낙찰까지` : ""), liveDay = () => (live.day === today() ? "오늘" : md(live.day));
const liveArrow = (s) => (s.pct == null ? dash(s.n < LIVEPAIR ? "비교할 거래가 적음" : "같은 조건의 거래가 절반이 안 됨") : arrow(s.pct)), liveWon = (x, s) => (x == null ? `<small title="${s.n}건">건수 적음</small>` : won(x)), liveTag = '<span class="st l2">잠정</span>';
const liveNote = () => `<p class="note">처음 낙찰된 값이라 이후 변경될 수 있습니다. 등급별 가격과 확정 시세는 다음 날 오전에 제공합니다.${live.dropped ? ` 자릿수가 틀린 것으로 보이는 전국 ${live.dropped}건은 제외했습니다.` : ""}</p>`;

function liveList(market) {
  const L = Object.entries(live.items).map(([i, v]) => [i, v, liveStat(market ? v.rows.filter((r) => r[0] === market) : v.rows)]).filter(([, , s]) => s.n), dir = { amount: 0, up: 1, down: -1 }[liveSort], ok = dir ? L.filter(([, , s]) => s.pct != null && s.n >= 50 && s.pct * dir >= FLAT) : L;
  ok.sort((a, b) => (dir ? dir * (b[2].pct - a[2].pct) : b[2].a - a[2].a)); const show = liveAll ? ok : ok.slice(0, 8), m = live.markets[market], where = market ? esc(ix.market_names[market]) + " " : "";
  if (market && !m) return "";
  return `<div class="row"><h2>${where}${liveDay()} 경매</h2>${liveTag}<span class="sub">${md(live.day)} · ${liveTime(market ? m[1] : live.until)} · ${market ? "" : `시장 ${Object.keys(live.markets).length}곳 · `}${n0(market ? m[0] : Object.values(live.markets).reduce((a, x) => a + x[0], 0))}건</span><span class="gap"></span>${seg("livesort", LIVESORT, liveSort)}</div>
  <div class="scroll"><table class="tight"><thead><tr><th>품목<th class="n">평균(kg당)<th class="n">${md(live.base)} 대비<th class="n">거래량<th class="n">거래금액${market ? "" : '<th class="n">시장'}</tr></thead><tbody>${show.map(([i, v, s]) => `<tr><td>${ix.items[i] ? itemLink(i, `<b>${esc(v.name)}</b>`, market ? { market: [market] } : {}) : esc(v.name)}<td class="n p">${liveWon(s.avg, s)}<td class="n">${liveArrow(s)}<td class="n">${ton(s.kg)}<td class="n">${eok(s.a)}${market ? "" : `<td class="n">${s.mk}곳`}</tr>`).join("") || `<tr><td colspan="6">아직 해당하는 품목이 없습니다.</tr>`}</tbody></table></div>
  <div class="row">${ok.length > 8 ? btn(liveAll ? "접기" : `${ok.length}개 모두 보기`, "liveall", "", "link") : ""}<p class="note">등락은 시장·법인·품종·상자 무게가 같은 거래끼리 비교한 값입니다.</p></div>${liveNote()}`;
}
function liveItem() {
  const c = S.cond, it = live.items[S.item], rows = it ? liveFor(S.item, c) : [], s = liveStat(rows), off = Object.keys(c).filter((k) => !["market", "variety", "wt", "trade"].includes(k)).map((k) => Calc.DIMS[k]); if (c.trade && !c.trade.includes("경매")) return "";
  const box = new Set(rows.map((r) => r[2])).size === 1, mk = c.market?.length === 1 && c.market[0], until = mk ? live.markets[mk]?.[1] : live.until, keep = Object.fromEntries(["market", "variety", "wt"].filter((k) => c[k]).map((k) => [k, c[k]]));
  const head = `<div class="row"><h2>${liveDay()} 경매</h2>${liveTag}<span class="sub">${esc([c.market?.map((m) => ix.market_names[m] || m), c.variety?.map((v) => it?.vars[v] || nameOf("variety", v)), c.wt && liveWt(c).map((w) => w + "kg")].filter(Boolean).map((x) => x.join("·")).join(" · ") || "전국 · 전체 품종")} · ${md(live.day)}${until ? " · " + liveTime(until) : ""}</span></div>`; if (!rows.length) return `${head}<p>이 조건의 ${md(live.day)} 경매 자료는 아직 등록되지 않았습니다. 아래는 ${md(home.day)} 확정 시세입니다.</p>`;
  const by = (k, name, link, unit) => { const g = new Map(); for (const r of rows) g.set(r[k], [...(g.get(r[k]) || []), r]); const L = [...g].map(([x, r]) => [x, liveStat(r)]).sort((a, b) => b[1].kg - a[1].kg).slice(0, 6); return g.size < 2 ? "" : `<div><h3>${name}</h3><table class="tight"><tbody>${L.map(([x, t]) => `<tr><td>${link(x)}<td class="n"><b>${liveWon(unit ? t.per : t.avg, t)}</b><td class="n">${liveArrow(t)}<td class="n sub">${ton(t.kg)}</tr>`).join("")}</tbody></table></div>`; };
  return `${head}<div class="livehead"><b class="big s">${box ? liveWon(s.per, s) : liveWon(s.avg, s)}</b><span>${box ? `${rows[0][2]}kg 한 상자 평균 · kg당 ${liveWon(s.avg, s)}` : "kg당 평균"}</span><span>${md(live.base)} 같은 조건보다 ${s.pct == null ? '<span class="sub">비교 불가</span>' : arrow(s.pct)}</span><span>${n0(s.kg)}kg · ${n0(s.n)}건</span></div>${off.length ? `<p class="alert">선택한 ${esc(off.join("·"))} 조건은 당일 자료에 없어 제외하고 계산했습니다.</p>` : ""}
  <div class="liveby">${by(0, "시장별 kg당", (m) => itemLink(S.item, esc(ix.market_names[m]), { ...keep, market: [m] }))}${by(1, "품종별 kg당", (v) => itemLink(S.item, esc(it.vars[v] || v), { ...keep, variety: [v] }))}${by(2, "무게별 한 상자", (w) => esc(w + "kg"), 1)}</div>${liveNote()}`;
}
function drawLive() {
  const on = liveOn(), item = S.view === "item", put = (el, h) => { if (el.innerHTML !== h && el.dataset.h !== h) { el.innerHTML = h; el.dataset.h = h; } };
  put($("#live"), on && !item && (S.view === "home" || (S.view === "market" && !S.corp)) ? liveList(S.market) : ""); put($("#livei"), on && item ? liveItem() : ""); if (live !== null && !(on && S.view === "home")) $("#main").classList.remove("expect");          // 홈은 맨 위라 내용이 짧아도 비워 둔 자리를 줄이지 않는다(아래가 밀린다)
}
async function loadLive() { try { const x = (await Source.live()) || false; if (x === false && live) return; if (x?.at && x.at === live?.at) return; live = x; } catch { live ||= false; } if (ix && home && S) drawLive(); }
Object.assign(ACT, { livesort: (k) => { liveSort = k; drawLive(); $(`#live [data-act=livesort][data-x=${k}]`)?.focus({ preventScroll: true }); }, liveall: () => { liveAll = !liveAll; drawLive(); $("#live [data-act=liveall]")?.focus({ preventScroll: true }); } });
loadLive(); setInterval(() => document.hidden || loadLive(), 5 * 6e4); document.addEventListener("visibilitychange", () => document.hidden || loadLive());
