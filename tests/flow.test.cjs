// 시장 흐름 계산(next/flowcalc.js). node --test tests/flow.test.cjs
const test = require("node:test"), A = require("node:assert/strict"), F = require("../next/flowcalc.js"), near = (a, b, e = 1e-9) => A.ok(Math.abs(a - b) < e, `${a} ≠ ${b}`);
const days = ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-28"];
test("하루는 직전 거래일과, 7일은 앞 7일과 견준다", () => {
  A.deepEqual(F.windows(days, "2026-12-21", 1), { now: [6], was: [5] }); const w = F.windows(days, "2026-12-27".replace("27", "26"), 7); A.deepEqual(w.now.map((i) => days[i]), days.slice(6, 12)); A.deepEqual(w.was, []);          // 앞 기간이 12-13부터라 자료가 모자란다
  A.deepEqual(F.windows(["2026-12-13", ...days], "2026-12-26", 7).was.length, 7); A.deepEqual(F.windows(["2026-12-01", "2026-12-14"], "2026-12-14", 1).was, []);
});
test("가격은 물량 가중평균이고, 거래가 적거나 앞 기간이 없으면 변화를 말하지 않는다", () => {
  const x = { k: [10, 30, 20], a: [100, 600, 500] }; let r = F.change(x, { now: [1, 2], was: [0] }); near(r.price, 22); near(r.dp, 120); near(r.dk, 400); near(r.da, 1000);
  A.equal(F.change(x, { now: [1], was: [0] }, 200).dp, null); r = F.change(x, { now: [1], was: [] }); A.deepEqual([r.dp, r.dk, r.da], [null, null, null]); A.equal(F.change({ k: [0], a: [0] }, { now: [0], was: [] }).price, null);
  near(F.mean([{ dp: 10, amount: 300 }, { dp: -10, amount: 100 }, { dp: null, amount: 900 }]), 5); A.equal(F.mean([{ dp: null, amount: 1 }]), null);
});
test("가격 지수는 구성이 바뀌어도 값이 그대로면 100이다", () => {
  const B = [{ at: [0] }, { at: [1] }], same = F.index([{ k: [10, 1], a: [10000, 1000] }, { k: [1, 50], a: [10, 500] }], B); near(same[0], 100); near(same[1], 100);
  const up = F.index([{ k: [10, 10], a: [100, 300] }], B); near(up[0], 50); near(up[1], 150); A.equal(F.index([{ k: [0, 1], a: [0, 5] }], B)[0], null);
});
test("시세밭 지수는 값이 있는 앞선 날과 견주고, 너무 벌어지면 견주지 않는다", () => {
  const d = ["2026-12-14", "2026-12-21", "2026-12-22", "2026-12-23"], v = [80, 100, null, 110]; near(F.past(d, v, 3, 0), 10); near(F.past(d, v, 3, 7), 37.5); A.equal(F.past(d, v, 3, 364), null); A.equal(F.past(d, v, 0, 0), null);
});
test("직거래 가격: 최소 가격으로 팔면 공판장에 낼 때와 같은 금액이 남는다", () => {
  const { directCalc: D } = require("../next/direct.js"), x = { kg: 2, count: null, auc: { p: 17000 }, who: { p: 22000, u: "kg" }, ret: { p: 26000, u: "kg" }, own: null, fee: 7, haul: 1500, pack: 1200, ship: 4000, pct: 6, price: null }; let r = D(x);
  near(r.net, 30120, 1e-6); A.deepEqual([r.gross, r.least, r.who, r.ret, r.price, r.missing], [34000, 37600, 44000, 52000, 44800, []]); near(r.left, 44800 * 0.94 - 5200); near(r.gain, r.left - 30120); r = D({ ...x, price: r.least }); A.ok(r.gain >= 0 && r.gain < 100);
  r = D({ ...x, ret: { p: 1700, u: "개" }, fee: null }); A.equal(r.ret, null); A.equal(r.price, r.least); A.deepEqual(r.missing, ["fee"]); A.equal(D({ ...x, ret: { p: 1700, u: "개" }, count: 10 }).ret, 17000); A.equal(D({ ...x, own: 20000 }).gross, 20000);
});
test("가격 추이: 세 값이 모두 있는 첫 주를 기준으로 삼는다", () => {
  const { trend3: T } = require("../next/direct.js"), t = { from: "2026-12-07", a: [90, 100, null, 120], w: [null, 200, 210, 220], r: [300, 310, 320, 330] }; let x = T(t, 52);
  A.deepEqual([x.base.d, x.base.a, x.rows.length, x.keys], ["2026-12-14", 100, 3, ["a", "w", "r"]]); A.equal(T(t, 3).base.d, "2026-12-14"); A.equal(T(t, 2), null, "경매가 한 주뿐이면 견주지 않는다"); x = T({ ...t, w: [null, null, null, null] }, 52); A.deepEqual([x.keys, x.base.d], [["a", "r"], "2026-12-07"]); A.equal(T({ ...t, w: [null, null, null, null], r: [null, null, null, null] }, 52), null);
});
test("주 묶음은 월요일부터", () => { const B = F.buckets(days, "2026-12-15", true); A.deepEqual(B.map((b) => [b.key, b.from, b.to, b.at.length]), [["2026-12-14", "2026-12-15", "2026-12-19", 5], ["2026-12-21", "2026-12-21", "2026-12-26", 6], ["2026-12-28", "2026-12-28", "2026-12-28", 1]]); });
test("네모의 넓이는 값에 비례하고 상자를 빈틈없이 채운다", () => {
  const v = [50, 20, 12, 8, 5, 3, 1, 1], R = F.tiles(v.map((x) => ({ v: x })), 0, 0, 400, 300); A.equal(R.length, v.length); R.forEach(([x, y, w, h], i) => { near(w * h, (v[i] / 100) * 120000, 1e-6); A.ok(x >= -1e-9 && y >= -1e-9 && x + w <= 400.001 && y + h <= 300.001); });
  for (let i = 0; i < R.length; i++) for (let j = i + 1; j < R.length; j++) { const [a, b, c, d] = R[i], [e, f, g, h] = R[j]; A.ok(a + c <= e + 1e-6 || e + g <= a + 1e-6 || b + d <= f + 1e-6 || f + h <= b + 1e-6, "겹침"); }
});
test("묶음 칸이 맨 뒤에 커도 넓이는 맞다", () => { const v = [20, 12, 8, 5, 55]; F.tiles(v.map((x) => ({ v: x })), 0, 0, 340, 400).forEach(([, , w, h], i) => near(w * h, (v[i] / 100) * 136000, 1e-6)); });
test("합계", () => A.deepEqual(F.total([{ k: [1, 2], a: [3, 4] }, { k: [5, 0], a: [1, 0] }], 2, "x", "합"), { key: "x", name: "합", k: [6, 2], a: [4, 4] }));
