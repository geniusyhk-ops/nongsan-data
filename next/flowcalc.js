// 시장 흐름 화면의 계산. 화면(DOM)을 쓰지 않아 Node에서 그대로 시험한다(tests/flow.test.cjs).
// 한 갈래(분류·품목·품종·산지)는 {key, name, k: [날마다 kg], a: [날마다 금액]}이고 k·a의 자리는 days와 같다. 가격은 언제나 금액 합계 ÷ kg 합계다.
const Flow = (() => {
  const shift = (d, n) => new Date(Date.parse(d) + 864e5 * n).toISOString().slice(0, 10), sum = (v, at) => at.reduce((s, i) => s + v[i], 0);
  // 보는 기간(now)과 견줄 앞 기간(was)의 자리. n=1이면 하루와 직전 거래일(8일 안), 그보다 길면 달력 n일과 바로 앞 n일. 앞 기간을 다 덮는 자료가 없으면 was는 비운다
  function windows(days, day, n) {
    const at = days.indexOf(day), pick = (a, b) => days.flatMap((d, i) => (d > a && d <= b ? [i] : []));
    if (n === 1) return { now: [at], was: at > 0 && days[at - 1] >= shift(day, -7) ? [at - 1] : [] };
    const from = shift(day, -n), start = shift(day, -2 * n); return { now: pick(from, day), was: days[0] <= shift(start, 1) ? pick(start, from) : [] };
  }
  // least = 두 기간 모두 이만큼은 거래돼야 가격 변화를 말한다
  function change(kid, w, least = 0) {
    const [k, a, k0, a0] = [sum(kid.k, w.now), sum(kid.a, w.now), sum(kid.k, w.was), sum(kid.a, w.was)], pct = (x, y) => (w.was.length && y > 0 ? (x / y - 1) * 100 : null);
    return { kg: k, amount: a, price: k > 0 ? a / k : null, dp: k > 0 && k0 > 0 && Math.min(a, a0) >= least ? pct(a / k, a0 / k0) : null, dk: pct(k, k0), da: pct(a, a0) };
  }
  // 여러 품목의 가격 변화를 거래대금으로 가중평균. 견줄 수 없는 품목은 뺀다
  function mean(rows) { const ok = rows.filter((r) => r.dp != null && r.amount > 0), w = ok.reduce((s, r) => s + r.amount, 0); return w ? ok.reduce((s, r) => s + r.dp * r.amount, 0) / w : null; }
  // 날짜 묶음. weekly면 월요일부터 한 주씩
  function buckets(days, from, weekly) {
    const out = []; days.forEach((d, i) => { if (d < from) return; const key = weekly ? shift(d, -((new Date(d).getUTCDay() + 6) % 7)) : d; if (out.at(-1)?.key !== key) out.push({ key, at: [] }); out.at(-1).at.push(i); });
    return out.map((b) => ({ ...b, from: days[b.at[0]], to: days[b.at.at(-1)] }));
  }
  // 가격 지수: 그때 팔린 물량을 품목마다 기간 전체 평균가격으로 친 금액과 실제 금액의 비. 비싼 품목이 많이 나온 날에 오르지 않는다. 기간 평균이 100
  function index(kids, B) {
    const all = B.flatMap((b) => b.at), base = kids.map((x) => { const k = sum(x.k, all); return k > 0 ? sum(x.a, all) / k : 0; });
    return B.map((b) => { let a = 0, z = 0; kids.forEach((x, i) => { if (base[i]) { a += sum(x.a, b.at); z += sum(x.k, b.at) * base[i]; } }); return z > 0 ? (a / z) * 100 : null; });
  }
  // 시세밭 지수(build_history.index)의 v에서 i번째 날보다 n일(0이면 직전) 앞선 마지막 값과의 차이(%). 값을 내지 않은 날은 건너뛰고, 열흘 넘게 벌어지면 견주지 않는다
  function past(days, v, i, n) { const to = n ? shift(days[i], -n) : days[i - 1] || "", j = days.findLastIndex((d, k) => k < i && d <= to && v[k] != null); return j < 0 || days[j] < shift(to, -10) ? null : (v[i] / v[j] - 1) * 100; }
  const total = (kids, n, key = "", name = "") => { const o = { key, name, k: Array(n).fill(0), a: Array(n).fill(0) }; for (const x of kids) for (let i = 0; i < n; i++) { o.k[i] += x.k[i]; o.a[i] += x.a[i]; } return o; };
  // 넓이가 값에 비례하는 네모 나누기(squarified treemap). list는 [{v}]이고 큰 것부터 줄수록 정사각형에 가깝다. 돌려주는 값은 같은 차례의 [x, y, w, h]
  function tiles(list, x, y, w, h) {
    const out = [], scale = (w * h) / list.reduce((s, o) => s + o.v, 0), A = list.map((o) => o.v * scale), worst = (row, side) => { const s = row.reduce((p, q) => p + q, 0); return Math.max((side * side * Math.max(...row)) / (s * s), (s * s) / (side * side * Math.min(...row))); };
    for (let i = 0; i < A.length; ) {
      const side = Math.min(w, h), row = [A[i]]; let j = i + 1; while (j < A.length && worst([...row, A[j]], side) <= worst(row, side)) row.push(A[j++]);
      const s = row.reduce((p, q) => p + q, 0), t = s / side; let at = 0; for (const v of row) { const len = v / t; out.push(w >= h ? [x, y + at, t, len] : [x + at, y, len, t]); at += len; }
      if (w >= h) { x += t; w -= t; } else { y += t; h -= t; } i = j;
    }
    return out;
  }
  return { windows, change, mean, buckets, index, past, total, tiles, sum, shift };
})();
if (typeof module !== "undefined") module.exports = Flow;
