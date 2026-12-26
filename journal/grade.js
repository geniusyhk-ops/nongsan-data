// 가격순 기본 규격 추천. 빠르게 적기 위한 개인 기본값이지 품질 판정이 아니다. 화면을 쓰지 않는다(tests/grade.test.cjs).
// 기존 가락공판장 프로젝트의 SPECS·SPEC_DEF·pasteAuto를 잇되, 경매일·시장·법인·품목·품종·중량·입력 묶음별로 나눈다.
const Grade = (() => {
  // 품목마다 처음 주는 규격. 다른 품목에는 쓰지 않는다. rank가 있는 것만 가격순으로 저절로 붙는다
  const DEFAULTS = { 딸기: [
    { wt: 2, name: "2단 특", tiers: 2, pgrade: "특", rank: 1 }, { wt: 2, name: "2단 상", tiers: 2, pgrade: "상", rank: 2 }, { wt: 2, name: "2단 보통", tiers: 2, pgrade: "보통", rank: 3 },
    { wt: 2, name: "1단 3×4", tiers: 1, nx: 3, ny: 4 }, { wt: 2, name: "1단 3×5", tiers: 1, nx: 3, ny: 5 }, { wt: 2, name: "1단 3×6", tiers: 1, nx: 3, ny: 6 },
    { wt: 1, name: "특", pgrade: "특", rank: 1 }, { wt: 1, name: "기형", pgrade: "기형", rank: 2 }, { wt: 1, name: "바라", pgrade: "바라", rank: 3 }] };
  const STATE = { auto: "자동 추천", user: "직접 선택", slip: "전표 규격", ok: "확인 완료", check: "재확인 필요", old: "가져온 규격" };
  const MODE = { price: "같은 가격은 같은 규격", row: "줄마다 한 단계씩(기존 방식)" };
  const DETAIL = ["pgrade", "tiers", "nx", "ny", "packG", "packs", "cpack", "csort"];
  const kgOf = (r) => (r.wt > 0 ? (r.unit === "g" ? r.wt / 1000 : r.wt) : null), eq = (a, b) => a !== null && b !== null && Math.abs(a - b) < 1e-9;
  const defaults = (itemName) => (DEFAULTS[itemName] || []).map((x, i) => ({ unit: "kg", order: i + 1, itemName, builtin: true, ...x }));
  const byOrder = (a, b) => (a.order ?? 1e6) - (b.order ?? 1e6) || (a.created || "").localeCompare(b.created || "");
  // 이 줄에 쓸 수 있는 내 규격. 품종·법인을 적어 둔 규격은 그 품종·법인에만 쓴다
  const fits = (x, r) => x.use !== false && (x.itemName || "") === (r.itemName || "") && (!x.variety || x.variety === r.variety) && (!x.corpName || x.corpName === r.corpName) && eq(kgOf(x), kgOf(r));
  // 가격순으로 붙일 차례. 법인·품종까지 맞춘 차례가 있으면 그것만, 없으면 넓은 것, 내 것이 없으면 품목의 기본값
  function ladder(specs, r) {
    const own = specs.filter((x) => x.rank > 0 && fits(x, r)), near = (x) => (x.corpName ? 2 : 0) + (x.variety ? 1 : 0), top = Math.max(...own.map(near));
    const use = own.length ? own.filter((x) => near(x) === top) : defaults(r.itemName).filter((x) => x.rank && fits(x, r));
    return use.sort((a, b) => a.rank - b.rank || byOrder(a, b));
  }
  function choices(specs, r) {
    const own = specs.filter((x) => fits(x, r)).sort(byOrder), has = new Set(own.map((x) => x.name));
    return [...own, ...(own.some((x) => x.rank > 0) ? [] : defaults(r.itemName).filter((x) => fits(x, r) && !has.has(x.name)))];
  }
  // 순위에 드는 줄: 고른 줄이고 가격과 상자 수가 있고 취소가 아니다
  const counts = (r) => r.on !== false && !r.canceled && r.boxes > 0 && r.price > 0 && kgOf(r) !== null;
  const keyOf = (r) => JSON.stringify([r.day || "", r.market || r.marketName || "", r.corp || r.corpName || "", r.item || r.itemName || "", r.variety || "", kgOf(r), r.batch || ""]);
  const isAuto = (r) => !r.specState || r.specState === "auto";
  // 새 줄 목록을 돌려준다. 직접 고르거나 확인한 규격은 건드리지 않는다. ask는 사용자가 꼭 봐야 하는 추천
  function apply(rows, specs = [], { on = true, mode = "price" } = {}) {
    const groups = new Map(), put = new Map();
    if (on) for (const r of rows) if (counts(r)) { const k = keyOf(r); groups.has(k) ? groups.get(k).push(r) : groups.set(k, [r]); }
    for (const L of groups.values()) {
      const S = ladder(specs, L[0]); if (!S.length) continue;
      const sorted = [...L].sort((a, b) => b.price - a.price), prices = [...new Set(sorted.map((r) => r.price))];
      sorted.forEach((r, i) => { const n = mode === "row" ? i : prices.indexOf(r.price); put.set(r, { spec: S[Math.min(n, S.length - 1)], ask: n >= S.length }); });
    }
    return rows.map((r) => { if (!isAuto(r)) return r; const p = put.get(r); return { ...r, specId: p?.spec.id || "", specName: p?.spec.name || "", specState: p ? "auto" : "", ask: !!p?.ask }; });
  }
  // 사용자가 고른 규격을 줄에 넣는다. 이때부터 단수·배열·선별등급도 함께 채운다
  const choose = (r, spec, state = "user") => ({ ...r, ...Object.fromEntries(DETAIL.map((k) => [k, spec[k] ?? (k === "pgrade" ? "" : null)])), specId: spec.id || "", specName: spec.name, specState: state, ask: false });
  function confirm(r, specs) {
    if (!r.specName) return r; if (r.specState !== "auto") return { ...r, specState: "ok", ask: false };
    const s = choices(specs, r).find((x) => x.name === r.specName); return s ? choose(r, s, "ok") : { ...r, specState: "ok", ask: false };
  }
  // 중량을 바꾼다. 직접 고른 규격이 새 중량에 없으면 지우지 않고 다시 확인받는다
  function reweigh(r, wt, unit, specs) {
    const x = { ...r, wt, unit }; if (isAuto(r) || eq(kgOf(x), kgOf(r)) || (kgOf(r) === null && r.specState === "slip")) return x;
    return choices(specs, x).some((s) => s.name === r.specName) ? x : { ...x, specState: "check" };
  }
  return { DEFAULTS, STATE, MODE, DETAIL, defaults, ladder, choices, counts, keyOf, apply, choose, confirm, reweigh, kgOf };
})();
if (typeof module !== "undefined") module.exports = Grade;
