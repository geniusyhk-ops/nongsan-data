// scripts/build_pages.cjs와 주소 변환의 단위 시험.  node --test tests/pages.test.cjs
const test = require("node:test"), A = require("node:assert/strict"), K = require("../next/core.js"), B = require("../scripts/build_pages.cjs");
const CATS = { "08": "과일과채류", 12: "조미채소류" };
test("주소: 쪽 주소와 ?… 주소를 오가도 같은 조건이다", () => {
  for (const u of ["item/08-04/", "item/08-04/variety/13/", "item/08-04/market/110001/", "list/", "list/08/", "markets/", "stats/", "rank/up/", "rank/volup/", "market/110001/"]) A.equal(K.toPath(K.toQuery("/" + u, CATS), CATS), u, u);
  A.equal(K.toQuery("/item/08-04/index.html", CATS), K.toQuery("/item/08-04/", CATS)); A.equal(K.toQuery("/item/08-04", CATS), K.toQuery("/item/08-04/", CATS)); A.equal(K.toPath("?view=stats#high"), "stats/#high"); A.equal(K.toPath("?view=rank"), "rank/up/");
});
test("주소: 정렬·기간·깊은 조건·전체 거래는 쪽 주소가 되지 않는다", () => {
  for (const q of ["", "./", "?item=08-04", "?item=08-04&trade=all", "?item=08-04&trade=경매&period=7", "?item=08-04&variety=13&market=110001&trade=경매", "?item=08-04&variety=13&variety=14&trade=경매", "?item=08-04&trade=경매&tab=dist", "?view=list&sort=kg", "?view=list&cat=없는분류", "?view=market&market=110001&corp=11000103", "?view=fav", "?view=rank&sort=up&kind=fish"]) A.equal(K.toPath(q, CATS), null, q);
  for (const p of ["/", "/nothing/here", "/item/", "/item/08-04/grade/11/", "/item/08-04/variety/", "/journal/", "/item/08-04/variety/13/more"]) A.equal(K.toQuery(p, CATS), "", p);
});
const ix = { items: { "08-04": { name: "딸기", cat: "과일과채류" }, "12-01": { name: "양파", cat: "조미채소류" } } }, home = { items: { "08-04": { cat: "과일과채류" }, "12-01": { cat: "조미채소류" } } }, D = ["1", "2", "3", "4", "5"];
const make = (n, d = 5) => ({ "08-04": { n, d, variety: { 13: { name: "설향", n: n * 0.8, d }, 99: { name: "기타", n, d }, 1: { name: "딸기", n, d }, 14: { name: "금향", n: n * 0.95, d } }, market: { 110001: { name: "가락", n: n * 0.5, d, days: D.slice(0, d) } } } }), of = (r) => r.PAGES.filter((u) => /^(item|market)\//.test(u));
test("쪽을 내는 조건: 거래가 적거나, 며칠뿐이거나, 품목 쪽과 거의 같으면 내지 않는다", () => {
  A.deepEqual(of(B.choose(make(1000), ix, home, D)), ["item/08-04/", "item/08-04/variety/13/", "item/08-04/market/110001/", "market/110001/"]); A.deepEqual(of(B.choose(make(99), ix, home, D)), []); A.deepEqual(of(B.choose(make(1000, 4), ix, home, D)), []); A.deepEqual(of(B.choose(make(240), ix, home, D)), ["item/08-04/"]);
});
test("이미 낸 쪽은 기준의 절반까지 지킨다", () => { const was = new Set(["item/08-04/"]); A.deepEqual(of(B.choose(make(60), ix, home, D, was)), ["item/08-04/"]); A.deepEqual(of(B.choose(make(49), ix, home, D, was)), []); });
test("이름이 '기타'이거나 겹치는 품목·품종은 하나만 낸다", () => { const c = make(1000)["08-04"], x = { items: { "08-04": { name: "딸기", cat: "과" }, "08-05": { name: "딸기", cat: "과" }, "08-99": { name: "기타", cat: "과" } } }; c.variety[15] = { name: "설향", n: 700, d: 5 }; const r = of(B.choose({ "08-05": { ...c, n: 900 }, "08-04": c, "08-99": c }, x, home, D)); A.ok(r.every((u) => !/08-05|08-99|variety\/15/.test(u)), r.join()); A.ok(r.includes("item/08-04/variety/13/")); });
test("배포된 쪽이 뒤처졌는지", () => { const cur = { release: "b", built: "2026-12-26T13:00" }, at = Date.parse("2026-12-26T15:00:00+09:00"); A.equal(B.same(cur, { release: "b" }), true); A.equal(B.same(cur, null), false); A.equal(B.behind(cur, { release: "a" }, 3, at), false); A.equal(B.behind(cur, { release: "a" }, 1, at), true); A.equal(B.behind(cur, { release: "b" }, 1, at), false); });
test("칸 채우기: 안쪽 칸과 $ 글자", () => { A.equal(B.fill('<div id="a"></div><p id="b">옛것</p>', { a: '<ul id="c"><li>기다림</li></ul>', c: "$1$&", b: "새것", z: "없음" }), '<div id="a"><ul id="c">$1$&</ul></div><p id="b">새것</p>'); });
