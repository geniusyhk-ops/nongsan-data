// 실행: node --test tests/journal.test.cjs   출하일지의 계산과 읽기. 농장·문자·금액은 모두 지어낸 값이다
const test = require("node:test"), A = require("node:assert"), path = require("path");
const J = require("../journal/model.js"), P = require("../journal/parse.js"), Calc = require("../precise/calc.js");
const NM = P.namer({ items: { "08-04": { name: "딸기", vars: { 13: "설향", 14: "금실" } }, "06-01": { name: "감귤", vars: { 1: "하우스" } } }, markets: { 110001: "서울가락", 240001: "광주각화" }, corps: { 11000103: ["㈜중앙청과", "110001"], 11000101: ["서울청과㈜", "110001"], 11000102: ["농협가락(공)", "110001"], 24000101: ["농협(공)", "240001"] } });
const row = (wt, grade, boxes, price, o = {}) => J.blankRow({ wt, grade, boxes, price, variety: "설향", ...o });
const ship = (rows, o = {}) => J.blank({ shipDate: "2026-12-22", auctionDate: "2026-12-23", item: "08-04", itemName: "딸기", variety: "설향", market: "110001", marketName: "서울가락", corp: "11000103", corpName: "㈜중앙청과", rows, ...o });
const sample = (o) => ship([row(2, "특", 20, 45000), row(2, "상", 15, 38000), row(2, "중", 10, 29000), row(1, "특", 10, 23000)], o);

test("지시문의 예: 55상자 100kg 1,990,000원", () => {
  const t = J.totals(sample()); A.deepEqual([t.sent, t.sentKg, t.amount, t.sold], [55, 100, 1990000, 55]); A.deepEqual(t.rows.map((x) => x.amount), [900000, 570000, 290000, 230000]);
  A.equal(t.perKg, 19900); A.equal(t.perBox, null); A.equal(t.mixedWt, true);
});
test("날짜와 상태", () => {
  A.equal(J.isDay("2026-02-29"), false); A.equal(J.isDay("2028-02-29"), true); A.equal(J.addYears("2028-02-29", -1), "2027-02-28"); A.equal(J.week("2026-12-27"), "2026-12-21"); A.equal(J.baseDay(sample()), "2026-12-23"); A.equal(J.baseDay(sample({ auctionDate: "" })), "2026-12-22");
  const S = (o, t = "2026-12-26") => J.statusOf(sample(o), t); A.equal(S(), "sold"); A.equal(S({ settled: 1 }), "settled"); A.equal(S({ settled: 1, paid: 1 }), "paid"); A.equal(S({ status: "canceled" }), "canceled");
  const none = { rows: [row(2, "특", 5, null)] }; A.equal(S(none), "waiting"); A.equal(S(none, "2026-12-22"), "shipped"); A.equal(S({ rows: [row(2, "특", 5, 1000, { sold: 3 })] }), "partial"); A.equal(S({ rows: [row(2, "특", 5, 1000, { sold: 0 })] }), "failed");
});
test("부분 판매·유찰·취소·예정은 매출에 섞이지 않는다", () => {
  const p = J.totals(ship([row(2, "특", 10, 40000, { sold: 7 }), row(2, "상", 5, null)])); A.deepEqual([p.sent, p.sold, p.amount, p.open, p.unsold, p.pending], [15, 7, 280000, 1, 3, 5]);
  for (const s of ["canceled", "plan", "draft"]) A.deepEqual([J.totals(sample({ status: s })).sent, J.totals(sample({ status: s })).amount], [0, 0]); const f = J.totals(sample({ status: "failed" })); A.deepEqual([f.sent, f.amount, f.unsold], [55, 0, 55]);
});
test("무게를 모르면 kg 합계에서 빼고 알린다. g도 kg로", () => { const t = J.totals(ship([row(500, "특", 4, 10000, { unit: "g" }), row(null, "상", 3, 5000)])); A.deepEqual([t.sentKg, t.noKg, t.amount, t.perKg], [2, true, 55000, 20000]); });
test("금액이 단가×상자와 다르면 적은 금액을 쓰고 표시한다", () => { const t = J.totals(ship([row(2, "특", 3, 10000, { amount: 29990 })])); A.equal(t.amount, 29990); A.equal(t.gaps, 1); A.equal(J.rowOf(row(2, "특", 3, null, { amount: 30000 }), ship([])).price, 10000); });
const line = (key, v, per, o = {}) => ({ key, name: o.name || J.LINES[key][0], sign: o.sign || J.LINES[key][1], v, per });
test("비용: 비율·kg·상자·한 번, 자조금을 뺀 금액의 %", () => {
  const s = sample({ costs: { expected: [line("levy", 1, "rate"), line("fee", 7, "rest"), line("transport", 1000, "box"), line("box", 100, "kg"), line("sort", 5000, "total"), line("bonus", 200, "box")], actual: [] } }), m = J.money(s), L = Object.fromEntries(m.expected.lines.map((x) => [x.key, x.amount]));
  A.deepEqual([L.levy, L.fee, L.transport, L.box, L.sort, L.bonus], [19900, 137907, 55000, 10000, 5000, 11000]); A.equal(m.expectedNet, 1990000 - 19900 - 137907 - 55000 - 10000 - 5000 + 11000); A.equal(m.best.kind, "expected"); A.equal(m.best.sure, false);
  A.equal(J.money(sample({ costs: { expected: [line("fee", null, "rate")], actual: [] } })).best, null, "넣지 않은 비용으로 실수령액을 만들지 않는다"); A.equal(J.money(sample({ costs: { expected: [line("fee", 120, "rate")], actual: [] } })).best, null);
});
test("실수령액은 입금·정산·실제·예상 순", () => {
  const c = { expected: [line("fee", 7, "rate")], actual: [line("fee", 6, "rate")] }; A.equal(J.money(sample({ costs: c })).best.v, 1990000 - 119400); const m = J.money(sample({ costs: c, settled: 1870000, paid: 1869500 })); A.deepEqual([m.best.kind, m.best.v, m.settleGap, m.payGap], ["paid", 1869500, -600, -500]);
});
test("비용 배분의 합은 원래 금액과 1원까지 같다", () => {
  for (const [t, w] of [[100, [1, 1, 1]], [137907, [40, 30, 20, 10]], [-7, [3, 3, 3]], [1, [0, 5, 5]], [999999, [1e6, 3, 7.5]]]) A.equal(J.allocate(t, w).reduce((a, b) => a + b), t); A.equal(J.allocate(5, [0, 0]), null);
  const s = sample({ costs: { expected: [line("transport", 100001, "total")], actual: [] } }); for (const h of ["kg", "box", "amount"]) A.equal(J.perRow(s, h).rows.reduce((a, r) => a + r.cost, 0), 100001); A.equal(J.perRow(s, "none"), null); A.equal(J.perRow(s, "direct", { [s.rows[0].id]: 60000 }).left, 40001);
});
test("재출하는 출하량을 두 번 세지 않는다", () => {
  const a = ship([row(2, "특", 10, 40000, { sold: 6 })]), b = J.resend(a); A.equal(b.parent, a.id); A.equal(b.rows[0].boxes, 4); Object.assign(b, { shipDate: "2026-12-24", auctionDate: "2026-12-24" }); b.rows[0].price = 30000;
  const x = J.add(J.explode([a, b])); A.deepEqual([x.sent, x.sold, x.amount], [10, 10, 360000]); A.equal(J.leftover(a, [a, b]), 0); b.rows[0].boxes = 5; A.ok(J.check(b, [a, b]).warn.some((w) => w.includes("많습니다")));
});
test("재배동: 여러 동을 섞어 보내면 나누지 않는다", () => { const g = (o) => J.group(J.explode([sample(o)]), "house").map((x) => x.key); A.deepEqual(g({ houses: ["h1"] }), ["h1"]); A.deepEqual(g({ houses: ["h1", "h2"] }), ["mixed"]); A.deepEqual(g({}), [""]); const s = sample({ houses: ["h1", "h2"] }); s.rows[0].house = "h2"; A.deepEqual(J.group(J.explode([s]), "house").map((x) => [x.key, x.sent]), [["h2", 20], ["mixed", 35]]); });
test("작기 추천과 이름", () => { const z = (id, start, end, o) => ({ id, start, end, ...o }), L = [z("a", "2026-09-01", "2027-05-31", { item: "08-04" }), z("b", "2025-09-01", "2026-05-31"), z("c", "2026-09-01", "", { item: "06-01" })]; A.deepEqual(J.suggest(sample(), L).map((x) => x.id), ["a"]); A.equal(J.seasonName("딸기", "2026-09-01"), "2026~2027 딸기 작기"); A.equal(J.seasonName("딸기", "2026-03-01"), "2026년 봄 딸기"); });
test("기간 비교는 같은 날 수만큼만", () => {
  const season = { id: "n", start: "2026-09-01", end: "", harvest: "2026-11-20" }, before = { id: "o", start: "2025-09-05", end: "2026-05-31", harvest: "2025-11-25" }, f = (m) => J.periods(m, { today: "2026-12-26", season, before });
  A.deepEqual(f("elapsed").then, ["2025-09-05", J.addDays("2025-09-05", J.gap("2026-09-01", "2026-12-26"))]); A.deepEqual(f("harvest").then, ["2025-11-25", "2025-12-31"]); A.equal(f("season").whole, true); A.deepEqual(f("year").then, ["2025-01-01", "2025-12-26"]); A.deepEqual(f("month").now, ["2026-12-01", "2026-12-26"]); A.equal(J.periods("harvest", { today: "2026-12-26", season: { ...season, harvest: "" }, before }), null);
});
test("중복은 알리고, 막지 않는다", () => { const a = sample(), b = sample(); A.deepEqual([J.duplicates(b, [a])[0].same, J.duplicates(b, [a])[0].all], [4, true]); b.rows[0].price = 1; A.equal(J.duplicates(b, [a])[0].all, false); A.equal(J.duplicates(sample({ corp: "x" }), [a]).length, 0); A.equal(J.duplicates(b, [{ ...a, deleted: "2026" }]).length, 0); A.equal(J.check(sample(), [a]).error.length, 0); });
test("저장 전 확인", () => { const e = (o) => J.check(sample(o), [], "2026-12-26"); A.equal(e().error.length, 0); A.ok(e({ auctionDate: "2026-02-31" }).error[0]); A.ok(e({ shipDate: "", auctionDate: "" }).error[0]); A.ok(e({ rows: [row(2, "특", null, 1000)] }).error.length); A.ok(e({ rows: [row(2, "특", -1, 1000)] }).error.length); A.ok(e({ rows: [row(2, "특", 3, 1000, { sold: 4 })] }).error.length); A.ok(e({ auctionDate: "2026-12-21" }).warn.length); });

// 시장 비교는 실제 공개 파일로 한다
const fs = require("fs"), F = path.join(__dirname, "../precise/data/d/08-04/2026-12-23.json"), table = Calc.decode(JSON.parse(fs.readFileSync(F, "utf8")), "2026-12-23"), sig = { sig: "v1" };
test("시장 비교: 정밀시세 화면과 같은 평균, 넓히지 않음", () => {
  const s = sample(), b = J.bench(s, table, sig), r = b.rows[s.rows[0].id]; A.equal(r.state, "ok"); const same = Calc.stats(Calc.pick([table], r.cond)); A.equal(r.avg, same.perPack); A.equal(r.trades, same.trades); A.deepEqual(r.cond.corp, ["11000103"]); A.deepEqual(r.loose, ["크기", "포장"]); A.equal(r.diff, 45000 - same.perPack);
  const ok = Object.values(b.rows).filter((x) => x.state === "ok"); A.ok(Math.abs(b.expected - ok.reduce((a, x) => a + x.avg * x.sold, 0)) < 1e-6); A.ok(b.cover <= 100);
  const w = J.bench(s, table, sig, { [s.rows[0].id]: { corp: true } }).rows[s.rows[0].id]; A.ok(w.trades > r.trades); A.ok(w.loose.includes("법인"));
  A.equal(J.bench(ship([row(2, "없는등급", 5, 1000)]), table, sig).rows[Object.keys(J.bench(s, table, sig).rows)[0]], undefined); const n = ship([row(2, "없는등급", 5, 1000), row(null, "특", 5, 1000), row(2, "특", 5, null)]); A.deepEqual(Object.values(J.bench(n, table, sig).rows).map((x) => x.state), ["none", "need", "unsold"]); A.equal(J.bench(s, null, null).state, "wait");
});
test("시장자료가 정정되면 다시 분석하고 처음 결과와 내 출하내역은 남긴다", () => {
  const s = sample(), was = JSON.stringify(s), b = J.bench(s, table, sig); let a = J.analyzed(null, s, J.bench(s, null, null), "t0"); A.equal(a.first, null); a = J.analyzed(a, s, b, "t1"); A.equal(a.log[0].why, "시장자료가 수집됨"); A.equal(a.first.at, "t1");
  const c = { ...b, ver: "v2", expected: b.expected + 1000, diff: b.diff - 1000 }, a2 = J.analyzed(a, s, c, "t2"); A.equal(a2.log.at(-1).why, "시장자료가 정정됨"); A.equal(a2.first.expected, b.expected); A.equal(a2.last.expected, b.expected + 1000); A.equal(JSON.stringify(s), was); A.equal(J.analyzed(a2, s, c, "t3").log.length, a2.log.length);
  s.rows[0].price = 46000; A.equal(J.analyzed(a2, s, J.bench(s, table, sig), "t4").log.at(-1).why, "출하내역을 수정함"); const m = J.stamp(s); s.memo = "메모"; A.equal(J.stamp(s), m);
});
test("말로 풀기는 계산값만 쓴다", () => { const s = sample(), a = J.analyzed(null, s, J.bench(s, table, sig), "t"); const t = J.say(s, a.last).join(" "); A.match(t, /55상자, 100kg/); A.match(t, /1,990,000원/); { const b = J.say(s, a.last, "", true).join(" "); A.doesNotMatch(b, /출하했습니다|판매금액은/); A.match(b, /시장 평균보다/); } A.doesNotMatch(t, /품질|때문/); A.match(J.say(s, null).join(" "), /아직 없습니다/); });
test("같은 규격끼리의 상대 실적", () => { const mk = (mine, avg) => { const s = ship([row(2, "특", 10, mine)]); return J.explode([s], { [s.id]: { last: { rows: { [s.rows[0].id]: { state: "ok", expected: avg * 10, actual: mine * 10 } } } } }); }; const r = J.relative(mk(40000, 40000), mk(44000, 48000)); A.deepEqual([r.specs, +r.mine.toFixed(1), +r.market.toFixed(1)], [1, 10, 20]); A.ok(r.gap < 0); });
test("정산 요약은 모르는 실수령액을 0원으로 치지 않는다", () => { const x = J.settled([sample(), sample({ settled: 1800000 }), sample({ settled: 1800000, paid: 1790000 }), sample({ status: "canceled" })]); A.deepEqual([x.waitN, x.unpaidN, x.unpaid, x.net, x.netN, x.unknown], [1, 2, 1810000, 3590000, 2, 1]); /* 2026-12-26 P0-01: 180만 원 가운데 179만 원만 들어온 건의 남은 1만 원도 미수금이다(전에는 0원으로 셌다) */ A.equal(x.perKg, 17950); });
test("복사와 양식은 날짜·상자·단가를 옮기지 않는다", () => { const s = sample({ settled: 5, memo: "비밀" }), c = J.copy(s); A.deepEqual([c.shipDate, c.auctionDate, c.settled, c.memo, c.rows[0].boxes, c.rows[0].price, c.rows[0].grade], ["", "", null, "", null, null, "특"]); A.notEqual(c.id, s.id); A.doesNotMatch(JSON.stringify(J.templateOf(s, "가")), /45000|비밀/); });

const data = (o = {}) => ({ ...Object.fromEntries(J.STORES.map((k) => [k, []])), ships: [sample({ created: "2026-12-22", updated: "2026-12-23" })], ...o });
test("백업: 왕복, 손상, 새 버전, 옛 버전 옮기기", () => {
  const d = data(), f = JSON.parse(JSON.stringify(J.pack(d, { a: 1 }, "t"))), x = J.inspect(f); A.deepEqual(x.error, []); A.deepEqual(x.warn, []); A.deepEqual(x.data.ships, JSON.parse(JSON.stringify(d.ships))); A.equal(x.sums.amount, 1990000);
  const bad = (m) => { const g = structuredClone(f); m(g); return J.inspect(g).error.length > 0; }; A.ok(bad((g) => (g.kind = "x"))); A.ok(bad((g) => (g.v = 99))); A.ok(bad((g) => g.data.ships.push(g.data.ships[0]))); A.ok(bad((g) => (g.data.ships[0].rows[0].boxes = 21))); A.ok(bad((g) => (g.data.ships[0].rows[0].price = "1"))); A.ok(bad((g) => (g.data.ships[0].auctionDate = "어제"))); A.ok(bad((g) => delete g.data.ships[0].rows)); A.ok(bad((g) => (g.data.farms = {}))); A.ok(J.inspect(null).error.length);
  const old = { ...f, v: 0 }, y = J.inspect(old, { 0: (o) => ({ ...o, data: { ...o.data, ships: o.data.ships.map((s) => ({ ...s, memo: "옮김" })) } }) }); A.deepEqual(y.error, []); A.equal(y.data.ships[0].memo, "옮김"); A.equal(old.data.ships[0].memo, ""); A.ok(J.inspect(old, {}).error.length);
});
test("합치기는 나중에 고친 쪽, 연결이 끊긴 곳은 알린다", () => { const a = sample({ updated: "2" }), older = { ...a, updated: "1", memo: "옛" }, newer = { ...a, updated: "3", memo: "새" }; A.equal(J.merge(data({ ships: [a] }), data({ ships: [older] })).data.ships[0].memo, ""); const m = J.merge(data({ ships: [a] }), data({ ships: [newer, sample()] })); A.equal(m.data.ships.length, 2); A.equal(m.data.ships[0].memo, "새"); A.deepEqual(m.count, { added: 1, newer: 1, kept: 0 }); A.ok(J.inspect(J.pack(data({ ships: [sample({ season: "없음" })] }), {}, "t")).warn.length); });
test("백업을 권하는 때", () => { const n = "2026-12-26T00:00:00Z"; A.equal(J.needBackup({ changes: 0 }, n), false); A.equal(J.needBackup({ changes: 1 }, n), true); A.equal(J.needBackup({ changes: 3, backupAt: "2026-12-25T00:00:00Z" }, n), false); A.equal(J.needBackup({ changes: 10, backupAt: "2026-12-25T00:00:00Z" }, n), true); });

const T = "2026-12-26", sms = (t, rule) => P.sms(t, { names: NM, today: T, rule });
test("문자: 한 줄에 여러 규격, 뜻이 안 정해지면 확인 필요", () => {
  const r = sms("[Web발신]\n[가락공판장] 홍길동님 12/11 설향 특 8 30,000원 특 1 20,000원 보통 3 9,000원"); A.equal(r.rows.length, 3); A.deepEqual(r.rows.map((x) => [x.row.grade, x.row.boxes, x.row.price]), [["특", 8, 30000], ["특", 1, 20000], ["보통", 3, 9000]]); const a = r.rows[0]; A.equal(a.dates.auctionDate, "2026-12-11"); A.deepEqual([a.market, a.corp, a.item, a.row.variety, a.state], ["110001", "11000102", "08-04", "설향", "check"]); A.ok(a.why.includes("중량 없음")); A.ok(a.why.includes("단가인지 금액인지 확인")); A.doesNotMatch(JSON.stringify(r), /홍길동/); A.equal(r.head, "가락공판장");
});
test("문자: 합계로 단가·금액을 가리고 계산이 안 맞으면 알린다", () => {
  const h = "[서울가락 중앙청과] 2026-12-23 딸기 설향\n"; let r = sms(h + "2kg 특 20상자 45,000원\n2kg 상 15상자 38,000원\n2kg 중 10상자 29,000원\n1kg 특 10상자 23,000원\n합계 1,990,000원\n수수료 80,000원 운송비 20,000원\n공제합계 100,000원\n정산금액 1,890,000원\n입금액 1,889,000원"); A.deepEqual(r.rows.map((x) => x.state), ["ok", "ok", "ok", "ok"]); A.deepEqual([r.total, r.cut, r.net, r.paid, r.got, r.off], [1990000, 100000, 1890000, 1889000, 1990000, 0]); A.deepEqual(r.cuts.map((x) => x.key), ["fee", "transport"]); A.deepEqual(r.rows.map((x) => x.row.wt), [2, 2, 2, 1]); A.equal(r.rows[0].corp, "11000103");
  r = sms(h + "2kg 특 20상자 900,000원\n2kg 상 15상자 570,000원\n총액 1,470,000원"); A.deepEqual(r.rows.map((x) => [x.row.price, x.row.amount, x.state]), [[45000, 900000, "ok"], [38000, 570000, "ok"]]);
  r = sms(h + "2kg 특 20상자 x 45,000원 = 900,000원"); A.equal(r.rows[0].state, "ok"); r = sms(h + "2kg 특 20상자 x 45,000원 = 890,000원"); A.equal(r.rows[0].state, "gap"); r = sms(h + "2kg 특 20상자 45,000원\n합계 999,000원"); A.notEqual(r.off, 0); A.ok(r.notes.length);
});
test("문자: 저장한 규칙, 모르는 등급, 전화·계좌번호, 읽을 수 없는 글", () => {
  const rule = { head: "가락공판장", money: "price", grades: { 기형: "등외" }, defaults: { wt: 2, unit: "kg", variety: "설향" } }, t = "[가락공판장] 12/11 설향 특 8 30,000원 기형 2 9,000원 문의 02-123-4567 계좌 123-456-789012"; A.equal(P.ruleFor(t, [rule]), rule); const r = sms(t, rule); A.deepEqual(r.rows.map((x) => [x.state, x.row.grade, x.row.wt, x.row.boxes]), [["ok", "특", 2, 8], ["ok", "등외", 2, 2]]); const q = sms(t); A.equal(q.rows[1].row.odd, "기형"); A.equal(q.rows.length, 2); A.doesNotMatch(JSON.stringify(r), /4567|789012/);
  A.equal(sms("안녕하세요 내일 뵙겠습니다").ok, false); A.equal(sms("").ok, false); A.ok(sms("12/11 설향 특 8상자").rows.every((x) => x.state === "bad"));
});
test("칸 읽기", () => {
  A.deepEqual(["45,000원", " 1 234 ", "(500)", "", "-", "₩3,000", 0].map(P.toNum), [45000, 1234, -500, null, null, 3000, 0]); A.equal(P.toNum("4만"), undefined); const d = (x) => P.toDay(x, T).d; A.deepEqual(["2026.12.23", "2026년 12월 3일", "20261223", "12/23", "3/2", "12월 31일", "2026-12-23 04:00"].map(d), ["2026-12-23", "2026-12-03", "2026-12-23", "2026-12-23", "2026-03-02", "2026-12-31", "2026-12-23"]); A.equal(d("2026-13-01"), undefined); A.equal(d(46379), "2026-12-23"); A.equal(d("1/30"), "2026-01-30"); A.deepEqual(P.toWt("500g"), { wt: 500, unit: "g" }); A.equal(P.toWt("큰것").wt, undefined);
});
test("CSV: 따옴표·줄바꿈·CP949·BOM·탭", () => {
  A.deepEqual(P.table('a,"b ""1"", c"\r\n"x\ny",2\r\n'), [["a", 'b "1", c'], ["x\ny", "2"]]); A.throws(() => P.table('a,"b')); A.deepEqual(P.table("a\tb\n1\t2,3"), [["a", "b"], ["1", "2,3"]]);
  const cp = Uint8Array.from([0xc7, 0xb0, 0xb8, 0xf1]); A.deepEqual(P.decode(cp), { text: "품목", enc: "CP949" }); A.equal(P.decode(new TextEncoder().encode("﻿품목")).enc, "UTF-8(BOM)"); A.throws(() => P.decode(Uint8Array.from([0x50, 0x4b, 3, 4])));
});
test("표 가져오기: 열 연결, 나쁜 줄, 묶기", () => {
  const t = P.table("우리 농장 출하장부\n경락일자,도매시장,법인,품목,품종,무게,등급,수량,단가,금액\n2026-12-23,서울가락,중앙청과,딸기,설향,2kg,특,20,45000,900000\n2026-12-23,서울가락,중앙청과,딸기,설향,1kg,특,10,23000,\n2026-12-23,서울가락,중앙청과,딸기,설향,1kg,특,열,23000,\n합계,,,,,,,30,,"), h = P.headRow(t), map = P.guessMap(t[h]), L = P.lines(t.slice(h + 1), map, { names: NM, today: T }); A.equal(h, 1); A.deepEqual([map.auctionDate, map.wt, map.boxes], [0, 5, 7]); A.deepEqual(L.map((x) => x.error.length > 0), [false, false, true, true]); const s = P.ships(L.filter((x) => !x.error.length)); A.equal(s.length, 1); A.equal(P.ships(L.slice(0, 2), {}, "each").length, 2); A.deepEqual([s[0].market, s[0].corp, s[0].item, s[0].variety, J.totals(s[0]).amount], ["110001", "11000103", "08-04", "설향", 1130000]);
});
test("내보낸 표를 다시 가져오면 합계가 같다. 수식은 실행되지 않는다", () => {
  const s = [sample({ memo: "=1+1", created: "2026-12-22", updated: "2026-12-22" }), sample({ status: "failed", auctionDate: "2026-12-21", created: "", updated: "" }), ship([row(2, "특", 10, 40000, { sold: 7, adjust: -500 })], { auctionDate: "2026-12-20" })], sh = J.sheet("ships", s, { today: T }), csv = Calc.csv(sh); A.match(csv, /'=1\+1/); const t = P.table(csv), L = P.lines(t.slice(1), P.guessMap(t[0]), { names: NM, today: T }); A.deepEqual(L.flatMap((x) => x.error), []); const b = P.ships(L), f = (l) => l.map((x) => { const y = J.totals(x); return [J.baseDay(x), y.sent, y.sold, y.amount, y.adjust]; }).sort(); A.deepEqual(f(b), f(s)); A.equal(b.find((x) => x.memo).memo, "=1+1");
  for (const k of ["costs", "settle", "bench"]) { const x = J.sheet(k, s, { today: T }); A.ok(x.every((r) => r.length === x[0].length), k); }
});
