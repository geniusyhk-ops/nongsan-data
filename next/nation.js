// 상위 품목(전국·전체 품종)과 품종별 거래 현황의 계산. 화면(DOM)을 쓰지 않아 Node에서 그대로 시험한다(tests/nation.test.cjs).
// 상위 집계는 거래 방식과 날짜만 따른다. 품종·시장·법인·산지·중량·등급·포장 조건은 받지 않는다: common()이 걸러 낸다.
const Nation = ((Calc) => {
  const common = (cond) => (cond.trade ? { trade: cond.trade } : {}), narrowed = (cond) => Object.keys(cond).some((k) => k !== "trade" && cond[k]?.length), pct = (a, b) => (a != null && b ? (a / b - 1) * 100 : null);
  const on = (sel, days) => sel.filter(([t]) => days.includes(t.day));
  // 두 날에 모두 유효 거래가 있는 법인만 남긴다. 한쪽 날에 법인이 통째로 없으면 물량이 준 것처럼 보이기 때문이다
  function corpsOf(sel) { const out = new Set(); for (const [t, rows] of sel) for (const i of rows) if (t.k[i] === Calc.VALID) out.add(t.col.corp.v[t.col.corp.ix[i]]); return out; }
  const keepCorps = (sel, ok) => sel.map(([t, rows]) => { const c = t.col.corp, k = c.v.map((v) => ok.has(v)); return [t, rows.filter((i) => k[c.ix[i]])]; }).filter(([, r]) => r.length);
  const both = (a, b) => { const x = corpsOf(a), y = corpsOf(b); return new Set([...x].filter((c) => y.has(c))); };
  // now·before = 같은 조건의 두 거래일 자료. price는 전체 평균의 변화, same은 같은 규격끼리의 변화(cover = 비교에 쓴 물량 비율)
  function change(now, before, ok = both(now, before)) {
    const a = Calc.stats(before, true), b = Calc.stats(now, true); if (!a.trades || !b.trades) return null;
    const x = Calc.stats(keepCorps(before, ok), true), y = Calc.stats(keepCorps(now, ok), true);
    return { price: pct(b.perKg, a.perKg), same: Calc.matched(before, now), kg: pct(y.kg, x.kg), qty: pct(y.qty, x.qty), amount: pct(y.amount, x.amount), trades: pct(y.trades, x.trades), both: ok.size, corps: corpsOf(now).size, corpsBefore: corpsOf(before).size, before: a };
  }
  // days = 보고 있는 거래일들, prev = 하루만 볼 때의 직전 거래일(여러 날이면 없음), run = 추이에 쓸 거래일(오래된 날부터)
  function overview(tables, cond, days, prev, run) {
    const all = Calc.pick(tables, common(cond)), now = on(all, days), before = prev ? on(all, [prev]) : [], stat = Calc.stats(now), ok = both(now, before), chg = prev ? change(now, before, ok) : null;
    const perDay = new Map(run.map((d) => [d, Calc.stats(on(all, [d]), true)])), by = new Map();
    for (const g of Calc.group(all, ["variety"])) { const s = Calc.stats(on(g.sel, days)), last = g.sel.filter(([t, r]) => r.some((i) => t.k[i] === Calc.VALID)).map(([t]) => t.day).sort().at(-1); if (last) by.set(g.key.variety, { v: g.key.variety, name: g.name.variety, s, last, sel: g.sel }); }
    const rows = [...by.values()].map(({ sel, ...r }) => ({ ...r, share: stat.kg ? (r.s.kg / stat.kg) * 100 : (r.s.qty / stat.qty) * 100, shareAmount: (r.s.amount / stat.amount) * 100, chg: prev && r.s.trades ? change(on(sel, days), on(sel, [prev]), ok) : null, series: run.slice(-7).map((d) => { const x = Calc.stats(on(sel, [d]), true); return x.trades ? x.perKg : null; }) }));
    rows.sort((a, b) => !!b.s.trades - !!a.s.trades || (b.s.kg || b.s.qty) - (a.s.kg || a.s.qty) || b.last.localeCompare(a.last));
    const live = rows.filter((r) => r.s.trades);
    return { stat, chg, perDay, rows, kinds: live.filter((r) => !UNKNOWN(r)).length, markets: stat.count.market, corps: stat.count.corp };
  }
  // 품종 이름을 알 수 없는 거래(코드 00)는 품종 수로 세지 않지만 합계에는 넣는다
  const UNKNOWN = (r) => r.v === "00" || r.name === "품종 미구분";
  // 세 가지: 여러 품종(many), 하나뿐(one: 표를 되풀이하지 않는다), 원천에 품종 구분이 없음(none)
  const shape = (rows, item) => { const k = rows.filter((r) => !UNKNOWN(r)); return !k.length || (k.length === 1 && k[0].name === item && rows.length === 1 && k[0].v === "00") ? "none" : rows.length === 1 ? "one" : "many"; };
  const SORT = { kg: ["거래량순", (r) => r.s.kg || r.s.qty, -1], amount: ["거래대금순", (r) => r.s.amount, -1], price: ["가격순", (r) => r.s.perKg, -1], chg: ["등락률순", (r) => (r.chg?.same && r.chg.same.cover >= 0.5 ? r.chg.same.pct : null), -1], name: ["품종명순", (r) => r.name, 1] };
  // 보일 줄: 정렬한 앞 limit개 + 검색해 온 품종(순위와 관계없이). all이면 전부
  function visible(rows, { sort = "kg", q = "", all = false, limit = 8, picked = [] } = {}) {
    const [, f, dir] = SORT[sort], x = q.replace(/\s/g, ""), cho = /^[ㄱ-ㅎ]+$/.test(x), L = rows.filter((r) => !x || (cho ? Calc.chosung(r.name) : r.name.replace(/\s/g, "")).includes(x)).map((r) => [f(r), r]).sort(([a, p], [b, r]) => !!r.s.trades - !!p.s.trades || (a == null) - (b == null) || (typeof a === "string" ? a.localeCompare(b, "ko") : a - b) * dir).map((y) => y[1]);
    if (all || x) return L; const top = L.filter((r) => r.s.trades).slice(0, limit); return top.concat(L.filter((r) => picked.includes(r.v) && !top.includes(r)));
  }
  return { common, narrowed, both, change, overview, shape, visible, SORT, UNKNOWN, pct };
})(typeof Calc !== "undefined" ? Calc : require("../precise/calc.js"));
if (typeof module !== "undefined") module.exports = Nation;
