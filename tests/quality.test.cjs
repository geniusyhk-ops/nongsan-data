// 품질 감사에서 재현한 오류의 회귀 시험. 화면 없이 계산만 본다: node --test tests/quality.test.cjs
const { test } = require("node:test"), { equal: eq, deepEqual, ok } = require("node:assert/strict");
const J = require("../journal/model.js");
const ship = (o = {}) => J.blank({ shipDate: "2026-12-25", auctionDate: "2026-12-26", itemName: "딸기", variety: "설향", market: "240001", marketName: "광주각화", rows: [J.blankRow({ wt: 2, grade: "특", size: "34개", boxes: 13, price: 47000 })], ...o });
const T = "2026-12-26", pay = (o) => J.payment(ship(o)), json = (x) => JSON.parse(JSON.stringify(x));

test("P0-01 정산 580,000원에 500,000원만 입금되면 부분 입금, 미수금 80,000원", () => {
  const s = ship({ settled: 580000, paid: 500000 }), p = J.payment(s); eq(p.pay, "part"); eq(p.unpaid, 80000); eq(p.settle, "done"); eq(J.statusOf(s, T), "partpaid"); eq(s.paid, 500000);
});
test("P0-01 같으면 완료, 많으면 초과, 정산금액 없이 입금만 있으면 확인 필요", () => {
  eq(pay({ settled: 580000, paid: 580000 }).pay, "done"); eq(J.statusOf(ship({ settled: 580000, paid: 580000 }), T), "paid"); eq(pay({ settled: 580000, paid: 580000 }).unpaid, 0);
  const o = pay({ settled: 580000, paid: 600000 }); eq(o.pay, "over"); eq(o.over, 20000); eq(o.unpaid, 0);
  const c = pay({ paid: 500000 }); eq(c.pay, "check"); eq(c.unpaid, null); eq(c.settle, "wait"); eq(J.statusOf(ship({ paid: 500000 }), T), "paycheck");
});
test("P0-01 0원과 미입력은 다르다", () => {
  eq(pay({ settled: 580000 }).pay, "wait"); eq(pay({ settled: 580000 }).unpaid, 580000); eq(pay({ settled: 580000, paid: 0 }).pay, "wait"); eq(pay({ settled: 580000, paid: 0 }).paid, 0); eq(pay({ settled: 580000 }).paid, null);
  eq(pay({ settled: 0 }).pay, "none"); eq(pay({}).settle, "wait"); eq(pay({}).unpaid, null); eq(pay({ status: "canceled" }).pay, "none"); eq(pay({ status: "returned" }).pay, "none");
});
test("P0-01 여러 번 나눠 입금: 300,000 + 200,000 뒤 80,000원", () => {
  let s = J.addPay(J.addPay(ship({ settled: 580000 }), { v: 300000, date: "2026-12-27" }), { v: 200000, date: "2026-12-28" }); eq(s.paid, 500000); eq(s.payDate, "2026-12-28"); eq(J.payment(s).unpaid, 80000); eq(J.paysOf(s).length, 2);
  s = J.addPay(s, { v: 80000, date: "2026-12-30" }); eq(J.payment(s).pay, "done"); eq(s.paid, 580000); s = J.dropPay(s, J.paysOf(s)[2].id); eq(s.paid, 500000); eq(J.payment(s).pay, "part");
  const old = J.addPay(ship({ settled: 580000, paid: 500000, payDate: "2026-12-27" }), { v: 80000, date: "2026-12-29" }); eq(old.paid, 580000); eq(J.paysOf(old)[0].v, 500000); eq(J.paysOf(old)[0].date, "2026-12-27");
  let z = J.addPay(ship({ settled: 100 }), { v: 100, date: "" }); z = J.dropPay(z, J.paysOf(z)[0].id); eq(z.paid, null); eq(J.payment(z).pay, "wait");
});
test("P0-01 옛 화면에서 누계를 바꾼 기록은 누계를 믿는다", () => { const s = { ...J.addPay(ship({ settled: 580000 }), { v: 300000, date: "2026-12-27" }), paid: 580000 }; deepEqual(J.paysOf(s).map((p) => p.v), [580000]); });
test("P0-01 합계의 미수금은 부분 입금의 남은 금액까지 센다", () => {
  const z = J.settled([ship({ settled: 580000, paid: 500000 }), ship({ settled: 100000 }), ship({ settled: 50000, paid: 50000 }), ship({ settled: 10000, paid: 12000 }), ship({ paid: 7000 }), ship({ settled: 99, status: "canceled" })]);
  eq(z.unpaid, 180000); eq(z.unpaidN, 2); eq(z.partN, 1); eq(z.over, 2000); eq(z.checkN, 1);
});
test("P0-01 정산표에 상태와 미수금이 들어가고 백업을 거쳐도 같다", () => {
  const s = J.addPay(J.addPay(ship({ settled: 580000 }), { v: 300000, date: "2026-12-27" }), { v: 200000, date: "2026-12-28" }), [h, r] = J.sheet("settle", [s], { today: T }), at = (n) => r[h.indexOf(n)];
  eq(at("상태"), "부분 입금"); eq(at("정산 상태"), "정산 완료"); eq(at("입금 상태"), "부분 입금"); eq(at("미수금"), 80000); eq(at("정산금액"), 580000); eq(at("입금금액"), 500000);
  const b = J.inspect(json(J.pack({ ships: [s] }, {}, "x"))); deepEqual(b.error, []); eq(J.payment(b.data.ships[0]).unpaid, 80000); eq(J.paysOf(b.data.ships[0]).length, 2);
  ok(J.inspect(json(J.pack({ ships: [{ ...s, pays: [{ id: "a", v: "많이" }] }] }, {}, "x"))).error.length);
});
test("P0-01 실수령액의 계산 순서(입금 → 정산)는 그대로다", () => { eq(J.money(ship({ settled: 580000, paid: 500000 })).best.v, 500000); eq(J.money(ship({ settled: 580000 })).best.v, 580000); });

test("P0-02 다른 농장의 작기·재배동은 연결하지 못한다", () => {
  const D = { farms: [{ id: "a", name: "가" }, { id: "b", name: "나" }], seasons: [{ id: "z", name: "작기", farm: "b", start: "2026-09-01" }], houses: [{ id: "h", name: "1동", farm: "b" }] };
  eq(J.farmMix(ship({ farm: "a", season: "z" }), D).length, 1); eq(J.farmMix(ship({ farm: "a", houses: ["h"] }), D).length, 1); eq(J.farmMix(ship({ farm: "b", season: "z", houses: ["h"] }), D).length, 0); eq(J.farmMix(ship({ season: "z" }), D).length, 0);
});

test("P0-07 토요일 출하의 예상 경매일은 휴장인 일요일을 건너뛴다", () => {
  const n = J.nextAuction("2026-12-26", "240001"); eq(n.day, "2026-12-28"); ok(n.why.includes("일요일")); eq(J.nextAuction("2026-12-24", "240001").day, "2026-12-25");
  eq(J.nextAuction("2026-12-26", "999999").day, "2026-12-27"); // 휴장 자료가 없는 시장은 단정하지 않는다
  eq(J.nextAuction("2026-12-26", "240001", { 240001: { week: [], dates: [] } }).day, "2026-12-27"); eq(J.nextAuction("2026-12-28", "240001", { 240001: { dates: ["2026-12-29"] } }).day, "2026-12-30");
  eq(J.closed("2027-02-07", "240001").sure, true); eq(J.closed("2027-02-08", "240001").sure, false); ok(J.closed("2027-02-08", "240001").why.includes("설")); ok(J.closed("2027-09-15", "240001").why.includes("추석")); eq(J.closed("2026-12-29", "240001"), null);
});
test("P0-07 오늘은 늘 한국 날짜다", () => { eq(J.today(Date.parse("2026-12-25T15:30:00Z")), "2026-12-26"); eq(J.today(Date.parse("2026-12-25T14:59:00Z")), "2026-12-25"); });

// 시험 감사에서 '계산을 틀리게 바꿔도 통과하던' 다섯 곳(변이 생존 M06·M07·M09·M12·M15). 값은 모두 손으로 셈했다
require("node:test")("손셈: 상자당 평균, 비용 비율, 정산 합계, 포장비 중복 제외, 원 반올림", () => {
  const A = require("node:assert/strict"), J = require("../journal/model.js"), line = (key, v, per) => ({ key, name: key, sign: -1, v, per });
  const s = J.blank({ shipDate: "2026-12-10", auctionDate: "2026-12-11", itemName: "딸기", rows: [J.blankRow({ wt: 2, unit: "kg", boxes: 10, sold: 8, price: 30000, cpack: 900, csort: 300 })] });
  A.equal(J.totals(s).perBox, 30000);                                                                      // 240,000원 ÷ 판매 8상자. 보낸 10상자로 나누면 24,000원
  A.equal(J.money(s).expected.deduct, 12000);                                                              // (900 + 300) × 보낸 10상자
  s.costs.expected = [line("packing", 5000, "total")]; A.equal(J.money(s).expected.deduct, 8000);          // 포장비는 적은 5,000원만, 선별비 3,000원
  s.costs.actual = [line("fee", 24000, "total")]; A.equal(J.money(s).burden, 10);                          // 24,000 ÷ 240,000
  s.costs.actual = [line("fee", 0.000625, "rate")]; A.equal(J.money(s).actual.deduct, 2);                  // 1.5원 → 2원
  const a = { ...s, id: "a", settled: 200000, paid: 150000 }, b = { ...s, id: "b", settled: 100000, paid: null }, o = J.settled([a, b]); A.deepEqual([o.settled, o.settledN, o.paid, o.unpaid], [300000, 2, 150000, 150000]);
});
