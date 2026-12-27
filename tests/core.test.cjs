// next/core.js 단위 시험: 저장 구조, 재방문 비교, 자료 상태 안내, 시장·법인 검색.  node --test tests/core.test.cjs
const test = require("node:test"), A = require("node:assert/strict"), K = require("../next/core.js"), C = require("../precise/calc.js");
const known = [["08-04"], Object.keys(C.DIMS), C.LINES, Object.keys(C.PER)], store = (o) => ({ getItem: (k) => (k in o ? o[k] : null) });
const fav = { id: "x", text: "딸기", s: { item: "08-04", cond: { variety: ["13"] }, unit: "auto" } };
test("저장본: 깨진 값·모르는 품목·이상한 조건은 버리고 나머지는 살린다", () => {
  for (const bad of ["{", "null", "[]", "3", '{"favs":5,"costs":[],"recent":{}}']) A.deepEqual(K.read(store({ [K.KEY]: bad }), ...known), K.blank());
  const r = K.clean({ favs: [fav, { ...fav, s: { item: "99-99", cond: {} } }, { ...fav, s: { item: "08-04", cond: { hack: ["1"] } } }, null], recent: [{ url: "javascript:alert(1)", text: "x" }, { url: "?item=08-04", text: "딸기" }], last: { item: "99-99", cond: {} }, prefs: { trade: "몰라" } }, ...known);
  A.equal(r.favs.length, 1); A.deepEqual(r.recent.map((x) => x.url), ["?item=08-04"]); A.equal(r.last, null); A.equal(r.prefs.trade, "경매");
});
test("3단계 화면의 관심 품목을 이어받는다", () => { A.equal(K.read(store({ [K.OLD]: JSON.stringify({ favs: [fav], recent: [], marks: ["110001"] }) }), ...known).favs.length, 1); });
test("비용 설정: 숫자 모양만, 기본 항목의 이름과 부호는 바꿀 수 없다", () => { const l = (o) => ({ key: "fee", name: "가짜", sign: 1, v: "7", per: "rate", ...o }), r = K.clean({ costs: { a: { name: "가락", lines: [l({}), l({ v: "1e9" }), l({ v: "<b>" }), l({ per: "?" }), l({ key: "x1", name: "내 비용", sign: -1, v: "", per: "box" })] } } }, ...known).costs.a.lines; A.equal(r.length, 2); A.deepEqual([r[0].name, r[0].sign, r[1].name], [C.LINES.fee[0], -1, "내 비용"]); });
test("저장 구조에 내 가격과 상자 수 칸이 없다", () => { A.ok(!/price|boxes|mine/.test(JSON.stringify(K.clean({ price: 45000, boxes: 3, mine: { price: 1 }, favs: [{ ...fav, price: 45000 }] }, ...known)))); });
const at = (h) => new Date(Date.parse("2026-12-24T00:00:00Z") + h * 36e5).toISOString(), now = (day, v, per = "상자당") => ({ day, v, per });
test("재방문: 같은 방문 안에서는 기준이 그대로, 6시간 뒤에는 옮겨 간다", () => { let f = K.visit(fav, now("2026-12-23", 100), at(0)); A.equal(f.seen, null); f = K.visit(f, now("2026-12-23", 100), at(1)); A.equal(f.seen, null); f = K.visit(f, now("2026-12-24", 130), at(24)); A.equal(f.seen.v, 100); const g = K.visit(f, now("2026-12-24", 130), at(25)); A.equal(g.seen.v, 100); A.equal(K.visit(g, now("2026-12-26", 90), at(60)).seen.v, 130); });
test("정정으로 달라진 몫과 실제 변화를 나눈다", () => { const s = { ...now("2026-12-23", 100), at: at(0) }; let c = K.change(s, now("2026-12-24", 130), 110); A.deepEqual([c.kind, c.base, c.diff, c.fixed], ["new", 110, 20, 10]); c = K.change(s, now("2026-12-23", 110), 110); A.deepEqual([c.kind, c.diff, c.fixed], ["fixed", 0, 10]); A.equal(K.change(s, now("2026-12-23", 100), 100).kind, "same"); A.equal(K.change(s, now("2026-12-24", 9, "kg당"), 100).kind, "unit"); A.equal(K.change(null, now("2026-12-24", 9)), null); });
const D = "2026-12-24", day = { missing: [], absent: {}, settled: true }, N = (s, o = {}, cond = {}, x = {}) => K.notices({ s: { trades: 100, mixed: [], packs: ["2|1"], days: [D], ...s }, days: { [D]: { ...day, ...o } }, cond, names: { M: "가락", N: "강서" }, newest: D, today: "2026-12-25", ...x }).map((n) => n.id);
test("자료 상태: 이상 없음, 정정 대기, 누락, 표본 부족, 섞임, 오래됨", () => { A.deepEqual(N({}), ["ok"]); A.deepEqual(N({}, { settled: false }), ["settle"]); A.equal(N({}, { missing: ["M"] })[0], "market"); A.deepEqual(N({}, { missing: ["M"] }, { market: ["N"] }), ["ok"]); A.deepEqual(N({}, { absent: { M: ["법인"] } }), ["corp"]); A.deepEqual(N({}, { absent: { M: ["법인"] } }, { corp: ["1"] }), ["ok"]); A.deepEqual(N({ trades: 5 }), ["few"]); A.deepEqual(N({ mixed: ["size"] }), ["mixed"]); A.equal(N({}, {}, {}, { today: "2026-12-30" })[0], "old"); A.equal(N({}, {}, {}, { waiting: ["2026-12-25"] })[0], "failed"); A.equal(N({ trades: 0 })[0], "none"); A.deepEqual(N({ badValid: 2 }), ["bad"]); });
test("시장·법인 검색: 덧붙은 말, 초성, 없는 이름", () => { const h = { by: [["i", "1", 1, 9e6], ["i", "2", 1, 5]], corps: { 1: ["㈜중앙청과", "M", D], 2: ["원주원협(공)", "N", D] } }, f = (q) => K.places(h, { M: "서울가락", N: "원주" }, q, C.chosung).map((x) => x.corp || x.market); A.deepEqual(f("가락시장").slice(0, 1), ["M"]); A.deepEqual(f("중앙청과㈜"), ["1"]); A.deepEqual(f("중앙청과(주)"), ["1"]); A.ok(f("ㅈㅇㅊㄱ").includes("1")); A.deepEqual(f("없는곳"), []); A.deepEqual(f(" "), []); });
test("조사", () => { A.deepEqual([K.josa("딸기", "은는"), K.josa("감귤", "은는"), K.josa("브로콜리(양)", "은는")], ["딸기는", "감귤은", "브로콜리(양)는"]); });
test("이어 쓴 검색: 조건으로 바꾸고, 모르는 말이 섞이면 짐작하지 않는다", () => {
  const h = { areas: ["전라남도|담양군", "경상남도|고성군", "강원도|고성군"], by: [["i", "1", 1, 9e6], ["i", "2", 1, 5]], corps: { 1: ["㈜중앙청과", "M", D], 2: ["중앙청과", "N", D] } }, day = { x: [5] }, ix = { market_names: { M: "서울가락", N: "원주" }, items: { "08-04": { name: "딸기", cat: "과채", days: day, vars: { 13: "설향", 24: "금실" } }, "06-01": { name: "상추", cat: "엽채", days: day, vars: {} } } }, f = (q) => { const r = K.phrase(h, ix, q, C); return r && [r.item, r.cond]; };
  A.deepEqual(f("가락 설향 2kg 특"), ["08-04", { market: ["M"], wt: ["2|12"], grade: ["11"], variety: ["13"] }]); A.deepEqual(f("특 2.0KG 설향 딸기 가락시장"), ["08-04", { grade: ["11"], wt: ["2|12"], market: ["M"], variety: ["13"] }]);
  A.deepEqual(f("원주 중앙청과 상추"), ["06-01", { market: ["N"], corp: ["2"] }]); A.deepEqual(f("중앙청과 딸기"), ["08-04", { corp: ["1", "2"] }]); A.deepEqual(f("가락 중앙청과 딸기"), ["08-04", { market: ["M"], corp: ["1"] }]); A.deepEqual(f("상추 상"), ["06-01", { grade: ["12"] }]);
  A.deepEqual(f("담양 설향 2kg"), ["08-04", { area: ["전라남도|담양군"], wt: ["2|12"], variety: ["13"] }]); A.deepEqual(f("고성군 딸기"), ["08-04", { area: ["경상남도|고성군", "강원도|고성군"] }]);
  for (const q of ["설향", "딸기 설향", "담양 고성 딸기", "가락 2kg", "설향 없는말 2kg", "설향 2kg 3kg", ""]) A.equal(f(q), null, q);
});
test("고른 범위의 상태와 다른 지역의 누락을 가른다", () => {
  const days = { [D]: { missing: ["X"], absent: { N: ["원주원협(공)"], M: ["㈜대아청과"] } } }, f = (cond, corpName) => K.scope({ used: [D], days, cond, names: { M: "서울가락", N: "원주", X: "정읍" }, corpName });
  const a = f({ market: ["M"], corp: ["1"] }, ["㈜중앙청과"]); A.equal(a.ok, true); A.equal(a.where, "서울가락 ㈜중앙청과"); A.equal(a.far.length, 3);
  const b = f({ market: ["M"] }); A.equal(b.ok, false); A.deepEqual(b.bad, ["서울가락 ㈜대아청과 자료 없음"]); A.equal(f({ market: ["M"], corp: ["2"] }, ["㈜대아청과"]).ok, false);
  const c = f({}); A.equal(c.where, "전국"); A.equal(c.bad.length, 3); A.equal(c.far.length, 0); A.equal(K.scope({ used: [], days, cond: { market: ["M"] }, names: { M: "가" } }).ok, false);
});

// 8단계: 브리핑과 정산자료 긴 흐름
const T8 = (o = {}) => ({ avg: { pct: 0, cover: 0.8, n: 7, skip: null }, volavg: { pct: 0, corps: 3, n: 7 }, peak: { n: 7, days: 4, hit: null, gap: 0 }, run: 0, runopen: false, ...o }), I8 = (name, amount, trend, more = {}) => ({ name, amount, fish: false, skip: null, trades: 100, kg: 1000, price: 1000, trend, ...more });
test("브리핑: 근거와 연결이 있고 제외 품목·수산물·없는 특징은 말하지 않는다", () => {
  const home = { prev: "2026-12-23", sum: { items: 5, none: 1, up: 2, down: 2 }, items: { a: I8("배추", 9, T8({ avg: { pct: 25, cover: 0.7, skip: null }, run: 3 })), b: I8("감귤", 8, T8({ avg: { pct: -12, cover: 0.9, skip: null }, run: -4, peak: { n: 7, days: 5, hit: "low", gap: -1 } })), c: I8("비싼것", 99, T8({ avg: { pct: 500, cover: 0.1, skip: null } }), { skip: "거래가 적음(1건)" }), d: I8("고등어", 99, T8({ avg: { pct: 90, cover: 1, skip: null } }), { fish: true }), e: I8("무", 7, T8({ avg: { pct: 900, cover: 0.1, skip: "같은 규격으로 짝지은 물량이 10%뿐" } })) } }, L = K.brief(home), all = L.map((x) => x.text).join("\n");
  A.match(all, /배추는 앞선 7거래일 평균보다 25\.0% 높습니다/); A.match(all, /감귤은 앞선 7거래일 평균보다 12\.0% 낮습니다/); A.match(all, /배추가 3거래일 이상 연속 상승했습니다/); A.match(all, /감귤이 4거래일 이상 연속 하락했습니다/); A.ok(!/비싼것|고등어|무는|거래량은|가장 높|모두 높/.test(all)); A.ok(L.every((x) => x.basis && (x.item || x.view))); A.ok(!/때문|전망|예상|오를 것|내릴 것/.test(all));
  A.deepEqual(K.brief({ prev: null, items: {}, sum: null }), []);
});
test("정산자료 긴 흐름: g을 kg으로, 가중평균, 시장 하나, 0과 모르는 단위는 뺌", () => {
  const D8 = { "2026-10-01": { u: "kg", q: 1, a: 9e9, m: {} }, "2026-12-01": { u: "kg", q: 100, a: 100000, m: { 1: [40, 80000] } }, "2026-12-02": { u: "g", q: 300000, a: 600000, m: {} }, "2026-12-03": { u: "개", q: 5, a: 5, m: {} }, "2026-12-04": { u: "kg", q: 0, a: 0, m: {} }, "2026-12-05": { u: "kg", q: 100, a: 150000, m: { 1: [10, 10000] } } }, L = K.long(D8, 30);
  A.deepEqual(L.rows.map((r) => [r.d, r.kg, r.p]), [["2026-12-01", 100, 1000], ["2026-12-02", 300, 2000], ["2026-12-05", 100, 1500]]); A.equal(L.avg, 850000 / 500); A.deepEqual([L.low.p, L.high.p, L.now.p, L.below, L.short], [1000, 2000, 1500, 50, false]); A.deepEqual(L.months.map((m) => [m.month, m.kg, m.n]), [["2026-12", 500, 3]]);
  A.deepEqual(K.long(D8, 30, "1").rows.map((r) => r.p), [2000, 1000]); A.equal(K.long(D8, 30, "2"), null); A.equal(K.long({}, 30), null); A.equal(K.long(D8, 365).short, true);
});

// P0-08: 품목·품종 검색 순서와 표기. 실제 색인에서 이름과 거래금액만 뽑은 고정 자료(fixtures/search_index.json)로 검사하고, 기대값은 원자료의 이름으로 적는다
test("P0-08 검색 순서: 품목 정확 > 품종 정확 > 품목+품종 > 별칭 > 부분 일치, 품종은 '품목 > 품종'으로 표기", () => {
  const IX = JSON.parse(require("node:fs").readFileSync(require("node:path").join(__dirname, "fixtures/search_index.json"), "utf8"));
  const top = (q) => { const h = K.search(IX, q, C)[0]; return h ? K.label(h) : null; };
  A.equal(top("딸기"), "딸기"); A.equal(top("설향"), "딸기 > 설향"); A.equal(top("딸기 설향"), "딸기 > 설향"); A.equal(top("설향 딸기"), "딸기 > 설향");
  A.equal(top("죽향"), "딸기 > 죽향"); A.equal(top("금실"), "딸기 > 금실"); A.equal(top("홍로"), "사과 > 홍로"); A.equal(top("샤인머스캣"), "포도 > 샤인마스캇");
  A.ok(top("부사").includes("부사"), "정확한 품종이 없으면 부분 일치로 보인다");
  const order = K.search(IX, "설향", C).map((h) => h.s); A.deepEqual(order, [...order].sort((a, b) => a - b), "점수 순서");
});

test("관심 품목과 저장한 조회: 조건과 기간으로 나누고, 예전 저장본은 그대로 읽는다", () => {
  const K = require("../next/core.js"), f = (s, more) => ({ id: "x", text: "딸기", s: { item: "08-04", unit: "auto", ...s }, seen: null, cur: null, ...more }), read = (favs) => K.clean({ favs }, ["08-04"], ["variety", "market", "trade"], {}, []).favs;
  A.equal(K.isQuery({ cond: { variety: ["13"], trade: ["경매"] } }), false); A.equal(K.isQuery({ cond: { market: ["110001"] } }), true); A.equal(K.isQuery({ cond: {}, period: "30" }), true); A.equal(K.isQuery({ cond: {}, period: "last" }), false);
  const old = f({ cond: { market: ["110001"] } }); A.deepEqual(read([old])[0], old);                       // 이름·기간이 없던 예전 모양
  const now = f({ cond: {}, period: "custom", from: "2026-12-01", to: "2026-12-10" }, { name: "가락 특" }); A.deepEqual(read([now])[0], now);
  for (const bad of [{ period: "custom", from: "2026-12-10", to: "2026-12-01" }, { period: "<b>" }, { period: 5 }]) A.equal(read([f({ cond: {}, ...bad })])[0].s.period, undefined); A.equal(read([f({ cond: {} }, { name: "가".repeat(60) })])[0].name, undefined);
});
test("품목 비교: 손으로 셈한 값과 같고, 모자란 값은 만들지 않는다", () => {
  const K = require("../next/core.js"), D = (o) => Object.fromEntries(Object.entries(o).map(([d, [q, a]]) => [d, { q, a, u: "kg", m: {} }]));
  const x = D({ "2026-12-10": [10, 1000], "2026-12-12": [10, 1100], "2026-12-20": [20, 2200], "2026-12-21": [10, 990] }), y = D({ "2026-12-12": [1, 5000], "2026-12-21": [1, 10000] });
  const C = K.compare([{ id: "x", days: x }, { id: "y", days: y }, { id: "z", days: { "2026-12-21": { q: 3, a: 9, u: "개" } } }, { id: "w", days: {} }], 30), [a, b] = C.rows;
  A.deepEqual(C.none, ["z", "w"]); A.equal(C.base, "2026-12-12"); A.equal(a.base, 110); A.equal(b.base, 5000); A.deepEqual([a.high.p, a.low.p, a.now.p], [110, 99, 99]); A.ok(Math.abs(a.change + 1) < 1e-9);          // 100원 → 99원
  A.ok(Math.abs(a.week - ((3190 / 30 / (2100 / 20) - 1) * 100)) < 1e-9); A.equal(a.kgweek, 50); A.deepEqual([a.up, a.down, a.flat], [1, 1, 1]); A.ok(Math.abs(a.vol - 10) < 1e-9);          // +10%, 0%, −10%
  A.equal(b.vol, null); A.ok(Math.abs(b.week - 100) < 1e-9); A.deepEqual(K.compare([{ id: "w", days: {} }], 30).rows, []); A.equal(K.compare([{ id: "x", days: x }], 1).rows[0].change, null);
});
