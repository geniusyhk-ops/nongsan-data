// 가짜 출하 기록 백업 파일. 실제 농가 자료가 아니다. 실행: node tests/journal_fake.cjs <건수> <파일>
const J = require("../journal/model.js"), fs = require("fs");
module.exports = (n, last = "2026-12-24") => {
  let s = 7; const R = (a, b) => { s = (s * 16807) % 2147483647; return a + Math.floor(s / 2147483647 * (b - a + 1)); }, stores = Object.fromEntries(J.STORES.map((k) => [k, []])), at = "2026-12-25T00:00:00.000Z";
  stores.farms.push({ id: "f1", name: "시험농장", created: at, updated: at }); const years = [...Array(Math.ceil(n / 1500) + 1)].map((_, i) => 2026 - i);
  for (const y of years) stores.seasons.push({ id: "s" + y, name: `${y}~${y + 1} 딸기 작기`, start: `${y}-09-01`, end: y === 2026 ? "" : `${y + 1}-08-31`, item: "08-04", created: at, updated: at }); for (const k of [1, 2, 3]) stores.houses.push({ id: "h" + k, name: `${k}동`, season: "", created: at, updated: at });
  const CORP = [["11000101", "서울청과㈜"], ["11000103", "㈜중앙청과"], ["11000104", "동화청과㈜"], ["11000105", "한국청과㈜"]], SPEC = [[2, "특", 42000], [2, "상", 36000], [2, "중", 28000], [1, "특", 21000], [0.5, "특", 11000]];
  for (let i = 0; i < n; i++) {
    const day = i < 40 ? J.addDays(last, -(i >> 1)) : J.addDays(last, -Math.floor(i / n * 365 * Math.max(1, n / 1500))), [corp, corpName] = CORP[R(0, 3)], y = +day.slice(0, 4) - (day.slice(5) < "09-01" ? 1 : 0), h = R(0, 3);
    const o = J.blank({ id: "fake-" + i, farm: "f1", season: stores.seasons.some((z) => z.id === "s" + y) ? "s" + y : "", shipDate: J.addDays(day, -1), auctionDate: day, item: "08-04", itemName: "딸기", variety: "설향", market: "110001", marketName: "서울가락", corp, corpName, houses: h ? ["h" + h] : [], source: "시험", created: at, updated: at });
    o.rows = SPEC.map(([wt, grade, p], k) => J.blankRow({ id: `r${i}-${k}`, wt, grade, boxes: R(1, 40), price: p + R(-8, 8) * 500 })); const t = J.totals(o); if (i % 3 === 0) { o.settled = Math.round(t.amount * 0.92); o.settleDate = day; if (i % 2) { o.paid = o.settled; o.payDate = day; } } stores.ships.push(o);
  } return J.pack(stores, {}, at);
};
if (require.main === module) { const [n, f] = process.argv.slice(2); fs.writeFileSync(f, JSON.stringify(module.exports(+n))); }
