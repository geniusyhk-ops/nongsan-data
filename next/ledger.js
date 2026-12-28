// 품목 화면 맨 아래의 경매 거래내역. 위에서 고른 조건(M.cur)의 줄을 그대로 보여 주므로 집계가 위와 같다.
// 공개 자료는 조건과 단가가 같은 거래를 한 줄로 합치고 경매시각·순번은 싣지 않는다(scripts/build_public.py). 그래서 줄 수와 거래 건수를 따로 적고, 없는 열은 만들지 않는다
const LEDMAX = 60000, LEDBLANK = { day: "", p0: "", p1: "", q0: "", q1: "" }; let led = { ...LEDBLANK }, ledBig = false, ledKey = "";
const ledName = (t, k, i) => t.col[k].names[t.col[k].ix[i]], ledNum = (v) => { const x = String(v).replace(/[,\s원]/g, ""); return x !== "" && Number.isFinite(+x) ? +x : null; };
function ledgerRows() {
  let sel = led.day ? within(M.cur, led.day) : M.cur, cut = null; const size = sel.reduce((a, [, r]) => a + r.length, 0); if (size > LEDMAX) { cut = M.day; sel = within(M.cur, M.day); }
  const out = [], [p0, p1, q0, q1] = ["p0", "p1", "q0", "q1"].map((k) => ledNum(led[k]));
  for (const [t, rows] of sel) for (const i of rows) {
    if (t.k[i] !== Calc.VALID) continue; const p = t.p[i], q = t.q[i]; if ((p0 != null && p < p0) || (p1 != null && p > p1) || (q0 != null && q < q0) || (q1 != null && q > q1)) continue;
    const w = t.kg[t.col.wt.ix[i]]; out.push({ id: `${t.day}|${i}`, t, i, day: t.day, p, q, n: t.n[i], a: t.a[i], kg: w == null ? null : w * q, each: w ? p / w : null, get name() { return { a: ledName(t, "market", i), b: ledName(t, "corp", i), c: ledName(t, "variety", i), d: ledName(t, "area", i), e: ledName(t, "grade", i) }; } });
  }
  return { rows: out, cut };
}
const ledCol = (k, t, off) => ({ k, t, off, v: (r) => ledName(r.t, k, r.i) });
const LEDCOLS = () => [
  { k: "day", t: "경매일", v: (r) => r.day, h: (r) => md(r.day) }, ledCol("market", "도매시장"), ledCol("corp", "법인"), ledCol("area", "산지"), { k: "item", t: "품목", off: 1, v: () => M.item.name }, ledCol("variety", "품종"), ledCol("grade", "등급"), ledCol("size", "크기·규격"), ledCol("wt", "중량"), ledCol("pack", "포장", 1),
  { k: "q", t: "수량(상자)", n: 1, v: (r) => r.q, h: (r) => n0(r.q) }, { k: "p", t: "낙찰단가(상자)", n: 1, v: (r) => r.p, h: (r) => `<b>${won(r.p)}</b>` }, { k: "each", t: "kg당 단가", n: 1, off: 1, v: (r) => r.each, h: (r) => won(r.each) }, { k: "a", t: "거래금액", n: 1, v: (r) => r.a, h: (r) => won(r.a) }, { k: "n", t: "거래 건수", n: 1, v: (r) => r.n, h: (r) => n0(r.n) }, { k: "kg", t: "거래량(kg)", n: 1, off: 1, v: (r) => r.kg, h: (r) => (r.kg == null ? "—" : n0(r.kg)) }, ledCol("trade", "거래 방식", 1), ledCol("ship", "출하 구분", 1),
];
const ledSum = (L) => L.reduce((a, r) => ({ n: a.n + r.n, q: a.q + r.q, kg: a.kg + (r.kg || 0), a: a.a + r.a, no: a.no + (r.kg == null ? r.n : 0) }), { n: 0, q: 0, kg: 0, a: 0, no: 0 }), ledText = (s) => `거래 ${n0(s.n)}건 · ${n0(s.q)}상자 · ${ton(s.kg)} · <b>${won(s.a)}</b>${s.no ? ` <small>(kg 환산 불가 ${n0(s.no)}건은 중량에서 제외)</small>` : ""}`;
function drawLedger() {
  const el = $("#ledger"); if (!M.day || S.focus) { el.innerHTML = ""; return; } const key = toURL({ ...S, tab: "market", by: "corp", dim: "variety", mode: "all", unit: "auto" }); if (key !== ledKey) { if (T.led) { T.led.checked.clear(); T.led.page = 1; } led = { ...LEDBLANK }; ledKey = key; }
  const days = [...new Set(M.cur.map(([t]) => t.day))].sort().reverse(), num = (k, t, u) => `<label>${t}<input inputmode="numeric" autocomplete="off" data-led="${k}" value="${esc(led[k])}" aria-label="${t}" placeholder="${u}"></label>`;
  el.innerHTML = `<div class="row"><h2>${partName()} 경매 거래내역</h2><span class="sub">${esc(condParts(S.cond, nameOf).join(" · "))} · ${M.from === M.to ? `${M.day} (${dow(M.day)})` : span(M.from, M.to)}</span><span class="gap"></span>${btn(ledBig ? "전체화면 닫기" : "전체화면으로 보기", "ledbig", "", "leg", `aria-pressed="${ledBig}"`)}</div>
  <p class="note">법인·산지·규격·단가가 모두 같은 거래는 한 줄로 합쳐 상자 수와 건수를 표시합니다. 경매시각과 낙찰 순번은 공개 자료에 포함하지 않아 제공하지 않습니다.</p>${LIVE(M.day) && M.from === M.to ? `<p class="alert l1">${md(M.day)} 잠정 거래내역에는 등급과 크기가 없습니다. 다음 날 새벽 확정 자료에 표시됩니다.${M.full ? ` ${btn(`등급이 있는 ${md(M.full)} 내역 보기`, "day", M.full, "link")}` : ""}</p>` : ""}
  <div class="row filters">${["market", "corp", "area", "variety", "wt", "grade"].map(filterBtn).join("")}</div>
  <div class="form ledf">${days.length > 1 ? `<label>거래일<select data-led="day">${opt([["", `선택한 기간 전체 (${days.length}일)`], ...days.map((d) => [d, `${d} (${dow(d)})`])], led.day)}</select></label>` : ""}${num("p0", "단가 최소(원)", "예) 20,000")}${num("p1", "단가 최대(원)", "예) 50,000")}${num("q0", "수량 최소(상자)", "예) 10")}${num("q1", "수량 최대(상자)", "예) 100")}${btn("범위 초기화", "ledreset", "", "leg")}</div><div id="ledcut"></div><p id="ledsum" class="qsum" role="status"></p><div id="t-led"></div><div id="ledpick" role="status"></div>`; ledDraw();
}
function ledDraw() {
  const { rows, cut } = ledgerRows(), range = Object.entries(led).some(([, v]) => v !== ""), all = ledSum(rows); table("led", { rows, cols: LEDCOLS() }); if (!["day", ...LEDCOLS().map((c) => c.k)].includes(T.led.sort)) Object.assign(T.led, { sort: "a", dir: -1 });
  $("#ledcut").innerHTML = cut ? `<p class="alert">선택한 기간의 거래가 ${n0(LEDMAX)}줄을 넘어 ${md(cut)} 거래만 표시합니다. 다른 날짜는 거래일에서 선택해 주세요.</p>` : ""; $("#ledsum").innerHTML = `${range || cut ? "표시 중인 거래" : "선택 조건 전체"} ${n0(rows.length)}줄 · ${ledText(all)}`; drawTable("led"); ledPick();
}
function ledPick() {
  const L = T.led.rows.filter((r) => T.led.checked.has(r.id)), el = $("#ledpick"); if (el) el.innerHTML = L.length ? `<div class="row pickbar"><span>선택 ${n0(L.length)}줄 · ${ledText(ledSum(L))}</span><span class="gap"></span>${btn("선택 해제", "ledclear", "", "leg")}${btn("선택 거래 CSV", "ledfile", "csv|sel", "leg")}${btn("선택 거래 엑셀", "ledfile", "xlsx|sel", "leg")}${btn("선택 거래 출하일지 등록", "ledlog", "", "main")}</div><p class="note">여러 농가의 거래가 섞여 있을 수 있습니다. 본인의 거래만 선택해 주세요. 등록 화면에서 내용을 확인하고 저장해야 기록됩니다.</p>` : ""; }
// 파일에는 화면에 접어 둔 열까지 모두, 줄이지 않은 숫자로 넣는다
function ledgerFile(sel) {
  const L = sel ? T.led.rows.filter((r) => T.led.checked.has(r.id)) : visible(T.led), C = LEDCOLS(); return [`${condText().replace(/\s*\/\s*/g, "_")}_경매거래내역_${M.from === M.to ? M.day : `${M.from}_${M.to}`}`, [[...C.map((c) => c.t), "데이터 출처"], ...L.map((r) => [...C.map((c) => c.v(r)), ix.source])]]; }
async function ledSave(x) {
  const [how, sel] = x.split("|"), [name, rows] = ledgerFile(sel); if (how === "csv") { download(name, Calc.csv(rows), "text/csv;charset=utf-8"); return toast(`CSV ${n0(rows.length - 1)}줄을 저장했습니다`); }
  if (rows.length > 30001) return toast("엑셀은 3만 줄까지 저장할 수 있습니다. 조건을 줄이거나 CSV로 저장해 주세요"); toast("엑셀 파일을 만드는 중입니다");
  try { await script0("../journal/lib/write-excel-file.min.js"); const blob = await writeXlsxFile(rows.map((r, i) => r.map((v) => (v === null || v === undefined || v === "" || Number.isNaN(v) ? null : { value: v, type: typeof v === "number" ? Number : String, ...(!i && { fontWeight: "bold" }) }))), { columns: rows[0].map((_, i) => ({ width: Math.min(34, Math.max(8, ...rows.slice(0, 200).map((r) => String(r[i] ?? "").length * 1.5 + 2))) })), sheet: "경매 거래내역", stickyRowsCount: 1 }, { worker: false }).toBlob(), a = document.createElement("a"); a.download = name.replace(/[\\/:*?"<>|\s·]+/g, "_").slice(0, 120) + ".xlsx"; a.href = URL.createObjectURL(blob); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); toast(`엑셀 ${n0(rows.length - 1)}줄을 저장했습니다`); }
  catch (e) { console.error(e); toast("엑셀 파일을 만들지 못했습니다. CSV로 저장해 주세요"); }
}
const script0 = (u) => (script0[u] ||= script(u).catch((e) => { delete script0[u]; throw e; }));
// 고른 줄을 출하 등록 화면에 옮긴다. 저장은 사용자가 그 화면에서 직접 한다. 거래일·법인이 다르면 따로 묶는다
function ledgerDeals() {
  const g = new Map(); for (const r of T.led.rows.filter((x) => T.led.checked.has(x.id))) { const { t, i } = r, c = (k) => t.col[k].v[t.col[k].ix[i]], nm = (k) => { const x = ledName(t, k, i); return x === "표시 없음" ? "" : x; }, w = /^([\d.]+)\s*(kg|g)$/.exec(nm("wt")), key = [r.day, c("corp"), c("variety")].join("|"); if (!g.has(key)) g.set(key, { head: { auctionDate: r.day, shipDate: "", item: S.item, itemName: M.item.name, variety: nm("variety"), market: c("market"), marketName: nm("market"), corp: c("corp"), corpName: nm("corp"), trade: c("trade") }, rows: [] }); g.get(key).rows.push({ grade: nm("grade"), size: nm("size"), pack: nm("pack"), wt: w ? +w[1] : null, unit: w ? w[2] : "kg", boxes: r.q, price: r.p }); }
  return [...g.values()];
}
let ledDeals = null; const ledSoon = (() => { let t; return () => { clearTimeout(t); t = setTimeout(() => $("#t-led") && ledDraw(), 250); }; })();
Object.assign(ACT, {
  ledbig: () => { ledBig = !ledBig; $("#ledger").classList.toggle("full", ledBig); document.body.classList.toggle("nofloat", ledBig); drawLedger(); $("#ledger [data-act=ledbig]").focus(); }, ledreset: () => { led = { ...LEDBLANK }; drawLedger(); }, ledclear: () => { T.led.checked.clear(); T.led.only = false; drawTable("led"); ledPick(); }, ledfile: ledSave,
  ledlog: () => { ledDeals = ledgerDeals(); if (ledDeals.length > 20) { ledDeals = null; return toast("거래일·법인이 다른 묶음은 한 번에 20개까지 등록할 수 있습니다"); } if (ledBig) ACT.ledbig(); go({ tab: "log" }).then(() => $("#tabs").scrollIntoView({ block: "start" })); },
});
globalThis.document?.addEventListener("input", (e) => { const k = e.target.dataset?.led; if (k && M?.day) { led[k] = e.target.value; T.led.page = 1; ledSoon(); } });
globalThis.document?.addEventListener("change", (e) => { if (e.target.dataset?.check === "led") setTimeout(ledPick, 0); });
globalThis.document?.addEventListener("keydown", (e) => { if (e.key === "Escape" && ledBig && !popKey) ACT.ledbig(); });
