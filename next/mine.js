// 홈의 '내 출하' 칸. 출하일지(../journal/)에 기록이 있는 브라우저에서만 나온다. 기록은 읽기만 하고 주소·서버로 보내지 않는다.
const myUI = () => { try { return JSON.parse(localStorage.getItem("nongsan.journal.ui")) || {}; } catch { return {}; } };
const script = (src) => new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => no(Error(src)); document.head.append(s); });
let myReady, logBack = null, logReady;
const jload = (names) => names.reduce((p, n) => p.then(() => (jload[n] ||= script(`../journal/${n}.js`).catch((e) => { delete jload[n]; throw e; }))), Promise.resolve());
// '내 출하 기록' 탭. 조회 조건만 이 창 안에서 넘긴다. 주소에는 시세 조건 말고 아무것도 넣지 않는다
async function drawLog(el) {
  const item = S.item, from = () => { const days = M?.from && M.from === M.to ? [M.day] : []; return Quick.handover(S.cond, { item, itemName: ix.items[item].name, days, name: nameOf }); };
  if (!$("#qroot")) { el.innerHTML = '<div id="qroot"><p class="wait">기록을 불러오는 중입니다…</p></div>'; }
  try { logReady ||= Promise.all([jload(["model", "parse", "store", "grade", "rate", "pick", "quick"]).then(() => Store.open()), Source.file("codes.json")]); const [, codes] = await logReady, root = $("#qroot"); if (!root || S.tab !== "log" || S.item !== item) return;
    await Quick.mount(root, { ix, codes, from: from(), toast, table: async (it, d) => { if (!ix.items[it]?.days[d]) return null; await load(it, [d]); return tables.get(it + "/" + d); }, cancel: leaveLog });
  } catch (e) { logReady = null; console.error(e); if ($("#qroot")) $("#qroot").innerHTML = '<p class="alert l3"><b>기록 칸을 열지 못했습니다.</b> 시크릿 창이거나 저장이 막혀 있을 수 있습니다. 시세 조회는 그대로 쓸 수 있습니다.</p>'; }
}
// 기록하기 전의 조건과 보던 자리로 돌려놓는다
async function leaveLog() { const b = logBack; logBack = null; await go(b?.s?.view ? b.s : { tab: "market" }); if (b) scrollTo(0, b.y); }
addEventListener("beforeunload", (e) => { if (typeof Quick !== "undefined" && Quick.dirty()) e.preventDefault(); });
async function drawMyShips() {
  const ui = myUI(), who = S; if (!ui.has) return; const el = document.createElement("section"); el.id = "myship"; el.innerHTML = '<h2>내 출하</h2><p class="wait">기록을 불러오는 중입니다…</p>'; const box = $("#jbox"); box.replaceWith(el);      // 시세가 먼저다. 기록이 있는 사람에게만 옆 칸에 짧게
  let D; try { myReady ||= jload(["model", "parse", "store"]).then(() => Store.open()); await myReady; const [ships, seasons, an] = await Promise.all(["ships", "seasons", "analyses"].map(Store.all)); D = { ships: ships.filter((s) => !s.deleted), seasons, ana: Object.fromEntries(an.map((a) => [a.id, a])) }; } catch { myReady = null; el.replaceWith(box); return; }
  if (S !== who || !el.isConnected) return; if (!D.ships.length) return el.replaceWith(box); const hide = ui.hide || ui.hideOnOpen, w = (x) => (hide ? "•••원" : won(x)), t0 = today(), z = D.seasons.filter((x) => x.start <= t0 && (!x.end || x.end >= t0)).sort((a, b) => (a.start < b.start ? 1 : -1)).find((x) => D.ships.some((s) => s.season === x.id)), L = D.ships.sort((a, b) => (Journal.baseDay(a) < Journal.baseDay(b) ? 1 : -1)), run = z ? L.filter((s) => s.season === z.id) : L.filter((s) => (Journal.baseDay(s) || "").slice(0, 4) === t0.slice(0, 4)), a = Journal.add(Journal.explode(run, D.ana)), m = Journal.settled(run), all = Journal.settled(L), big = (t, v, s) => `<div><dt>${t}<dd>${v}<small>${s}</small></div>`;
  el.innerHTML = `<div class="row"><h2>내 출하</h2><span class="sub">${esc(z ? z.name : t0.slice(0, 4) + "년")}</span><span class="gap"></span><a href="../journal/#list">출하일지 전체 보기</a><a class="go" href="../journal/#quick">출하 기록하기</a></div>
  <dl class="mybig">${big("출하", `${n0(a.ships)}회`, `${n0(a.sent)}상자 · ${ton(a.sentKg)}`)}${big("판매금액", w(a.amount), a.perKg ? `kg당 ${w(a.perKg)}` : "")}${big("시장 평균 대비", a.diff === null ? "—" : hide ? "•••원" : arrow(a.pct), a.diff === null ? "견줄 자료가 아직 없습니다" : `${hide ? "" : `${signed(a.diff)}원 · `}상자의 ${a.coverBox.toFixed(0)}%를 견줌`)}${big("입금 확인 전", all.waitN || all.unpaidN ? w(all.wait + all.unpaid) : "없음", [all.waitN && `정산 전 ${all.waitN}건`, all.unpaidN && `입금 전 ${all.unpaidN}건`, (all.waitN || all.unpaidN) && "모든 기간"].filter(Boolean).join(" · "))}</dl>
  <h3>최근 출하</h3><div class="scroll"><table class="tight"><tbody>${L.slice(0, 4).map((s) => { const t = Journal.totals(s), b = D.ana[s.id]?.last; return `<tr><td><a href="../journal/#ship/${s.id}">${md(Journal.baseDay(s))}</a><td>${esc([s.itemName, s.variety, s.corpName || s.marketName].filter(Boolean).join(" "))}<td class="n">${n0(t.sent)}상자<td class="n"><b>${t.sold ? w(t.amount) : "가격 전"}</b><td class="n">${b?.pct != null ? `<span class="vs">시장보다 </span>${arrow(b.pct)}` : ""}<td><span class="st">${Journal.STATUS[Journal.statusOf(s, t0)]}</span></tr>`; }).join("")}</tbody></table></div>`;
}
