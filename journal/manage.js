// 농장별 거래 연결, 시장 휴장일, 설정, 데이터 관리. 거래 금액과 수량은 여기서 바꾸지 않는다.

// ── 농장별 거래 연결. 고른 거래의 농장만 바꾸고, 바꾸기 전 값을 이력과 '실행 취소'에 남긴다 ──
let LK = { from: "none", to: "", q: "", on: new Set(), undo: null };
const unlinked = () => live.filter((s) => !s.farm);
const linkRows = () => live.filter((s) => (LK.from === "all" || (LK.from === "none" ? !s.farm : s.farm === LK.from)) && (!LK.q || [J_day(s), s.itemName, s.variety, s.marketName, s.corpName, s.memo].join(" ").toLowerCase().includes(LK.q.toLowerCase())));
VIEW.link = () => {
  if (!D.farms.length) return void ($("#page").innerHTML = `<section class="empty"><h1>농장별 거래 연결</h1><p>등록된 농장이 없습니다. 농장을 등록하면 출하내역을 농장별로 구분할 수 있습니다.</p>${btn("농장 등록", "edit", "farms|", "main")}</section>`);
  if (!D.farms.some((f) => f.id === LK.to) && LK.to !== "none") LK.to = D.settings.farm && D.farms.some((f) => f.id === D.settings.farm) ? D.settings.farm : D.farms[0].id;
  const L = linkRows(), ids = new Set(L.map((s) => s.id)); for (const x of LK.on) if (!ids.has(x)) LK.on.delete(x); const n = LK.on.size;
  $("#page").innerHTML = `<section><h1>농장별 거래 연결</h1><p class="sub">출하내역에 농장을 지정하거나 변경합니다. 판매금액, 수량, 정산 내용은 변경되지 않습니다.</p>
    <div class="row filt"><label>조회 <select data-lk="from">${opt([["none", `농장 미지정 (${unlinked().length}건)`], ...D.farms.map((f) => [f.id, `${f.name} (${live.filter((s) => s.farm === f.id).length}건)`]), ["all", `전체 (${live.length}건)`]], LK.from)}</select></label><input type="search" data-lk="q" value="${esc(LK.q)}" placeholder="날짜, 품목, 법인 검색" aria-label="거래 검색"></div>
    ${LK.undo ? `<p class="alert">${esc(LK.undo.text)} ${btn("실행 취소", "lkundo", "", "sm")}</p>` : ""}
    ${L.length ? `<div class="row"><b>${n0(n)}건 선택</b>${btn("전체 선택", "lkall", "1")}${btn("선택 해제", "lkall", "", "", n ? "" : "disabled")}<span class="gap"></span><label>연결할 농장 <select data-lk="to">${opt([...D.farms.map((f) => [f.id, f.name]), ["none", "농장 연결 해제"]], LK.to)}</select></label>${btn(LK.to === "none" ? "선택한 거래 연결 해제" : "선택한 거래 연결", "lksave", "", "main", n ? "" : "disabled")}</div>
    <div class="scroll tall"><table class="tight"><thead><tr><th>선택</th><th>거래일</th><th>품목</th><th>시장·법인</th><th class="n">상자 수</th><th class="n">판매금액</th><th>현재 농장</th><th>작기</th></tr></thead><tbody>${L.slice(0, 500).map((s) => { const t = Journal.totals(s); return `<tr><td><input type="checkbox" data-lkon="${s.id}" ${LK.on.has(s.id) ? "checked" : ""} aria-label="${md(J_day(s))} ${esc(s.itemName)} 선택"></td><td><a href="#ship/${s.id}">${ymd(J_day(s))}</a></td><td>${esc([s.itemName, s.variety].filter(Boolean).join(" "))}</td><td>${esc([s.marketName, s.corpName].filter(Boolean).join(" ") || "—")}</td><td class="n">${n0(t.sent)}</td><td class="n">${t.sold ? won(t.amount) : "—"}</td><td>${esc(s.farm ? nameOf("farms", s.farm) || "삭제된 농장" : "미지정")}</td><td>${esc(nameOf("seasons", s.season) || "미지정")}</td></tr>`; }).join("")}</tbody></table></div>${L.length > 500 ? '<p class="note">500건까지 표시합니다. 검색으로 범위를 좁혀 주세요.</p>' : ""}` : `<p class="empty">${LK.from === "none" && !LK.q ? "농장이 지정되지 않은 출하내역이 없습니다." : "조건에 맞는 출하내역이 없습니다."}</p>`}</section>`;
};
// 농장이 다른 작기·재배동이 붙은 거래는 건너뛰고 알린다
async function setFarm(list, farm) {
  const ok = [], skip = []; for (const s of list) (Journal.farmMix({ ...s, farm }, D).length ? skip : ok).push(s); const name = farm ? nameOf("farms", farm) : "미지정";
  if (ok.length) await Store.patchMany(ok.map((s) => [s, { farm }]), farm ? `농장 연결: ${name}` : "농장 연결 해제"); LK.undo = ok.length ? { was: ok.map((s) => [s.id, s.farm]), text: `${ok.length}건의 농장을 '${name}'(으)로 변경했습니다.` } : null; await reload();
  if (skip.length) throw Error(`${skip.length}건은 다른 농장의 작기나 재배동이 연결되어 있어 변경하지 않았습니다. 해당 거래의 작기·재배동을 먼저 변경해 주세요`); return ok.length;
}
ACT.lkall = (x) => { LK.on = new Set(x ? linkRows().slice(0, 500).map((s) => s.id) : []); VIEW.link(); };
ACT.lksave = (_, b) => guard(async () => { try { await setFarm(live.filter((s) => LK.on.has(s.id)), LK.to === "none" ? "" : LK.to); } finally { LK.on = new Set(); drawHead(); VIEW.link(); } }, b);
ACT.lkundo = (_, b) => guard(async () => { const was = LK.undo.was; LK.undo = null; await Store.patchMany(was.filter(([id]) => byId.get(id) && !byId.get(id).deleted).map(([id, farm]) => [byId.get(id), { farm }]), "농장 연결 실행 취소"); await reload(); VIEW.link(); toast("이전 상태로 복구했습니다"); }, b);
document.addEventListener("change", (e) => { const d = e.target.dataset || {}; if (d.lkon) { e.target.checked ? LK.on.add(d.lkon) : LK.on.delete(d.lkon); VIEW.link(); $(`[data-lkon="${d.lkon}"]`)?.focus(); } else if (d.lk && d.lk !== "q") { LK[d.lk] = e.target.value; if (d.lk === "from") LK.on = new Set(); VIEW.link(); $(`[data-lk=${d.lk}]`)?.focus(); } });
let lkT; document.addEventListener("input", (e) => { if (e.target.dataset?.lk !== "q") return; clearTimeout(lkT); lkT = setTimeout(() => { LK.q = e.target.value.trim(); VIEW.link(); const q = $("[data-lk=q]"); q.focus(); q.setSelectionRange(99, 99); }, 250); });
// 농장을 처음 등록했을 때. 저절로 연결하지 않고 묻는다
let askFarm = ""; const farmAsk = () => { const n = unlinked().length, f = D.farms.find((x) => x.id === askFarm); return f && n ? `<section class="alert" role="status"><p><b>농장이 지정되지 않은 출하내역이 ${n0(n)}건 있습니다.</b></p><div class="row">${btn("내역 확인", "goto", "link")}${btn(`'${esc(f.name)}'에 연결`, "askok", f.id, "main")}${btn("나중에 설정", "askno")}</div></section>` : ""; };
ACT.askno = () => { askFarm = ""; draw(); }; ACT.askok = (id, b) => guard(async () => { askFarm = ""; LK.to = id; LK.from = "none"; const n = await setFarm(unlinked(), id); go("link"); toast(`${n}건을 연결했습니다`); }, b);

// ── 시장 휴장일. 예상 경매일을 제안하고 확인을 안내할 때만 쓴다. 저장된 경매일은 바꾸지 않는다 ──
let HM = "";
VIEW.holiday = () => {
  const L = marketList().sort((a, b) => a[1].localeCompare(b[1], "ko")); if (!L.some(([c]) => c === HM)) HM = D.farms[0]?.market || live[0]?.market || L[0]?.[0] || ""; const o = offs()[HM] || {}, w = Journal.weekOff(HM, offs()), T = today();
  $("#page").innerHTML = `<section><h1>시장 휴장일</h1><p class="sub">출하전표의 예상 경매일을 계산할 때 휴장일을 제외합니다. 이미 저장된 경매일은 변경되지 않습니다.</p>${L.length ? `<div class="form"><label>시장<select data-hm>${opt(L, HM)}</select></label></div>
    <fieldset class="houses"><legend>정기 휴장 요일</legend>${[..."일월화수목금토"].map((n, i) => `<label><input type="checkbox" data-hw="${i}" ${w.includes(i) ? "checked" : ""}> ${n}요일</label>`).join("")}</fieldset>
    <h2>임시 휴장일</h2><form data-form="hday" class="form"><label>날짜<input type="date" name="d" min="${T}" required></label><button>추가</button></form>${(o.dates || []).length ? `<ul class="say">${o.dates.map((d) => `<li>${full(d)} ${btn("삭제", "hdel", d, "link")}</li>`).join("")}</ul>` : '<p class="sub">등록된 임시 휴장일이 없습니다.</p>'}${o.week || o.dates ? btn("이 시장의 설정 초기화", "hreset") : ""}` : '<p class="empty">시장자료를 불러온 뒤 설정할 수 있습니다.</p>'}
    <p class="note">기본값: 2026-08-01~12-25 정산자료에서 32개 도매시장 모두 일요일 거래가 없어 일요일을 정기 휴장으로 설정했습니다. 토요일과 명절 전후의 휴장일은 시장마다 다르므로 해당 시장의 공지를 확인해 주세요.</p></section>`;
};
const saveOff = (o) => guard(async () => { const off = { ...offs() }; if (o) off[HM] = { ...off[HM], ...o }; else delete off[HM]; await Store.keep("settings", { ...D.settings, off }); await reload(); draw(); });
document.addEventListener("change", (e) => { const d = e.target.dataset || {}; if (d.hm !== undefined) { HM = e.target.value; draw(); } if (d.hw !== undefined) saveOff({ week: $$("[data-hw]:checked").map((x) => +x.dataset.hw) }); });
FORM.hday = (f) => { const d = f.get("d"); if (Journal.isDay(d)) saveOff({ dates: [...new Set([...(offs()[HM]?.dates || []), d])].sort() }); }; ACT.hdel = (d) => saveOff({ dates: offs()[HM].dates.filter((x) => x !== d) }); ACT.hreset = () => saveOff(null);

// ── 설정: 화면, 표시 단위, 개인정보 ──
VIEW.settings = () => {
  const ui = Store.ui(); $("#page").innerHTML = `<section><h1>화면 설정</h1><p class="sub">농산물 시세와 출하일지 전체에 적용되며 이 브라우저에 저장됩니다.</p>${View.panel()}</section>
    <section><h2>표시 단위</h2><div class="form"><label>금액<select data-ui="man">${opt([["", "원 단위"], ["1", "만원 단위로 축약"]], ui.man ? "1" : "")}</select></label><label>중량<select data-ui="ton">${opt([["", "kg"], ["1", "1,000kg 이상은 톤"]], ui.ton ? "1" : "")}</select></label></div><p class="note">CSV와 엑셀 파일에는 축약하지 않은 원 단위 금액을 저장합니다.</p></section>
    <section><h2>개인정보 표시</h2><div class="row">${btn(hide ? "금액 표시" : "금액 숨기기", "hide", "", "", `aria-pressed="${hide}"`)}<label class="chk"><input type="checkbox" data-ui="hideOnOpen" ${ui.hideOnOpen ? "checked" : ""}> 출하일지를 열 때마다 금액 숨기기</label></div><p class="note">금액 숨기기는 화면에 표시되는 금액을 가리는 기능이며 저장된 자료를 암호화하지 않습니다. 이 컴퓨터를 사용하는 다른 사람이 다시 표시할 수 있습니다. 공용 컴퓨터에서는 백업 파일을 다운로드한 뒤 '데이터 관리'에서 자료를 삭제해 주세요.</p><p class="note">CSV·엑셀·백업 파일에는 금액이 그대로 포함됩니다.</p></section>`;
};
