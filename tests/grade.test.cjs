// 실행: node --test tests/grade.test.cjs   가격순 규격 추천과 시세 조건 넘기기. 값은 지어낸 것이다
const test = require("node:test"), A = require("node:assert/strict"), G = require("../journal/grade.js"), Q = require("../journal/quick.js");
const r = (wt, price, boxes = 5, o = {}) => ({ on: true, itemName: "딸기", variety: "설향", day: "2026-12-11", market: "110001", corpName: "농협가락(공)", grade: "특", wt, unit: "kg", price, boxes, specState: "", ...o }), names = (L) => L.map((x) => x.specName), run = (L, s = [], o) => G.apply(L, s, o);
test("중량마다 따로 순위를 매긴다: 문자 사례", () => A.deepEqual(names(run([r(2, 30000, 8), r(2, 20000, 1), r(1, 14000, 40)])), ["2단 특", "2단 상", "특"]));
test("2kg과 1kg의 세 차례", () => { A.deepEqual(names(run([r(2, 10), r(2, 30), r(2, 20)])), ["2단 보통", "2단 특", "2단 상"]); A.deepEqual(names(run([r(1, 30), r(1, 20), r(1, 10)])), ["특", "기형", "바라"]); });
test("같은 가격은 같은 규격이고 줄을 합치지 않는다", () => { const L = run([r(2, 30, 3), r(2, 30, 7), r(2, 20)]); A.deepEqual(names(L), ["2단 특", "2단 특", "2단 상"]); A.deepEqual(L.map((x) => x.boxes), [3, 7, 5]); });
test("기존 방식을 고르면 같은 가격도 줄마다 한 단계씩", () => A.deepEqual(names(run([r(2, 30), r(2, 30), r(2, 20)], [], { mode: "row" })), ["2단 특", "2단 상", "2단 보통"]));
test("가격이 넷이면 마지막 규격을 쓰고 확인을 받는다", () => { const L = run([r(2, 40), r(2, 30), r(2, 20), r(2, 10)]); A.deepEqual(names(L), ["2단 특", "2단 상", "2단 보통", "2단 보통"]); A.deepEqual(L.map((x) => x.ask), [false, false, false, true]); });
test("법인·품종·날짜·입력 묶음마다 따로", () => {
  for (const o of [{ corpName: "㈜중앙청과" }, { variety: "금실" }, { day: "2026-12-12" }, { batch: "b" }, { market: "110008" }]) A.deepEqual(names(run([r(2, 30), r(2, 20, 5, o)])), ["2단 특", "2단 특"], JSON.stringify(o));
});
test("고르지 않은 줄, 가격이나 상자 수가 없는 줄, 취소, 중량 모르는 줄은 순위에서 뺀다", () => {
  for (const o of [{ on: false }, { price: null }, { boxes: 0 }, { canceled: true }, { wt: null }]) { const L = run([r(2, 30, 5, o), r(2, 20)]); A.deepEqual(names(L), ["", "2단 특"], JSON.stringify(o)); }
});
test("직접 고르거나 확인한 규격은 가격을 고쳐도 그대로", () => {
  const s = G.defaults("딸기").find((x) => x.name === "1단 3×5"); let L = run([r(2, 30), r(2, 20)]); L[0] = G.choose(L[0], s); A.deepEqual([L[0].tiers, L[0].nx, L[0].ny, L[0].specState], [1, 3, 5, "user"]); L[0].price = 5; L = run(L); A.equal(L[0].specName, "1단 3×5"); A.equal(L[1].specName, "2단 특", "나머지만 다시 매긴다");
  const c = G.confirm(run([r(2, 30)])[0], []); A.deepEqual([c.specState, c.tiers, c.pgrade], ["ok", 2, "특"]); A.equal(run([{ ...c, price: 1 }, r(2, 30)])[0].specName, "2단 특");
  A.equal(run([{ ...r(2, 10), specName: "특대 선물용", specState: "slip" }, r(2, 30)])[0].specName, "특대 선물용");
});
test("자동 추천은 이름만 붙이고 단수·선별등급을 채우지 않는다", () => { const x = run([r(2, 30)])[0]; A.equal(x.tiers, undefined); A.equal(x.pgrade, undefined); });
test("중량을 바꾸면 맞지 않는 직접 규격은 다시 확인받는다", () => { const x = G.choose(r(2, 30), G.defaults("딸기")[3]); A.equal(G.reweigh(x, 1, "kg", []).specState, "check"); A.equal(G.reweigh(x, 1, "kg", []).specName, "1단 3×4"); A.equal(G.reweigh(x, 2, "kg", []).specState, "user"); A.equal(G.reweigh(run([r(2, 30)])[0], 1, "kg", []).specState, "auto"); });
test("다른 품목에는 딸기 규격을 쓰지 않고, 내 규격이 있으면 쓴다", () => {
  A.deepEqual(names(run([r(2, 30, 5, { itemName: "감귤", variety: "" })])), [""]); const s = [{ id: "a", name: "로얄", itemName: "감귤", wt: 2, unit: "kg", rank: 1, use: true }]; A.deepEqual(names(run([r(2, 30, 5, { itemName: "감귤", variety: "" })], s)), ["로얄"]); A.deepEqual(names(run([r(2, 30, 5, { itemName: "감귤" })], [{ ...s[0], use: false }])), [""]);
});
test("품종·법인용 차례가 있으면 그것을 먼저 쓴다", () => {
  const S = [{ id: "1", name: "가", itemName: "딸기", wt: 2, unit: "kg", rank: 1 }, { id: "2", name: "나", itemName: "딸기", variety: "금실", wt: 2, unit: "kg", rank: 1 }, { id: "3", name: "다", itemName: "딸기", corpName: "㈜중앙청과", wt: 2, unit: "kg", rank: 1 }];
  A.equal(run([r(2, 1)], S)[0].specName, "가"); A.equal(run([r(2, 1, 1, { variety: "금실" })], S)[0].specName, "나"); A.equal(run([r(2, 1, 1, { variety: "금실", corpName: "㈜중앙청과" })], S)[0].specName, "다");
});
test("끄면 붙이지 않는다", () => A.deepEqual(names(run([r(2, 30)], [], { on: false })), [""]));
test("시세 조건 넘기기: 하나로 정해진 것만 옮기고 나머지는 묻는다", () => {
  const nm = { variety: { 13: "설향" }, market: { 110001: "서울가락" }, corp: { 11000102: "농협가락(공)" }, wt: { "2|12": "2kg" }, grade: { 11: "특" } }, name = (k, v) => nm[k]?.[v] ?? v;
  const a = Q.handover({ variety: ["13"], market: ["110001"], corp: ["11000102"], wt: ["2|12"], grade: ["11"], trade: ["경매"], area: ["경상남도|산청군"] }, { item: "08-04", itemName: "딸기", days: ["2026-12-11"], name }); A.deepEqual(a.ask, []); A.deepEqual([a.head.corpName, a.spec.wt, a.spec.unit, a.spec.grade, a.place.sigungu], ["농협가락(공)", 2, "kg", "특", "산청군"]);
  const b = Q.handover({ variety: ["13", "31"], market: ["110001"] }, { item: "08-04", itemName: "딸기", days: [], name }); A.deepEqual(b.ask, ["auctionDate", "variety", "corp", "trade"]); A.equal(b.head.variety, "");
});
