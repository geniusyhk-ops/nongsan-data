// 정밀 조회 화면의 계산. 화면(DOM)을 쓰지 않으므로 Node에서 그대로 시험한다(tests/calc.test.cjs).
// 정의는 scripts/aggregate_origin.py, quality.py, price_position.py 와 같다. 한쪽을 바꾸면 다른 쪽도 바꾼다.
const Calc = (() => {
  const KG = { g: 0.001, kg: 1, "ton(M/T)": 1000 };
  const VALID = 0, PRESUMED = 1, NEGATIVE = 2, UNRESOLVED = 3, ZERO = 4;
  // 화면 조건. wt(상자 무게)는 수량+단위, area(시군구)는 시도+시군구라 다른 도의 같은 이름이 섞이지 않는다
  const DIMS = { variety: "품종", market: "시장", corp: "법인", wt: "포장 중량", grade: "등급", size: "크기", pack: "포장 형태", sido: "산지 시도", area: "산지 시군구", unit: "단위", trade: "거래 방식", ship: "출하 구분", kind: "산지 구분" };
  const SPEC = { variety: "품종", grade: "등급", size: "크기", pack: "포장" };
  const SCOPE = { market: "시장", corp: "법인", area: "산지", trade: "거래방식" };
  const STATUS = { NOT_COMPARABLE: "비교 불가", INCOMPLETE: "자료 불완전", REVIEW: "검증 필요", PENDING: "정정 대기", REFERENCE: "참고용", COMPARABLE: "비교 가능" };
  const label = (code, name) => (name === "." || name === "-" || !(name || code) ? "표시 없음" : name || `코드 ${code}`);

  // 공개 파일 한 개 → 계산용 표. 칸마다 값 번호(ix)만 갖고 비교한다
  function decode(raw, day, markets = {}) {
    const N = raw.p.length, col = {}, zero = new Uint16Array(N);
    for (const [k, [v, names, ix]] of Object.entries(raw.c)) col[k] = { v: v.map(String), names: v.map((x, i) => (k === "market" ? markets[x] || x : names ? label(String(x), names[i]) : x === "" ? "표시 없음" : String(x))), ix: ix ? Uint16Array.from(ix) : zero };
    const join = (a, b, key, name) => {
      const at = new Map(), out = { v: [], names: [], ix: new Uint16Array(N) };
      for (let i = 0; i < N; i++) {
        const id = a.ix[i] * 65536 + b.ix[i];
        if (!at.has(id)) { at.set(id, out.v.length); out.v.push(key(a.ix[i], b.ix[i])); out.names.push(name(a.ix[i], b.ix[i])); }
        out.ix[i] = at.get(id);
      }
      return out;
    };
    const { uq, unit, sido, gu } = col;
    col.wt = join(uq, unit, (a, b) => uq.v[a] + "|" + unit.v[b], (a, b) => (uq.v[a] && +uq.v[a] ? uq.v[a] : "무게 표시 없음 ") + unit.names[b]);
    col.area = join(sido, gu, (a, b) => sido.v[a] + "|" + gu.v[b], (a, b) => [sido.v[a], gu.v[b]].filter(Boolean).join(" ") || "표시 없음");
    const kg = col.wt.v.map((x, j) => { const [n, u] = x.split("|"), f = KG[unit.names[unit.v.indexOf(u)]]; return f && +n ? +n * f : null; });
    const a = Float64Array.from(raw.p, (p, i) => (p || 0) * raw.q[i]);
    for (const [i, v] of Object.entries(raw.a)) a[i] = v;
    return { day, N, col, kg, a, p: Float64Array.from(raw.p, (x) => x || 0), q: Float64Array.from(raw.q), n: Uint32Array.from(raw.n), k: Uint8Array.from(raw.k), bad: raw.bad, rows: raw.rows };
  }

  // 하루치 자료에서 고른 줄, 묶음, 통계는 한 번만 계산해 둔다. 화면 하나를 그리는 동안 같은 것을 여러 번 묻는다. 돌려준 배열과 값은 함께 쓰므로 고치지 않는다
  const KEEP = 12, picks = new WeakMap(), parts = new WeakMap(), sums = new WeakMap(), slot = (m, k) => m.get(k) || m.set(k, new Map()).get(k);

  // 정확히 같은 코드만 고른다. skip은 그 조건만 빼고 볼 때(선택지 개수) 쓴다
  function filter(t, cond, skip) {
    const on = Object.entries(cond).filter(([k, vals]) => k !== skip && vals?.length), key = JSON.stringify(on), kept = slot(picks, t); if (kept.has(key)) return kept.get(key);
    const tests = on.map(([k, vals]) => { const c = t.col[k]; return [c.ix, c.v.map((v) => vals.includes(v))]; }), out = [];
    row: for (let i = 0; i < t.N; i++) { for (const [ix, ok] of tests) if (!ok[ix[i]]) continue row; out.push(i); }
    if (kept.size >= KEEP) kept.delete(kept.keys().next().value); kept.set(key, out); return out;
  }
  const pick = (tables, cond, skip) => tables.map((t) => [t, filter(t, cond, skip)]).filter(([, r]) => r.length);
  const merge = (sels) => { const m = new Map(); for (const s of sels) for (const [t, r] of s) m.set(t, m.has(t) ? m.get(t).concat(r) : r); return [...m]; };

  // {값: {name, trades}}: 유효 거래 건수
  function options(tables, cond, dim) {
    const out = new Map();
    for (const t of tables) {
      const c = t.col[dim], n = new Float64Array(c.v.length);
      for (const i of filter(t, cond, dim)) if (t.k[i] === VALID) n[c.ix[i]] += t.n[i];
      c.v.forEach((v, j) => { const o = out.get(v) || { name: c.names[j], trades: 0 }; o.trades += n[j]; out.set(v, o); });
    }
    return out;
  }

  // 분위수. list = [[값, 건수, 무게]] 값 순서. 건수 기준은 선형 보간, 무게 기준은 누적이 처음 닿는 값
  function quantile(list, total, p) {
    const pos = (total - 1) * p, lo = Math.floor(pos); let acc = 0, a = null;
    for (const [v, n] of list) { acc += n; if (a === null && acc > lo) { a = v; if (acc > lo + 1 || pos === lo) return a; } else if (a !== null) return a + (v - a) * (pos - lo); }
    return a;
  }
  const quantileW = (list, total, p) => { let acc = 0; for (const [v, , w] of list) { acc += w; if (acc >= total * p * (1 - 1e-12)) return v; } return list.at(-1)[0]; };
  function spread(list) {
    list.sort((x, y) => x[0] - y[0]);
    let n = 0, w = 0, s = 0; for (const [v, c, q] of list) { n += c; w += q; s += v * q; }
    const mean = s / w; let sd = 0; for (const [v, , q] of list) sd += q * (v - mean) ** 2;
    return { min: list[0][0], q10: quantile(list, n, 0.1), q90: quantile(list, n, 0.9), q10w: quantileW(list, w, 0.1), q90w: quantileW(list, w, 0.9), q25: quantile(list, n, 0.25), median: quantile(list, n, 0.5), q75: quantile(list, n, 0.75), max: list.at(-1)[0], q25w: quantileW(list, w, 0.25), medianw: quantileW(list, w, 0.5), q75w: quantileW(list, w, 0.75), cv: mean ? Math.sqrt(sd / w) / mean : null };
  }

  function stats(sel, light) {
    if (sel.length !== 1) return measure(sel, light); const kept = slot(sums, sel[0][1]), key = !!light; if (!kept.has(key)) kept.set(key, measure(sel, light)); return kept.get(key);
  }
  // stats의 trades·kg·perKg만. 작은 묶음 수천 개를 견줄 때 쓴다. 더하는 순서까지 같아 값이 똑같다
  function total(sel) {
    let trades = 0, kg = 0, amount = 0; for (const [t, rows] of sel) for (const i of rows) if (t.k[i] === VALID) { trades += t.n[i]; const w = t.kg[t.col.wt.ix[i]]; if (w !== null) { kg += w * t.q[i]; amount += t.a[i]; } }
    return { trades, kg, perKg: kg > 0 ? amount / kg : null };
  }
  function measure(sel, light) {
    const side = () => ({ trades: 0, amount: 0, qty: 0, kg: 0, kgAmount: 0 }), net = side(), valid = side(), un = side(), pre = side();
    const seen = {}, packs = new Set(), prices = [], kgs = [], state = [0, 0, 0, 0, 0], days = new Set(); let noKg = 0, noKgAny = false, bad = 0, badValid = 0, top = 0;
    for (const k of [...Object.keys(SPEC), ...Object.keys(SCOPE)]) seen[k] = new Set();
    const add = (s, n, a, q, w) => { s.trades += n; s.amount += a; s.qty += q; if (w !== null) { s.kg += w * q; s.kgAmount += a; } };
    for (const [t, rows] of sel) {
      const wt = t.col.wt, one = Object.keys(seen).map((d) => [t.col[d], new Uint8Array(t.col[d].v.length), seen[d]]); const usedWt = new Uint8Array(wt.v.length);
      days.add(t.day);
      for (const i of rows) {
        const w = t.kg[wt.ix[i]], k = t.k[i], n = t.n[i], q = t.q[i], a = t.a[i];
        state[k] += n; add(net, n, a, q, w); if (w === null) noKgAny = true; if (t.bad[i]) { bad += t.bad[i]; if (k === VALID) badValid += t.bad[i]; }
        if (k === UNRESOLVED) add(un, n, a, q, w); else if (k === PRESUMED) add(pre, n, a, q, w);
        if (k !== VALID) continue;
        add(valid, n, a, q, w); usedWt[wt.ix[i]] = 1; for (let j = 0; j < one.length; j++) one[j][1][one[j][0].ix[i]] = 1;
        if (q / n > top) top = q / n;
        if (w === null) noKg += n;
        if (light) continue; prices.push([t.p[i], n, q]); if (w) kgs.push([t.p[i] / w, n, q * w]);
      }
      usedWt.forEach((x, j) => x && packs.add(wt.v[j])); for (const [c, hit, s] of one) for (let j = 0; j < hit.length; j++) if (hit[j]) s.add(c.v[j]);
    }
    const avg = (s, perKg) => (perKg ? (s.kg > 0 ? s.kgAmount / s.kg : null) : s.qty > 0 ? s.amount / s.qty : null), single = packs.size === 1;
    const out = { days: [...days].sort(), trades: valid.trades, qty: valid.qty, kg: valid.kg, amount: valid.amount, perKg: avg(valid, true), perPack: single ? avg(valid) : null, packs: [...packs], noKg,
      net: { rows: net.trades, amount: net.amount, qty: net.qty, kg: net.kg, perKg: avg(net, true) }, presumed: state[PRESUMED], negative: state[NEGATIVE] + state[UNRESOLVED], unresolved: state[UNRESOLVED], zero: state[ZERO], bad, badValid, top: valid.qty ? top / valid.qty : 0,
      mixed: Object.keys(seen).filter((k) => seen[k].size > 1), count: { market: seen.market.size, corp: seen.corp.size } };
    // 취소 해석에 따라 평균이 움직이는 최대 비율 (quality.cancel_shift)
    const base = avg(valid, !noKgAny), sum = (x, y) => ({ qty: x.qty + y.qty, amount: x.amount + y.amount, kg: x.kg + y.kg, kgAmount: x.kgAmount + y.kgAmount });
    out.shift = base ? Math.max(...[avg(sum(valid, pre), !noKgAny), avg(sum(valid, un), !noKgAny)].filter((x) => x !== null).map((x) => Math.abs(x / base - 1)), 0) : null;
    if (!light) { if (single && prices.length) out.pack = spread(prices); if (kgs.length) out.kgSpread = spread(kgs); }
    return out;
  }

  // 자료 상태 (quality.evaluate). days = index.json의 날짜별 상태, cond = 사용자가 고른 조건
  function quality(s, days, cond, names, marketsIn) {
    const hits = new Set(), reasons = [], put = (st, text) => { if (st) hits.add(st); if (text) reasons.push(text); };
    const has = (m) => !marketsIn || marketsIn.includes(m), used = s.days.filter((d) => days[d]);
    const missing = used.flatMap((d) => days[d].missing.filter(has).map((m) => `${d} ${names[m]}`));
    if (missing.length) put("INCOMPLETE", "받지 못한 시장: " + missing.slice(0, 5).join(", "));
    const gone = cond.corp?.length ? [] : used.flatMap((d) => Object.entries(days[d].absent).filter(([m]) => has(m)).flatMap(([m, c]) => c.map((x) => `${d.slice(5)} ${names[m]} ${x}`)));
    if (gone.length) put("REVIEW", "평소 있던 법인이 없음(휴업인지 누락인지 모름): " + gone.slice(0, 5).join(", ") + (gone.length > 5 ? ` 외 ${gone.length - 5}곳` : ""));
    else if (used.length && Math.min(...used.map((d) => days[d].baseline_days)) < 3) put("REFERENCE", "비교할 앞선 자료가 모자라 법인 누락을 판단하지 못함");
    if (s.bad) put(s.badValid ? "REVIEW" : "", `금액 또는 총물량이 맞지 않는 거래 ${s.bad}건`);
    if (s.zero) put("", `수량 0 또는 단가 0인 행 ${s.zero}건(의미 미확인)을 가격 비교에서 뺌`);
    if (s.negative || s.presumed) put(s.shift > 0.01 ? "REVIEW" : "", `음수 ${s.negative}건, 취소로 추정해 뺀 거래 ${s.presumed}건` + (s.unresolved ? `, 연결하지 못한 음수 ${s.unresolved}건` : "") + (s.shift === null ? "" : `. 해석에 따라 평균이 최대 ${(s.shift * 100).toFixed(2)}% 움직임`));
    const wait = used.filter((d) => !days[d].settled);
    if (wait.length) put("PENDING", `${wait[0]} 자료부터 정정될 수 있는 기간(8일)이 지나지 않음`);
    if (!s.trades) put("NOT_COMPARABLE", "유효 거래 없음"); else if (s.trades < 30) put("REFERENCE", `표본 작음 ${s.trades}건`);
    const spec = s.mixed.filter((k) => SPEC[k]); if (spec.length) put("REFERENCE", "섞인 규격: " + spec.map((k) => SPEC[k]).join(", "));
    if (s.trades && s.noKg === s.trades && s.packs.length > 1) put("NOT_COMPARABLE", "단위가 섞였고 kg으로 바꿀 수 없음");
    else if (s.noKg) put(s.noKg < s.trades ? "REFERENCE" : "", `kg으로 바꿀 수 없는 거래 ${s.noKg}건`);
    else if (s.packs.length > 1) put("", `상자 무게 ${s.packs.length}종이라 kg당 값만 비교 가능`);
    const flags = Object.keys(STATUS).filter((k) => hits.has(k)), code = flags[0] || "COMPARABLE";
    return { code, text: STATUS[code], flags: flags.length ? flags : [code], reasons };
  }

  // 내 단가의 위치. 상자 무게가 하나일 때만
  function position(sel, price) {
    if (!(price > 0) || !Number.isFinite(price)) return { error: "낙찰단가는 0보다 큰 숫자여야 합니다" };
    const s = stats(sel); if (!s.trades) return { error: "이 조건의 유효 거래가 없습니다", stats: s };
    if (!s.pack) return { error: "상자 무게가 섞여 있습니다. 포장 중량을 하나 고르면 비교합니다", stats: s };
    const t = [0, 0, 0], b = [0, 0, 0];
    for (const [x, rows] of sel) for (const i of rows) if (x.k[i] === VALID) { const j = x.p[i] < price ? 0 : x.p[i] === price ? 1 : 2; t[j] += x.n[i]; b[j] += x.q[i]; }
    const pc = (v, n) => ({ below: (v[0] / n) * 100, same: (v[1] / n) * 100, above: (v[2] / n) * 100 });
    return { price, stats: s, byTrades: pc(t, s.trades), byBoxes: pc(b, s.qty), diff: price - s.perPack, diffPct: (price / s.perPack - 1) * 100, diffMedian: price - s.pack.median, diffMedianPct: (price / s.pack.median - 1) * 100 };
  }

  // 가격 하나하나의 건수와 물량. perKg이면 kg당 값(kg으로 바꿀 수 없는 거래는 뺀다)
  // 가장 많이 거래된 가격은 건수·물량을 따로 보고, 같은 값이 여럿이면 모두 돌려준다(공동 최빈값)
  function dist(sel, perKg) {
    const at = new Map(); let trades = 0, qty = 0;
    for (const [t, rows] of sel) for (const i of rows) {
      if (t.k[i] !== VALID) continue; const w = perKg ? t.kg[t.col.wt.ix[i]] : 1; if (!w) continue;
      const p = t.p[i] / w, o = at.get(p) || { price: p, trades: 0, qty: 0 }; o.trades += t.n[i]; o.qty += t.q[i] * w; at.set(p, o); trades += t.n[i]; qty += t.q[i] * w;
    }
    const list = [...at.values()].sort((a, b) => a.price - b.price); if (!list.length) return null;
    const mode = (k, total) => { const top = Math.max(...list.map((x) => x[k])), same = list.filter((x) => Math.abs(x[k] - top) < 1e-9); return { prices: same.map((x) => x.price), value: top, share: (top / total) * 100 }; };
    return { list, trades, qty, byTrades: mode("trades", trades), byQty: mode("qty", qty), low: list[0], high: list.at(-1) };
  }

  // 가격 구간별 상자 수. 폭은 1·2·2.5·5 단위로 골라 9~23칸이 되게 한다
  function histogram(sel) {
    const pts = []; for (const [t, rows] of sel) for (const i of rows) if (t.k[i] === VALID) pts.push([t.p[i], t.q[i], t.n[i]]);
    if (!pts.length) return null;
    let lo = Infinity, hi = -Infinity; for (const [p] of pts) { lo = Math.min(lo, p); hi = Math.max(hi, p); }
    const raw = (hi - lo) / 22 || Math.max(1, lo / 10), mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((x) => x * mag).find((x) => x >= raw), from = Math.floor(lo / step) * step, bins = Array.from({ length: Math.floor((hi - from) / step) + 1 }, (_, i) => ({ from: from + i * step, to: from + (i + 1) * step, qty: 0, trades: 0 }));
    for (const [p, q, n] of pts) { const b = bins[Math.floor((p - from) / step)]; b.qty += q; b.trades += n; }
    return { step, bins };
  }

  // 조건별로 묶는다. dims = 화면 조건 이름들
  function group(sel, dims) {
    const m = new Map();
    for (const [t, rows] of sel) {
      const cols = dims.map((d) => t.col[d]), kept = slot(parts, rows), name = dims.join(); let local = kept.get(name);
      if (!local) { kept.set(name, (local = new Map())); for (const i of rows) { let id = 0; for (const c of cols) id = id * c.v.length + c.ix[i]; let g = local.get(id); if (!g) { local.set(id, (g = [])); g.first = i; } g.push(i); } }
      for (const g of local.values()) {
        const key = cols.map((c) => c.v[c.ix[g.first]]), k = JSON.stringify(key); let o = m.get(k);
        if (!o) m.set(k, (o = { key: Object.fromEntries(dims.map((d, j) => [d, key[j]])), name: Object.fromEntries(dims.map((d, j) => [d, cols[j].names[cols[j].ix[g.first]]])), id: k, sel: [] }));
        o.sel.push([t, g]);
      }
    }
    return [...m.values()];
  }

  // 같은 규격끼리만 견준 평균. 고른 곳 모두에 있는 규격(품종·무게·등급·크기·포장)만 쓰고, 규격별 비중은 모두 똑같이(전체 상자 수) 준다
  function common(groups, more = []) {
    const dims = ["variety", "wt", "grade", "size", "pack", ...more], per = groups.map((g) => new Map(group(g.sel, dims).map((x) => [x.id, total(x.sel)]).filter(([, s]) => s.trades)));
    const keys = [...(per[0]?.keys() || [])].filter((k) => per.every((m) => m.has(k))), weight = keys.map((k) => per.reduce((a, m) => a + m.get(k).kg, 0)), W = weight.reduce((a, b) => a + b, 0);
    return { specs: keys.length, rows: groups.map((g, i) => { const all = [...per[i].values()], kg = all.reduce((a, s) => a + s.kg, 0), used = keys.map((k) => per[i].get(k)); return { id: g.id, perKg: W ? keys.reduce((a, k, j) => a + per[i].get(k).perKg * weight[j], 0) / W : null, trades: used.reduce((a, s) => a + s.trades, 0), covered: kg ? used.reduce((a, s) => a + s.kg, 0) / kg : 0 }; }) };
  }

  // 규격 구성이 바뀌어 생긴 등락을 걷어 낸 값: 두 날에 모두 있는 같은 물건끼리만, 두 날의 물량 합을 똑같이 무게로 주고 견준다(scripts/build_home.py compare와 같은 정의)
  // 한쪽이 등급·크기가 없는 당일 자료(live)면 두 날 모두 그 칸을 빼고 견준다(scripts/live.py home과 같다)
  function matched(before, after) {
    const loose = [...before, ...after].some(([t]) => t.live), dims = ["market", "corp", "variety", "wt", ...(loose ? [] : ["grade", "size"]), "pack", "trade"], side = (sel) => new Map(group(sel, dims).map((x) => [x.id, total(x.sel)]).filter(([, s]) => s.trades && s.kg)), a = side(before), b = side(after); let p = 0, q = 0, ka = 0, kb = 0, ta = 0, tb = 0;
    for (const s of a.values()) ta += s.kg; for (const s of b.values()) tb += s.kg;
    for (const [k, y] of b) { const x = a.get(k); if (!x) continue; const w = x.kg + y.kg; p += w * x.perKg; q += w * y.perKg; ka += x.kg; kb += y.kg; }
    return p ? { pct: (q / p - 1) * 100, cover: Math.min(ka / ta, kb / tb) } : null;
  }

  // 실수령액. 비용은 {v: 숫자 또는 null, per: "box" 또는 "total"}. 빈 칸(null)은 0원으로 치지 않고 missing에 적는다
  const COSTS = { transport: "운송비", packing: "포장비", other: "기타 비용" };
  function settle(x) {
    const err = [], missing = [];
    if (!(x.boxes > 0)) err.push("출하 상자 수"); if (!(x.price > 0)) err.push("낙찰단가");
    if (x.rate === null) missing.push("수수료율"); else if (!(x.rate >= 0 && x.rate < 100)) err.push("수수료율(0 이상 100 미만)");
    let perBox = 0, total = 0;
    for (const [k, name] of Object.entries(COSTS)) { const c = x[k]; if (c.v === null) missing.push(name); else if (!(c.v >= 0)) err.push(name); else if (c.per === "box") perBox += c.v; else total += c.v; }
    if (err.length) return { error: "확인할 값: " + err.join(", ") };
    const gross = x.boxes * x.price, fee = gross * ((x.rate || 0) / 100), costs = perBox * x.boxes + total, net = gross - fee - costs;
    return { gross, fee, costs, all: fee + costs, net, netBox: net / x.boxes, netKg: x.kg ? net / x.boxes / x.kg : null, missing };
  }
  // 이곳에서 target원을 남기려면 필요한 낙찰단가
  const breakEven = (x, target) => { let perBox = 0, total = 0; for (const k in COSTS) if (x[k].v) x[k].per === "box" ? (perBox += x[k].v) : (total += x[k].v); return (target / x.boxes + perBox + total / x.boxes) / (1 - (x.rate || 0) / 100); };

  // ── 실수령액 2판(4단계): 비용과 받는 돈을 항목별로, 기준 다섯 가지 ──
  // line = {v: 숫자|null, per: box|kg|total|rate|none}. none은 '적용하지 않음', v가 null이면 '미입력'(0원으로 치지 않는다)
  const LINES = { fee: ["공판장 수수료", -1, "rate"], nh: ["농협 취급 수수료", -1, "rate"], transport: ["운송비", -1, "box"], packing: ["포장비", -1, "box"], box: ["박스비", -1, "box"], inner: ["내포장재 비용", -1, "box"], sort: ["선별비", -1, "box"], joint: ["공동선별 수수료", -1, "rate"], load: ["상하차비", -1, "box"], other: ["기타 공제금", -1, "total"], extra: ["추가 지급금", 1, "total"], bonus: ["출하장려금", 1, "rate"] };
  const PER = { box: "상자당(원)", kg: "kg당(원)", total: "전체(원)", rate: "판매금액의 %", none: "적용 안 함" };
  const wonRound = (x) => Math.round(x + 1e-7);          // 항목마다 원 미만 반올림
  const lineOf = (l, boxes, kg, gross) => (l.per === "rate" ? wonRound((gross * l.v) / 100) : wonRound(l.v * (l.per === "box" ? boxes : l.per === "kg" ? boxes * kg : 1)));
  // x = {boxes, price, kg, lines: [{key, name, sign, v, per}]}
  function net(x) {
    const err = [], missing = [], out = []; let deduct = 0, add = 0, rate = 0;
    if (!(x.boxes > 0)) err.push("출하 상자 수"); if (!(x.price > 0)) err.push("낙찰단가"); const gross = wonRound(x.boxes * x.price);
    for (const l of x.lines) {
      if (l.per === "none") continue; if (l.v === null) { missing.push(l.name); continue; }
      if (!(l.v >= 0) || (l.per === "rate" && l.v >= 100)) { err.push(l.name); continue; } if (l.per === "kg" && !x.kg) { err.push(l.name + "(한 상자 무게를 모름)"); continue; }
      const amount = lineOf(l, x.boxes, x.kg, gross); out.push({ key: l.key, name: l.name, sign: l.sign, amount }); if (l.sign > 0) add += amount; else deduct += amount; if (l.per === "rate") rate += -l.sign * l.v;
    }
    if (rate >= 100) err.push("비율의 합이 100% 이상");
    if (err.length) return { error: "확인할 값: " + err.join(", ") };
    const n = gross - deduct + add; return { gross, deduct, add, net: n, netBox: n / x.boxes, netKg: x.kg ? n / x.boxes / x.kg : null, lines: out, missing, provisional: missing.length > 0 };
  }
  // target원 이상을 실제로 받는 가장 낮은 단가(원 단위). 어림값 아래에서 시작해 계산을 다시 해 보며 올라간다
  function minPrice(x, target) {
    let r = 0, fixed = 0, k = 0; for (const l of x.lines) { if (l.per === "none" || l.v === null) continue; if (l.per === "rate") { r += (-l.sign * l.v) / 100; k++; } else fixed += -l.sign * lineOf(l, x.boxes, x.kg, 0); }
    if (!(r < 1) || !(x.boxes > 0)) return null; let p = Math.max(1, Math.floor((target + fixed - k * 0.5 - 1) / (x.boxes * (1 - r))));
    for (let i = 0; i < 1e5; i++, p++) { const s = net({ ...x, price: p }); if (s.error) return null; if (s.net >= target) return p; } return null;
  }

  const CHO = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ", plain = (s) => String(s).toLowerCase().replace(/\s/g, "");
  const chosung = (s) => [...plain(s)].map((c) => { const n = c.charCodeAt(0) - 0xac00; return n >= 0 && n < 11172 ? CHO[Math.floor(n / 588)] : c; }).join("");
  // 검색은 부분 일치. 고른 뒤의 집계는 코드가 정확히 같은 것만 쓴다
  function search(index, q, limit = 12) {
    const x = plain(q); if (!x) return [];
    const cho = /^[ㄱ-ㅎ]+$/.test(x), out = [];
    const score = (name) => { const n = cho ? chosung(name) : plain(name); return n === x ? 0 : n.startsWith(x) ? 1 : n.includes(x) ? 2 : -1; };
    for (const [id, it] of Object.entries(index.items)) {
      const size = Object.values(it.days).reduce((a, d) => a + d[0], 0), s = score(it.name); if (s >= 0) out.push({ item: id, name: it.name, cat: it.cat, s, size });
      for (const [code, v] of Object.entries(it.vars)) if (v && v !== it.name) { const t = score(v); const both = t < 0 && s < 0 ? score(it.name + v) : -1; if (t >= 0 || both >= 0) out.push({ item: id, variety: code, name: it.name, vname: v, cat: it.cat, s: t >= 0 ? t + 0.1 : both + 0.5, size: size / 1000 }); }
    }
    return out.sort((a, b) => a.s - b.s || b.size - a.size).slice(0, limit);
  }

  // CSV: 숫자는 숫자 그대로, 글자는 수식으로 읽히지 않게 한다. BOM과 CRLF는 엑셀용
  const cell = (v) => { if (v === null || v === undefined) return ""; if (typeof v === "number") return Number.isFinite(v) ? String(Math.round(v * 1e4) / 1e4) : ""; let s = String(v); if (/^[\s]*[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s; return /[",\r\n]/.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s; };
  const csv = (rows) => "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";

  return { DIMS, SPEC, SCOPE, STATUS, COSTS, VALID, decode, filter, pick, merge, options, quantile, spread, stats, quality, position, histogram, group, common, matched, settle, breakEven, dist, LINES, PER, lineOf, wonRound, net, minPrice, chosung, search, cell, csv };
})();
if (typeof module !== "undefined") module.exports = Calc;
