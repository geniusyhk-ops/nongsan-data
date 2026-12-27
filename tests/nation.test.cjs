// 상위 품목·품종 계층 계산(next/nation.js). 실행: node --test tests/nation.test.cjs
// 자료는 지어낸 것이다. 실제 공개 자료가 있으면(precise/data) 딸기·사과·포도로 합계도 맞춰 본다
const { test } = require("node:test"), A = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), C = require("../precise/calc.js"), N = require("../next/nation.js");
// 줄: [시장, 법인, 품종, 품종이름, 등급, 단가, 상자, 건수, 상태]. 모두 2kg 상자
function table(day, L, trade = () => "경매") {
  const col = (f, g) => { const v = [], n = [], ix = L.map((r, i) => { const k = f(r, i); let j = v.indexOf(k); if (j < 0) { j = v.push(k) - 1; n.push(g ? g(r) : k); } return j; }); return [v, g ? n : null, ix]; }, one = (x, y = null) => [[x], y && [y], null];
  return C.decode({ rows: L.length, p: L.map((r) => r[5]), q: L.map((r) => r[6]), n: L.map((r) => r[7] || 1), k: L.map((r) => r[8] || 0), a: {}, bad: L.map(() => 0), c: { variety: col((r) => r[2], (r) => r[3]), market: col((r) => r[0]), corp: col((r) => r[1], (r) => r[1]), uq: one(2), unit: one("12", "kg"), grade: col((r) => r[4], (r) => r[4]), size: one("."), pack: one("101", "상자"), sido: one("전남"), gu: one("담양"), trade: col((r, i) => trade(r, i)), ship: one("."), kind: one(".") } }, day);
}
const D1 = "2026-12-23", D2 = "2026-12-24", S = ["13", "설향"], J = ["24", "죽향"], U = ["00", "품종 미구분"];
const before = table(D1, [["M1", "C1", ...S, "특", 50000, 100], ["M1", "C1", ...S, "상", 20000, 900], ["M2", "C2", ...S, "특", 40000, 500], ["M1", "C1", "31", "금실", "특", 60000, 10]]), now = table(D2, [["M1", "C1", ...S, "특", 50000, 900], ["M1", "C1", ...S, "상", 20000, 100], ["M1", "C1", ...J, "특", 70000, 50, 2], ["M1", "C1", ...U, "특", 10000, 50], ["M1", "C1", ...S, "특", 99999, 7, 1, 1]]);
const go = (cond) => N.overview([before, now], cond, [D2], D1, [D1, D2]);

test("품종·시장·중량·등급을 바꿔도 상위 집계는 그대로다", () => {
  const base = go({ trade: ["경매"] }), pick = (o) => [o.stat.kg, o.stat.amount, o.stat.trades, o.stat.perKg, o.markets, o.kinds, JSON.stringify(o.chg.same)];
  for (const c of [{ variety: ["13"] }, { variety: ["24"] }, { market: ["M2"] }, { wt: ["9|12"] }, { grade: ["상"], corp: ["C2"], area: ["x"], pack: ["9"] }]) A.deepEqual(pick(go({ trade: ["경매"], ...c })), pick(base));
  A.notEqual(go({ trade: ["정가수의"] }).stat.trades, base.stat.trades);
});
test("품종별 합계는 상위 집계와 같고 미구분도 들어간다", () => {
  const o = go({ trade: ["경매"] }), sum = (k) => o.rows.reduce((a, r) => a + r.s[k], 0); for (const k of ["kg", "amount", "trades"]) A.equal(sum(k), o.stat[k]);
  A.equal(o.stat.amount, 900 * 50000 + 100 * 20000 + 50 * 70000 + 50 * 10000); A.ok(o.rows.some(N.UNKNOWN)); A.equal(o.kinds, 2, "미구분은 품종 수로 세지 않는다"); A.ok(Math.abs(o.rows.reduce((a, r) => a + r.share, 0) - 100) < 1e-9 && Math.abs(o.rows.reduce((a, r) => a + r.shareAmount, 0) - 100) < 1e-9);
});
test("거래가 없는 품종도 최근 거래일과 함께 남는다", () => { const r = go({}).rows.find((x) => x.name === "금실"); A.equal(r.s.trades, 0); A.equal(r.last, D1); A.equal(r.chg, null); });
test("구성만 바뀐 날: 전체 평균은 오르지만 같은 규격 등락은 0이다", () => {
  const only = (t) => [t, C.filter(t, { corp: ["C1"], variety: ["13"] })], c = N.change([only(now)], [only(before)]); A.ok(c.price > 100); A.ok(Math.abs(c.same.pct) < 1e-9); A.ok(c.same.cover > 0.9);
});
test("한쪽 날에만 자료가 있는 법인은 거래량 증감에서 뺀다", () => { const c = go({}).chg; A.equal(c.both, 1); A.equal(c.corpsBefore, 2); A.ok(Math.abs(c.kg - ((1100 / 1010) * 100 - 100)) < 1e-9, "C2의 500상자를 감소로 세지 않는다"); });
test("직전 거래일이 없으면 증감을 만들지 않는다", () => A.equal(N.overview([now], {}, [D2], null, [D2]).chg, null));
test("품종 표: 앞 몇 개 + 검색해 온 품종, 검색·정렬", () => {
  const o = go({}); A.deepEqual(N.visible(o.rows, { limit: 1, picked: ["31"] }).map((r) => r.name), ["설향", "금실"]); A.deepEqual(N.visible(o.rows, { q: "ㅈㅎ" }).map((r) => r.name), ["죽향"]); A.equal(N.visible(o.rows, { sort: "price", all: true })[0].name, "죽향"); A.equal(N.visible(o.rows, { all: true }).length, 4); A.equal(N.visible(o.rows, { sort: "price", all: true }).at(-1).name, "금실", "거래 없는 품종은 맨 뒤");
});
test("품종 구분이 없거나 하나뿐인 품목", () => { const r = (v, name) => ({ v, name, s: { trades: 1 } }); A.equal(N.shape([r("00", "품종 미구분")], "쑥갓"), "none"); A.equal(N.shape([r("01", "쑥갓")], "쑥갓"), "one"); A.equal(N.shape([r("01", "가"), r("02", "나")], "쑥갓"), "many"); });

const DATA = path.join(__dirname, "../precise/data"), real = fs.existsSync(DATA + "/home.json");
test("실제 자료: 품종 합계 = 품목 합계, 공개 파일에서 따로 셈한 값", { skip: !real }, () => {
  const j = (f) => JSON.parse(fs.readFileSync(path.join(DATA, f), "utf8")), home = j("home.json"), day = home.day, KG = { g: 0.001, kg: 1, "ton(M/T)": 1000 }; let seen = 0;
  for (const i of Object.keys(home.items)) {
    const raw = j(`d/${i}/${day}.json`), c = raw.c, at = (k, x, n = 0) => c[k][n][c[k][2] ? c[k][2][x] : 0]; let kg = 0, a = 0, n = 0;
    raw.p.forEach((p, x) => { if (raw.k[x] || at("trade", x) !== "경매") return; const w = KG[at("unit", x, 1)] * at("uq", x) || 0; kg += w * raw.q[x]; a += raw.a[x] ?? p * raw.q[x]; n += raw.n[x]; });
    const o = N.overview([C.decode(raw, day)], { trade: ["경매"], variety: ["13"] }, [day], null, [day]), close = (x, y, t) => A.ok(Math.abs(x - y) <= Math.max(1, y) * 1e-9, `${i} ${t} ${x} ${y}`);
    close(o.stat.kg, kg, "kg"); close(o.stat.amount, a, "금액"); A.equal(o.stat.trades, n); for (const [k, v] of [["kg", kg], ["amount", a], ["trades", n]]) close(o.rows.reduce((s, r) => s + r.s[k], 0), v, "품종 합 " + k); if (kg) A.ok(Math.abs(o.stat.perKg - home.items[i].price) < 0.0051, i + " 평균"), seen++;
  }
  A.ok(seen > 100, `품목 ${seen}개`);
  const b = home.board; for (const k of ["amount", "kg", "trades", "items", "up", "down", "flat", "none"]) A.ok(Math.abs(b.groups.reduce((s, g) => s + g[k], 0) - b[k]) <= 3, "분류 합계 " + k); A.equal(b.items, Object.keys(home.items).length);
});
