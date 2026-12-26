// 기존 가락공판장 프로젝트(Bamboo-Strawberry)의 출하 기록을 출하일지로 옮긴다. 화면을 쓰지 않는다(tests/legacy.test.cjs).
// 받는 것: 그 사이트의 CSV, 엑셀 '데이터' 탭, 브라우저에 남은 ship_log. 원래 기록은 읽기만 한다. 규격을 자동분류로 다시 매기지 않는다.
const Legacy = (() => {
  const J = typeof Journal !== "undefined" ? Journal : require("./model.js"), P = typeof Parse !== "undefined" ? Parse : require("./parse.js"), KEY = "ship_log";
  const HEAD = ["경매일자", "포장/등급", "최고가", "최저가", "평균가", "내 공판가", "수량", "출하금액", "법인"];
  // 2026-12-11 서울가락 거래를 같은 수량·단가로 맞춰 확인한 이름. 특 268건, 등외 16건, 5등 2건, 중 2건, 상 1건이 모두 맞았다
  const GRADE = { "특(1등)": "특", "상(2등)": "상", "보통(3등)": "중", "9등(등외)": "등외" };
  // 엑셀로 내보낼 때 그 사이트가 '특(1등)'을 가격순으로 나눠 붙인 이름. 뒤의 것은 농가의 규격이다. 1kg 바라는 5등·등외에서도 오므로 경매등급을 비워 둔다
  const TIER = { "2kg 상(1등)": ["특", "2단 상"], "2kg 보통(1등)": ["특", "2단 보통"], "1kg 기형": ["특", "기형"], "1kg 바라": ["", "바라"] };
  const CORP = { "농협(공)": ["11000102", "농협가락(공)"], 중앙청과: ["11000103", "㈜중앙청과"], 서울청과: ["11000101", "서울청과㈜"], 동화청과: ["11000104", "동화청과㈜"], 한국청과: ["11000105", "한국청과㈜"] };
  const num = (x) => { const n = P.toNum(x); return typeof n === "number" && Number.isFinite(n) ? n : null; }, wtOf = (pack) => { const m = /^([\d.]+)\s*kg\b/.exec(pack); return m ? +m[1] : null; };
  const headAt = (rows) => rows.slice(0, 5).findIndex((r) => P.clean(r[0]) === HEAD[0] && P.clean(r[1]) === HEAD[1] && P.clean(r[5]) === HEAD[5]);
  // 표 → 기록. 아래쪽 일별·월별 합계 앞에서 멈춘다
  function fromTable(rows) {
    const h = headAt(rows); if (h < 0) return null; const list = [];
    for (let i = h + 1; i < rows.length; i++) { const r = rows[i]; if (/합계/.test(P.clean(r[0]))) break; if (!P.clean(r[1]) && num(r[5]) === null) continue; list.push({ line: i + 1, date: P.toDay(r[0]).d || "", pack: P.clean(r[1]), max: num(r[2]), min: num(r[3]), avg: num(r[4]), price: num(r[5]), qty: num(r[6]), amount: num(r[7]), corp: P.clean(r[8]), spec: "" }); } return list;
  }
  function fromLog(x) {
    if (typeof x === "string") { try { x = JSON.parse(x); } catch { return null; } } if (!Array.isArray(x) || !x.length || !x.every((e) => e && typeof e === "object" && "pack" in e && "price" in e && "qty" in e)) return null;
    return x.map((e, i) => { const t = String(e.date), d = `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}`; return { line: i + 1, date: J.isDay(d) ? d : "", pack: P.clean(e.pack), max: num(e.max), min: num(e.min), avg: num(e.avg), price: num(e.price), qty: num(e.qty), amount: null, corp: P.clean(e.corp), spec: P.clean(e.spec) }; });
  }
  const usable = (e) => !!e.date && e.price > 0 && e.qty > 0;
  function convert(e) {
    const why = [], t = TIER[e.pack], wt = wtOf(e.pack), name = e.pack.replace(/^[\d.]+\s*kg\s*/, ""), grade = t ? t[0] : GRADE[name] ?? (/^(특|상|중|하|\d등|등외)$/.test(name) ? name : ""), c = CORP[e.corp];
    if (wt === null) why.push("중량을 읽을 수 없음"); if (!grade) why.push(`경매등급을 정할 수 없음(${name || "이름 없음"})`); if (!e.date) why.push("날짜 없음"); if (!(e.price > 0) || !(e.qty > 0)) why.push("단가나 수량이 없음"); if (!c) why.push(`확인할 수 없는 법인(${e.corp || "이름 없음"})`);
    return { e, wt, grade, spec: e.spec || (t ? t[1] : ""), corp: c?.[0] || "", corpName: c?.[1] || e.corp, why, ok: usable(e) };
  }
  // 하루·한 법인을 출하 한 건으로. 그 사이트에는 품종 칸이 없어 품종은 사용자가 확인한 값을 받는다
  function ships(list, { variety = "" } = {}) {
    const m = new Map(); for (const x of list.map(convert)) { if (!x.ok) continue; const k = x.e.date + "|" + x.corpName; m.has(k) ? m.get(k).push(x) : m.set(k, [x]); }
    return [...m.values()].map((L) => J.blank({ auctionDate: L[0].e.date, item: "08-04", itemName: "딸기", variety, market: "110001", marketName: "서울가락", corp: L[0].corp, corpName: L[0].corpName, trade: "경매", source: "가락공판장", rows: L.map((x) => J.blankRow({ variety, grade: x.grade, wt: x.wt, unit: "kg", boxes: x.e.qty, price: x.e.price, specName: x.spec, specState: x.spec ? "old" : "", old: { pack: x.e.pack, max: x.e.max, min: x.e.min, avg: x.e.avg } })) })).sort((a, b) => (a.auctionDate < b.auctionDate ? 1 : -1));
  }
  // 옮기기 전후를 따로 센다. 옮긴 쪽은 저장될 모습에서, 원래 쪽은 원래 줄에서
  function verify(list, S) {
    const use = list.filter(usable), A = use.map((e) => [e.date, wtOf(e.pack), e.qty, e.price]), B = S.flatMap((s) => s.rows.map((r) => [s.auctionDate, r.wt, r.boxes, r.price])), sorted = (l) => l.map((x) => x.join("|")).sort().join("\n");
    const side = (l) => ({ rows: l.length, boxes: l.reduce((a, x) => a + x[2], 0), kg: Math.round(l.reduce((a, x) => a + x[2] * (x[1] || 0), 0) * 1e6) / 1e6, amount: l.reduce((a, x) => a + x[2] * x[3], 0) });
    return { before: side(A), after: side(B), written: use.filter((e) => e.amount !== null && Math.abs(e.amount - e.qty * e.price) > 0.5).length, same: sorted(A) === sorted(B) };
  }
  function report(list, S, live = []) {
    const C = list.map(convert), map = new Map(), why = new Map(); for (const x of C) { const k = x.e.pack + "|" + x.spec, o = map.get(k) || { pack: x.e.pack, wt: x.wt, grade: x.grade, spec: x.spec, n: 0 }; o.n++; map.set(k, o); for (const y of x.why) why.set(y, (why.get(y) || 0) + 1); }
    return { ships: S.length, skipped: C.filter((x) => !x.ok).length, nodate: C.filter((x) => !x.e.date).length, map: [...map.values()].sort((a, b) => b.n - a.n), why: [...why], dup: S.filter((s) => J.duplicates(s, live).length), check: verify(list, S), from: S.at(-1)?.auctionDate || "", to: S[0]?.auctionDate || "" };
  }
  return { KEY, HEAD, GRADE, TIER, CORP, headAt, fromTable, fromLog, convert, ships, verify, report };
})();
if (typeof module !== "undefined") module.exports = Legacy;
