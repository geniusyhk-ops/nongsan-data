// 내 낙찰가격을 전국·시장·법인·생산지역의 같은 조건 거래와 견준다. 화면을 쓰지 않는다(tests/rate.test.cjs).
// 거래의 위치일 뿐 농가나 품질의 순위가 아니다. 조건은 사용자가 고른 단계대로만 쓰고 모자란다고 넓히지 않는다.
const Rate = (() => {
  const C = typeof Calc !== "undefined" ? Calc : require("../precise/calc.js"), J = typeof Journal !== "undefined" ? Journal : require("./model.js");
  const SCOPES = { nat: "전국", market: "출하한 도매시장", corp: "출하한 법인", sido: "내 생산지역(시도)", gu: "내 생산지역(시군구)" }, LEVELS = { base: "기본 비교", grade: "경매등급까지", spec: "크기·포장까지" };
  const BASE = ["경매일", "품목", "품종", "중량", "거래 방식"], LSAME = { base: BASE, grade: [...BASE, "경매등급"], spec: [...BASE, "경매등급", "크기", "포장"] };
  const STATE = { ok: "정상 비교", prov: "잠정 비교", ref: "참고용 비교", few: "비교 대상 부족", nodata: "시장자료 누락", nodate: "경매일 미입력", nounit: "단위 환산 불가", none: "동일 조건 없음", need: "조건 확인 필요", cross: "직접 비교하지 않음", unsold: "낙찰단가 없음", stale: "자료 정정 후 재분석 필요" };
  const USABLE = ["ok", "prov", "ref"], FEW = J.MIN, REF = 30;
  // 짧은 시도 이름 → 자료의 이름. 행정구역이 바뀐 곳은 원본 규격과 새 이름을 함께 둔다
  const SIDO = { 서울: ["서울특별시"], 부산: ["부산광역시"], 대구: ["대구광역시"], 인천: ["인천광역시"], 광주: ["광주광역시", "전남광주통합특별시"], 대전: ["대전광역시"], 울산: ["울산광역시"], 세종: ["세종특별자치시"], 경기: ["경기도"], 강원: ["강원특별자치도", "강원도"], 충북: ["충청북도"], 충남: ["충청남도"], 전북: ["전북특별자치도", "전라북도"], 전남: ["전라남도", "전남광주통합특별시"], 경북: ["경상북도"], 경남: ["경상남도"], 제주: ["제주특별자치도"] };
  const sum = (l, f) => l.reduce((a, x) => a + (f(x) || 0), 0);
  // 농장의 시도·시군구를 그날 자료의 산지 값으로. 같은 이름의 시군구가 여러 도에 있으면 고르지 않는다
  function region(place, t) {
    if (!t || !(place?.sido || place?.sigungu)) return { sido: [], area: [], text: "" };
    const sido = t.col.sido.v.filter((v) => v && (v === place.sido || SIDO[place.sido]?.includes(v))), g = (place.sigungu || "").trim();
    const hit = !g ? [] : t.col.area.v.filter((v) => { const [a, b] = v.split("|"); return (b === g || [g + "군", g + "시", g + "구"].includes(b)) && (!place.sido || sido.includes(a)); });
    const from = [...new Set(hit.map((v) => v.split("|")[0]))], many = from.length > 1 && !place.sido;
    return { sido: sido.length ? sido : many ? [] : from, area: many ? [] : hit, many, text: [place.sido, place.sigungu].filter(Boolean).join(" ") };
  }
  const byName = (t, dim, name) => t.col[dim].v.filter((v, j) => t.col[dim].names[j] === name), byKg = (t, kg) => t.col.wt.v.filter((v, j) => t.kg[j] !== null && Math.abs(t.kg[j] - kg) < 1e-9);
  // 한 줄의 비교 조건. {need} 또는 {cond}. 크기·포장은 확인한 경매내역 값을 먼저 쓴다
  function condOf(s, r, t, level = "grade") {
    const kg = J.kgOf(r), vr = r.variety || s.variety, need = [], size = r.pub?.size || r.size, pack = r.pub?.pack || r.pack;
    if (!vr) need.push("품종"); if (kg === null) need.push("중량"); if (!s.trade) need.push("거래 방식"); if (level !== "base" && !r.grade) need.push("경매등급"); if (level === "spec" && !size && !pack) need.push("크기나 포장"); if (need.length) return { need };
    const cond = { variety: byName(t, "variety", vr), wt: byKg(t, kg), trade: [s.trade] };
    if (level !== "base") cond.grade = byName(t, "grade", r.grade); if (level === "spec") { if (size) cond.size = byName(t, "size", size); if (pack) cond.pack = byName(t, "pack", pack); } return { cond };
  }
  function scopeCond(s, scope, reg) {
    if (scope === "nat") return {}; if (scope === "market") return s.market ? { market: [s.market] } : null; if (scope === "corp") return s.corp ? { corp: [s.corp], ...(s.market && { market: [s.market] }) } : null;
    const v = scope === "sido" ? reg.sido : reg.area; return v?.length ? { [scope === "sido" ? "sido" : "area"]: v } : null;
  }
  // 같은 날 같은 조건은 한 번만 계산해 둔다. 기록이 많아도 다시 훑지 않게 하려는 것이다
  const pools = new WeakMap();
  function pool(t, cond) {
    let m = pools.get(t); if (!m) pools.set(t, (m = new Map())); const k = JSON.stringify(Object.entries(cond).sort()); if (m.has(k)) return m.get(k);
    let out = null; if (Object.values(cond).every((v) => v.length)) { const sel = C.pick([t], cond), st = C.stats(sel); if (st.trades && st.pack) out = { cond, sel, trades: st.trades, boxes: st.qty, amount: st.amount, avg: st.perPack, median: st.pack.median, min: st.pack.min, max: st.pack.max, q10: st.pack.q10, q25: st.pack.q25, q75: st.pack.q75, q90: st.pack.q90, cv: st.pack.cv, markets: st.count.market, corps: st.count.corp, list: C.dist(sel).list, shift: st.shift || 0 }; } m.set(k, out); return out;
  }
  // 내 단가보다 낮은·같은·높은 거래. place는 같은 가격을 넣고 뺀 '상위 몇~몇 %' 구간
  function position(p, price) {
    const n = [0, 0, 0], q = [0, 0, 0]; for (const x of p.list) { const i = x.price < price ? 0 : x.price === price ? 1 : 2; n[i] += x.trades; q[i] += x.qty; }
    const pc = (v, T) => v.map((x) => (x / T) * 100), a = pc(n, p.trades), b = pc(q, p.boxes);
    return { n, q, byTrades: { below: a[0], same: a[1], above: a[2] }, byBoxes: { below: b[0], same: b[1], above: b[2] }, place: [a[2], a[2] + a[1]], placeQ: [b[2], b[2] + b[1]], diff: price - p.avg, pct: (price / p.avg - 1) * 100, medDiff: price - p.median };
  }
  // 자료 상태. 빠진 시장은 전국과 산지 비교에만 영향을 준다
  function status(p, scope, day, s) {
    if (p.trades < FEW) return ["few", `같은 조건 거래가 ${p.trades}건으로 표본이 부족하여 비교하지 않습니다`]; if (p.trades < REF) return ["ref", `거래가 ${p.trades}건으로 표본이 적습니다`];
    const miss = (day?.missing || []).filter((m) => ["nat", "sido", "gu"].includes(scope) || m === s.market).length; if (miss) return ["ref", `자료를 받지 못한 시장이 ${miss}곳 있어 결과가 달라질 수 있습니다`];
    if (p.shift > 0.01) return ["ref", "취소 거래의 처리 방식에 따라 평균이 1% 이상 달라집니다"]; if (!day?.settled) return ["prov", "아직 정정될 수 있는 기간(8일)의 자료입니다"]; return ["ok", ""];
  }
  // 한 줄 × 한 범위
  function one(s, r, t, day, { scope = "nat", level = "grade", reg = { sido: [], area: [] } } = {}) {
    const x = J.rowOf(r, s), no = (state, why = "") => ({ state, why, scope, level }); if (!x.sold || x.price === null) return no("unsold"); if (!J.benchDay(s)) return no("nodate", "실제 경매일을 입력하면 비교합니다"); if (x.kg === null) return no("nounit", "상자 중량을 입력해야 비교할 수 있습니다"); if (!t) return no("nodata", "이 날짜의 시장자료가 아직 없습니다");
    if (level === "spec" && scope !== "corp") return no("cross", "법인별로 크기 기준이 달라 명칭이 같아도 동일한 상품이 아닐 수 있습니다"); const c = condOf(s, r, t, level); if (c.need) return no("need", c.need.join(", ") + "을(를) 입력하면 비교합니다");
    const sc = scopeCond(s, scope, reg); if (!sc) return no("need", scope === "market" || scope === "corp" ? "출하처를 선택하면 비교합니다" : reg.many ? "같은 이름의 시군구가 여러 곳에 있습니다. 시도를 선택해 주세요" : reg.text ? "이 날짜 자료에 내 생산지역이 없습니다" : "생산지역을 선택하면 비교합니다");
    const p = pool(t, { ...c.cond, ...sc }); if (!p) return no("none", "이 날짜에는 같은 조건의 거래가 없습니다"); const [state, why] = status(p, scope, day, s); return { state, why, scope, level, price: x.price, sold: x.sold, kg: x.kg, pool: p, ...position(p, x.price), expected: p.avg * x.sold, actual: x.price * x.sold };
  }
  // 여러 규격을 한꺼번에. 비교할 수 없는 줄은 0원으로 치지 않고 뺀다
  function total(s, list) {
    const t = J.totals(s), L = list.filter((x) => USABLE.includes(x.state)), expected = sum(L, (x) => x.expected), actual = sum(L, (x) => x.actual);
    return { rows: L.length, of: list.filter((x) => x.state !== "unsold").length, expected, actual, diff: L.length ? actual - expected : null, pct: expected ? (actual / expected - 1) * 100 : null, cover: t.amount ? Math.min(100, (actual / t.amount) * 100) : null, coverBox: t.sold ? (sum(L, (x) => x.sold) / t.sold) * 100 : null };
  }
  function ship(s, t, day, { level = "grade", place = null } = {}) {
    const reg = region(place, t), K = Object.keys(SCOPES), rows = Object.fromEntries(s.rows.map((r) => [r.id, Object.fromEntries(K.map((k) => [k, one(s, r, t, day, { scope: k, level, reg })]))]));
    return { level, reg, rows, total: Object.fromEntries(K.map((k) => [k, total(s, s.rows.map((r) => rows[r.id][k]))])), ver: day?.sig || "" };
  }
  // 저장해 둘 만큼만 줄인 모습. 실적과 CSV는 이것만 본다
  const slim = (x) => (x.pool ? { state: x.state, price: x.price, sold: x.sold, kg: x.kg, expected: x.expected, actual: x.actual, avg: x.pool.avg, median: x.pool.median, n: x.pool.trades, q: x.pool.boxes, above: x.byTrades.above, same: x.byTrades.same, below: x.byTrades.below } : { state: x.state });
  const keep = (e) => ({ level: e.level, reg: e.reg.text, rows: Object.fromEntries(Object.entries(e.rows).map(([id, o]) => [id, Object.fromEntries(Object.entries(o).map(([k, x]) => [k, slim(x)]))])) });

  // 내 생산지역: 기록에 딸린 농장 → 하나뿐인 농장 → 따로 적어 둔 지역
  function placeOf(s, farms = [], settings = {}) { const f = farms.find((x) => x.id === s.farm) || (farms.length === 1 ? farms[0] : null), p = f?.sido || f?.sigungu ? f : settings.place; return p ? { sido: p.sido || "", sigungu: p.sigungu || "" } : null; }
  const placeName = (p) => [p?.sido, p?.sigungu].filter(Boolean).join(" ");
  // 출하일지의 시장 비교에 전국 평가를 덧붙인 모습. 저장은 늘 경매등급까지 맞춘 값으로 한다
  const bench = (s, t, day, wides, place) => ({ ...J.bench(s, t, day, wides), rate: keep(ship(s, t, day, { place })) });
  // 내 이전 출하내역 가운데 품종·중량·경매등급·내 규격이 같은 것. 이번 출하는 넣지 않는다
  function past(s, r, ships) {
    const kg = J.kgOf(r), vr = r.variety || s.variety, x = J.rowOf(r, s); let n = 0, q = 0, m = 0, last = ""; if (x.price === null || kg === null) return null;
    for (const o of ships) { if (o.id === s.id || !J.live(o) || !J.benchDay(o) || o.auctionDate >= s.auctionDate || o.item !== s.item) continue; for (const b of o.rows) { const y = J.rowOf(b, o); if (!y.sold || y.price === null || y.kg !== kg || (b.variety || o.variety) !== vr || b.grade !== r.grade || (b.specName || "") !== (r.specName || "")) continue; n++; q += y.sold; m += y.price * y.sold; if (o.auctionDate > last) last = o.auctionDate; } }
    return n ? { n, boxes: q, avg: m / q, last, diff: x.price - m / q, pct: (x.price / (m / q) - 1) * 100 } : null;
  }

  // ── 산지·시장 비교. where: nat 전국, market 같은 시장, corp 같은 법인 ──
  const mix = (sel, dim, all) => C.group(sel, [dim]).map((g) => ({ name: g.name[dim], share: (C.stats(g.sel, true).qty / all) * 100 })).filter((x) => x.share > 0).sort((a, b) => b.share - a.share).slice(0, 3);
  function table(s, r, t, day, dims, { level = "grade", where = "nat", limit = 0 } = {}) {
    if (!t) return []; const c = condOf(s, r, t, level), sc = scopeCond(s, where, {}); if (c.need || !sc || Object.values({ ...c.cond, ...sc }).some((v) => !v.length)) return [];
    const price = J.rowOf(r, s).price, all = C.group(C.pick([t], { ...c.cond, ...sc }), dims).map((g) => ({ g, st: C.stats(g.sel) })).filter((x) => x.st.trades && x.st.pack).sort((a, b) => b.st.qty - a.st.qty), T = sum(all, (x) => x.st.qty);
    return (limit ? all.slice(0, limit) : all).map(({ g, st }) => ({ key: g.key, name: g.name, avg: st.perPack, median: st.pack.median, q25: st.pack.q25, q75: st.pack.q75, cv: st.pack.cv, trades: st.trades, boxes: st.qty, amount: st.amount, share: (st.qty / T) * 100, diff: price === null ? null : price - st.perPack, pct: price === null ? null : (price / st.perPack - 1) * 100, state: st.trades < FEW ? "few" : st.trades < REF ? "ref" : day?.settled ? "ok" : "prov", sel: g.sel, mix: (dim) => mix(g.sel, dim, st.qty) }));
  }
  const regions = (s, r, t, day, o = {}) => table(s, r, t, day, [o.by === "sido" ? "sido" : "area"], o), markets = (s, r, t, day, o = {}) => table(s, r, t, day, o.by === "corp" ? ["market", "corp"] : ["market"], { ...o, where: "nat" });

  // ── 기간 실적. 날마다의 %를 평균 내지 않고, 비교할 수 있는 금액의 합끼리 나눈다 ──
  const PERIODS = { one: "이번 출하", seven: "최근 7회 출하", d30: "최근 30일", month: "이번 달", prev: "지난달", year: "올해", season: "이번 작기", last: "지난 작기", custom: "날짜 직접 지정", all: "전체 출하내역" };
  function pick(ships, how, { today = "", season, before, from, to } = {}) {
    const L = ships.filter((s) => J.live(s) && J.benchDay(s) && J.totals(s).sold).sort((a, b) => (a.auctionDate < b.auctionDate ? 1 : -1)), day = (a, b) => L.filter((s) => (!a || s.auctionDate >= a) && (!b || s.auctionDate <= b)), like = (x) => L.filter((s) => s.auctionDate.startsWith(x)), m = today.slice(0, 7);
    return { one: () => L.slice(0, 1), seven: () => L.slice(0, 7), d30: () => day(J.addDays(today, -29), today), month: () => like(m), prev: () => like(J.addDays(m + "-01", -1).slice(0, 7)), year: () => like(today.slice(0, 4)), season: () => (season ? L.filter((s) => (season.ids || [season.id]).includes(s.season)) : []), last: () => (before ? L.filter((s) => s.season === before.id) : []), custom: () => day(from, to), all: () => L }[how]();
  }
  function flat(ships, ana, scope) {
    const out = []; for (const s of ships) { const t = J.totals(s), R = ana[s.id]?.last?.rate?.rows || {}; s.rows.forEach((r, i) => { const x = t.rows[i], b = R[r.id]?.[scope]; if (x.sold) out.push({ s, r, day: s.auctionDate, sold: x.sold, kg: x.kg, amount: x.amount, b: USABLE.includes(b?.state) ? b : null, why: b ? STATE[b.state] || b.state : "시장자료 없음" }); }); } return out;
  }
  function tally(L) {
    const B = L.filter((x) => x.b), W = B.filter((x) => x.kg !== null), kg = sum(W, (x) => x.kg * x.sold), expected = sum(B, (x) => x.b.expected), actual = sum(B, (x) => x.b.actual), amount = sum(L, (x) => x.amount), sold = sum(L, (x) => x.sold), over = (k) => (B.length ? (B.filter((x) => x.b.price > x.b[k]).length / B.length) * 100 : null);
    const seen = new Map(B.map((x) => [[x.day, x.b.n, x.b.q, x.b.avg].join("|"), x.b])), skip = new Map(); for (const x of L) if (!x.b) skip.set(x.why, (skip.get(x.why) || 0) + 1);   // 한 규격을 나눠 적어도 시장 거래는 한 번만 센다
    return { trades: sum([...seen.values()], (b) => b.n), boxes: sum([...seen.values()], (b) => b.q), skip: [...skip], rows: L.length, compared: B.length, sold, amount, expected, actual, diff: B.length ? actual - expected : null, pct: expected ? (actual / expected - 1) * 100 : null, cover: amount ? Math.min(100, (actual / amount) * 100) : null, coverBox: sold ? (sum(B, (x) => x.sold) / sold) * 100 : null, overAvg: over("avg"), overMed: over("median"), mine: kg ? sum(W, (x) => x.b.actual) / kg : null, market: kg ? sum(W, (x) => x.b.expected) / kg : null };
  }
  function perform(ships, ana, scope = "nat") {
    const L = flat(ships, ana, scope), by = (f) => { const m = new Map(); for (const x of L) { const k = f(x); m.has(k) ? m.get(k).push(x) : m.set(k, [x]); } return [...m].map(([key, l]) => ({ key, ships: new Set(l.map((x) => x.s.id)).size, ...tally(l) })); }, T = ships.map((s) => J.totals(s)), kg = sum(T, (x) => x.soldKg); let run = 0;
    const days = by((x) => x.day).sort((a, b) => (a.key < b.key ? -1 : 1)).map((d) => ({ ...d, cum: d.diff === null ? null : (run += d.diff) })), each = by((x) => x.s.id).filter((x) => x.diff !== null), big = (l) => l.sort((a, b) => b.amount - a.amount);
    return { ships: ships.length, soldKg: kg, perKg: kg ? sum(T, (x) => sum(x.rows.filter((r) => r.kg !== null), (r) => r.amount)) / kg : null, ...tally(L), wins: each.filter((x) => x.diff > 0).length, judged: each.length, days, spec: big(by((x) => [x.kg === null ? "중량 미확인" : x.kg + "kg", x.r.specName || x.r.grade].filter(Boolean).join(" "))), corp: big(by((x) => x.s.corpName || x.s.marketName || "출하처 없음")) };
  }

  // ── 계산값으로만 만드는 문장. 품질·원인·예측은 쓰지 않는다 ──
  const w = (x) => Math.round(x).toLocaleString("ko"), p1 = (x) => (Math.round(x * 10) / 10).toFixed(1).replace(/\.0$/, "") + "%", placeText = (a) => (a[1] - a[0] < 0.05 ? `상위 ${p1(a[0])}` : `상위 ${p1(a[0]).replace("%", "")}~${p1(a[1])}`);
  const WHERE = (s, k, reg) => (k === "nat" ? "전국" : k === "market" ? s.marketName : k === "corp" ? [s.marketName, s.corpName].filter(Boolean).join(" ") : reg?.text || SCOPES[k]);
  function sayRow(s, r, e, scope = "nat") {
    const x = e.rows[r.id][scope], name = `${r.variety || s.variety || s.itemName} ${r.wt ? r.wt + r.unit : ""}`.trim(); if (!USABLE.includes(x.state)) return [`${name}: ${STATE[x.state]}.${x.why ? ` ${x.why}.` : ""}`];
    const c = e.level === "base" ? "품종·중량이 같은 거래(등급 구분 없음)" : e.level === "grade" ? `품종·중량·경매등급(${r.grade})이 같은 거래` : "크기·포장까지 같은 거래", L = [`${name} 낙찰단가 ${w(x.price)}원은 ${WHERE(s, scope, e.reg)}의 ${c} 평균 ${w(x.pool.avg)}원${Math.abs(x.diff) < 0.5 ? "과 같습니다." : `보다 ${w(Math.abs(x.diff))}원 ${x.diff > 0 ? "높습니다" : "낮습니다"}.`}`];
    L.push(`비교 가능한 거래 ${w(x.pool.trades)}건 중 내 가격보다 높은 거래는 ${p1(x.byTrades.above)}, 같은 가격은 ${p1(x.byTrades.same)}입니다.${x.byTrades.same >= 0.05 ? ` 같은 가격을 감안하면 거래 가격 ${placeText(x.place)} 구간입니다.` : ""}`); if (x.state !== "ok") L.push(`${STATE[x.state]}: ${x.why}.`); return L;
  }
  function sayPeriod(p, name, scope = "전국") {
    if (p.diff === null) return ["시장가격과 비교할 수 있는 출하내역이 없습니다."]; const L = [`${name}의 비교 가능한 판매금액은 ${scope} 같은 조건 평균보다 총 ${w(Math.abs(p.diff))}원(${p1(Math.abs(p.pct))}) ${p.diff >= 0 ? "많습니다" : "적습니다"}.${p.cover < 99.5 ? ` 전체 판매금액의 ${p1(p.cover)}만 비교한 값입니다.` : ""}`]; if (p.judged > 1) L.push(`비교한 출하 ${p.judged}회 중 ${p.wins}회가 평균보다 높았습니다.`);
    const D = p.days.filter((d) => d.pct !== null && d.mine !== null); if (D.length < 4) return L; const h = Math.floor(D.length / 2), side = (l) => { const a = sum(l, (d) => d.actual); return { mine: a / sum(l, (d) => d.actual / d.mine), rel: a / sum(l, (d) => d.expected) }; }, a = side(D.slice(0, h)), b = side(D.slice(-h)), up = b.mine / a.mine - 1, rel = b.rel / a.rel - 1;
    if (Math.abs(up) >= 0.005 && Math.abs(rel) >= 0.005) L.push(`앞 ${h}거래일보다 뒤 ${h}거래일의 내 kg당 가격은 ${up > 0 ? "올랐" : "내렸"}${up > 0 === rel > 0 ? "고" : "지만"}, 같은 조건의 평균 대비 위치는 ${rel > 0 ? "나아졌" : "낮아졌"}습니다.`); return L;
  }
  // 나중에 다른 도구로 넘길 수 있는 계산 결과. 농장·메모·전표번호·기록번호는 넣지 않는다
  const SPECSTATE = { auto: "자동 추천(미확인)", user: "직접 선택", slip: "전표", ok: "확인 완료", check: "재확인 필요", old: "가져온 기록" };
  function json(s, e, day) {
    const scopes = (o) => Object.fromEntries(Object.entries(o).map(([k, x]) => [k, x.pool ? { ...slim(x), state: STATE[x.state], note: x.why, diff: x.diff, pct: x.pct, place: x.place, markets: x.pool.markets, corps: x.pool.corps } : { state: STATE[x.state], note: x.why }]));
    return { kind: "nongsan.rate", v: 1, day: s.auctionDate, item: s.itemName, market: s.marketName, corp: s.corpName, trade: s.trade, level: e.level, same: LSAME[e.level], source: "전국 공영도매시장 경매원천정보 중 수집된 시장", ver: e.ver, settled: !!day?.settled, rows: s.rows.map((r) => ({ variety: r.variety || s.variety, wt: r.wt, unit: r.unit, grade: r.grade, producer_spec: r.specName || "", producer_spec_state: SPECSTATE[r.specState] || "", boxes: J.rowOf(r, s).sold, price: r.price, scopes: scopes(e.rows[r.id]) })), total: e.total, limits: ["거래의 위치이며 농가나 품질의 순위가 아님", "내 거래가 비교 대상에 포함될 수 있음", "실제 포장 단수와 배열은 시장자료로 구분할 수 없음"] };
  }
  return { SCOPES, LEVELS, LSAME, STATE, USABLE, SIDO, PERIODS, SPECSTATE, region, placeOf, placeName, bench, past, condOf, pool, position, status, one, total, ship, keep, regions, markets, pick, flat, tally, perform, sayRow, sayPeriod, placeText, WHERE, json };
})();
if (typeof module !== "undefined") module.exports = Rate;
