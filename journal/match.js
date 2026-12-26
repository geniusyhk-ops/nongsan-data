// 내 전표·문자의 거래를 공공 경매자료에서 찾는다. 화면·저장소·통신을 쓰지 않는다(tests/match.test.cjs).
// 원칙: 하나로 정해지지 않으면 고르지 않는다. 확률을 지어내지 않는다. 다른 사람의 거래는 후보로 남은 줄 말고는 돌려주지 않는다.
// 거래 한 줄: {id, sheet, seq, variety, grade, gradeCode, size, sizeCode, pack, wt, qty, price(지금 원천의 단가), first(실시간 자료에 남은 처음 단가 또는 null), trade, area, ship}
// id와 sheet는 이 컴퓨터에서 만든 임의 번호다. 원표번호가 아니다.
const Match = (() => {
  const LIMIT = 20000, KEEP = 200, ATTR = ["wt", "size", "sizeCode", "gradeCode", "pack", "trade"];
  const STATE = { EXACT_CANDIDATE: "일치 후보", COMMON_ATTRIBUTES: "중량 확인 가능", MULTIPLE_CANDIDATES: "복수 후보", SPLIT_CANDIDATE: "나눠 팔린 후보", PRICE_REVISED: "가격 변경", AMBIGUOUS: "정하지 못함", NO_MATCH: "맞는 거래 없음", DATA_PENDING: "자료 대기", USER_CONFIRMED: "확인 완료" };
  // 이미 다른 기록에 연결한 거래는 다시 쓰지 않는다. 한 연결(g)은 여러 줄이 함께 써도 한 번만 센다
  function taken(ships, skip = "") { const m = new Map(); for (const s of ships) if (!s.deleted && s.id !== skip) for (const r of s.rows) for (const l of r.links || []) m.set(l.g, l); return [...m.values()]; }
  // 내용이 똑같은 거래를 한 무리로 묶는다. 무리 안의 어느 줄인지는 자료만으로 알 수 없다
  function classes(trades, used, priceOf) {
    const m = new Map(); for (const t of trades) { const k = JSON.stringify([t.variety, t.grade, priceOf(t), t.price, t.qty, ...ATTR.map((a) => t[a])]); m.has(k) ? m.get(k).ids.push(t.id) : m.set(k, { k, t, qty: t.qty, price: priceOf(t), ids: [t.id] }); }
    return [...m.values()].map((c) => ({ ...c, n: c.ids.length - used.filter((u) => u.ids.some((i) => c.ids.includes(i))).reduce((a, u) => a + u.n, 0) })).filter((c) => c.n > 0);
  }
  // 한 줄을 만드는 방법: 거래 한 건, 또는 규격과 단가가 같은 여러 건의 합
  function ways(line, pool, cost) {
    const fit = pool.filter((c) => c.t.grade === line.grade && c.price === line.price && c.qty <= line.boxes && (!line.variety || c.t.variety === line.variety) && (!line.wt || c.t.wt === line.wt)), out = fit.filter((c) => c.qty === line.boxes).map((c) => [[c, 1]]); if (out.length && !cost.all) return out;
    const by = new Map(); for (const c of fit) { const k = JSON.stringify([c.t.variety, ...ATTR.map((a) => c.t[a])]); by.has(k) ? by.get(k).push(c) : by.set(k, [c]); }
    for (const L of by.values()) { L.sort((a, b) => b.qty - a.qty); const go = (i, need, acc) => { if (++cost.n > LIMIT || out.length >= KEEP) { cost.cut = true; return; } if (!need) { out.push(acc); return; } if (i === L.length) return; for (let k = Math.min(L[i].n, Math.floor(need / L[i].qty)); k >= 0; k--) go(i + 1, need - k * L[i].qty, k ? [...acc, [L[i], k]] : acc); }; go(0, line.boxes, []); } return out;
  }
  // 한 원표 안에서 모든 줄을 겹치지 않게 맞추는 조합
  function combine(lines, pool, cost) {
    const W = lines.map((l) => ways(l, pool, cost)), out = []; if (W.some((w) => !w.length)) return { combos: [], hit: W.filter((w) => w.length).length };
    const order = lines.map((_, i) => i).sort((a, b) => W[a].length - W[b].length), left = new Map(pool.map((c) => [c.k, c.n])), pick = [], seen = new Set();
    const go = (d) => { if (++cost.n > LIMIT || out.length >= KEEP) { cost.cut = true; return; } if (d === order.length) { const c = lines.map((_, i) => pick[i]), k = JSON.stringify(c.map((w) => w.map(([x, n]) => [x.k, n]))); if (!seen.has(k)) { seen.add(k); out.push(c); } return; } for (const w of W[order[d]]) { if (w.some(([c, n]) => left.get(c.k) < n)) continue; for (const [c, n] of w) left.set(c.k, left.get(c.k) - n); pick[order[d]] = w; go(d + 1); for (const [c, n] of w) left.set(c.k, left.get(c.k) + n); } };
    go(0); return { combos: out, hit: lines.length };
  }
  const near = (t, opt) => (!opt.area || !t.area || t.area.includes(opt.area)) && (!opt.ship || !t.ship || t.ship === opt.ship) && (!opt.variety || t.variety === opt.variety);
  // lines: [{grade, boxes, price, wt?, variety?}], opt: {variety, area, ship, used}
  function find(lines, trades, opt = {}) {
    const L = lines.filter((l) => l.boxes > 0 && l.price > 0), base = { lines: L.length, found: [], common: [], checked: 0 }; if (!trades) return { ...base, state: "DATA_PENDING" }; if (!L.length) return { ...base, state: "NO_MATCH", why: "단가와 상자 수가 있는 줄이 없습니다" };
    const T = trades.filter((t) => near(t, opt)), sheets = new Map(), used = opt.used || [], cost = { n: 0, cut: false }; for (const t of T) sheets.has(t.sheet) ? sheets.get(t.sheet).push(t) : sheets.set(t.sheet, [t]);
    // 문자가 줄을 나눠 적었어도 경매에서는 한 건일 수 있다. 따로 맞는 것이 없을 때만 합쳐서 찾는다
    const merged = []; for (const l of L) { const m = merged.find((x) => x.grade === l.grade && x.price === l.price && x.variety === l.variety && (!x.wt || !l.wt || x.wt === l.wt)); m ? (m.boxes += l.boxes, m.from.push(L.indexOf(l)), m.wt ||= l.wt) : merged.push({ ...l, from: [L.indexOf(l)] }); }
    const sets = [L.map((l, i) => ({ ...l, from: [i] })), ...(merged.length < L.length ? [merged] : [])]; let part = 0;
    const scan = (set, priceOf) => { const out = []; for (const [sheet, list] of sheets) { const r = combine(set, classes(list, used, priceOf), cost); if (r.hit > part && r.hit < set.length) part = r.hit; for (const c of r.combos) out.push({ sheet, picks: c.map((w, i) => ({ lines: set[i].from, w })) }); if (cost.cut) break; } return out; };
    let hits = [], mode = "final", bundle = false; for (const set of sets) for (const m of ["final", "first"]) { if (hits.length || cost.cut) continue; if (m === "first" && !T.some((t) => t.first && t.first !== t.price)) continue; hits = scan(set, m === "final" ? (t) => t.price : (t) => t.first ?? t.price); mode = m; bundle = set !== sets[0]; }
    base.checked = sheets.size; if (cost.cut) return { ...base, state: "AMBIGUOUS", why: "맞출 수 있는 경우가 너무 많아 끝까지 보지 못했습니다. 일부만 보고 맞는 거래라고 하지 않습니다" };
    if (!hits.length) return { ...base, state: "NO_MATCH", part, why: part ? `한 묶음 안에서 ${L.length}줄 가운데 ${part}줄까지만 맞습니다` : "등급·상자 수·단가가 모두 맞는 거래가 없습니다" };
    const split = hits.some((h) => h.picks.some((p) => p.w.reduce((a, [, n]) => a + n, 0) > 1)), one = hits.length === 1 && hits[0].picks.every((p) => p.w.every(([c]) => hits[0].picks.flatMap((q) => q.w).filter(([d]) => d.k === c.k).reduce((a, [, n]) => a + n, 0) === c.n));
    // 한 건으로 맞았어도 같은 묶음에 여러 건을 합쳐 되는 경우가 있으면 알린다
    const c2 = { n: 0, cut: false, all: true }, priceOf = mode === "final" ? (t) => t.price : (t) => t.first ?? t.price, others = split ? [] : L.map((l) => [...new Set([...new Set(hits.map((h) => h.sheet))].flatMap((sh) => ways(l, classes(sheets.get(sh), used, priceOf), c2)).filter((w) => w.reduce((a, [, n]) => a + n, 0) > 1).map((w) => w[0][0].t.wt))]), alt = others.some((o) => o.length);
    // 문자 줄마다 모든 후보에서 똑같은 값만 '공통'으로 돌려준다
    const common = L.map((_, i) => { const P = hits.flatMap((h) => h.picks.filter((p) => p.lines.includes(i)).flatMap((p) => p.w.map(([c]) => c.t))), o = {}; for (const a of [...ATTR, "price", "first"]) { const v = [...new Set(P.map((t) => t[a] ?? null))]; o[a] = v.length === 1 ? v[0] : undefined; } o.kinds = Object.fromEntries(ATTR.map((a) => [a, [...new Set(P.map((t) => t[a] ?? ""))]])); return o; });
    const revised = hits.some((h) => h.picks.some((p) => p.w.some(([c]) => c.t.first && c.t.first !== c.t.price))), agree = common.every((c) => c.wt !== undefined);
    return { ...base, state: mode === "first" ? "PRICE_REVISED" : one ? (split ? "SPLIT_CANDIDATE" : "EXACT_CANDIDATE") : agree ? "COMMON_ATTRIBUTES" : "MULTIPLE_CANDIDATES", mode, one, split, alt, others, bundle, revised, agree, common,
      found: hits.map((h) => ({ picks: h.picks.map((p) => ({ lines: p.lines, parts: p.w.map(([c, n]) => ({ ids: c.ids, n, of: c.n, qty: c.qty, price: c.t.price, first: c.t.first ?? null, ...Object.fromEntries(ATTR.map((a) => [a, c.t[a]])), area: c.t.area || "", ship: c.t.ship || "" })) })), sheet: h.sheet })) };
  }
  // 농가가 고른 후보를 줄마다의 연결과 경매 기록 값으로. 여기서 나온 것을 저장해야만 '확인 완료'가 된다
  function confirm(hit, count, { at = "", day = "", uid }) {
    const out = [...Array(count)].map(() => ({ links: [], pub: null })); for (const p of hit.picks) { const a = p.parts, same = (k) => { const v = [...new Set(a.map((x) => x[k]))]; return v.length === 1 ? v[0] : null; }, links = a.map((x) => ({ g: uid(), ids: x.ids, n: x.n, qty: x.qty, day, at, sure: x.n === x.of })); for (const i of p.lines) out[i] = { links, pub: { ...Object.fromEntries(ATTR.map((k) => [k, same(k)])), price: same("price"), first: same("first"), at } }; } return out;
  }
  // 연결한 뒤에 공공자료가 정정됐는지. 내 기록은 바꾸지 않고 다른 점만 알린다
  function recheck(s, trades) { if (!trades) return []; const m = new Map(trades.map((t) => [t.id, t])), out = []; for (const r of s.rows) for (const l of r.links || []) { const T = l.ids.map((i) => m.get(i)).filter(Boolean); if (T.length < l.n) { out.push({ row: r.id, kind: "gone" }); continue; } const p = [...new Set(T.map((t) => t.price))]; if (!p.includes(r.price)) out.push({ row: r.id, kind: "price", was: r.price, now: p.length === 1 ? p[0] : null }); } return out.filter((x, i) => out.findIndex((y) => y.row === x.row && y.kind === x.kind) === i); }
  return { STATE, ATTR, LIMIT, find, taken, confirm, recheck };
})();
if (typeof module !== "undefined") module.exports = Match;
