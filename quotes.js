// Keep the original quantity, amount and unit. A warning never implies a conversion.
const Quotes = {
  price(r) {
    return r?.q > 0 && Number.isFinite(r.a) ? r.a / r.q : null;
  },
  check(r) {
    if (!r || !(r.q > 0)) return "수량 확인 필요";
    const p = this.price(r);
    if (p == null) return "금액 확인 필요";
    if (r.hi > 0 && p > r.hi + 1)
      return r.a / (r.q + 0.05) > r.hi + 0.5
        ? "평균가가 최고가 초과 · 단위 검증 필요"
        : "평균가가 최고가 초과 · 반올림 확인";
    if (r.lo > 0 && p < r.lo - 1)
      return "평균가가 최저가 미만 · 단위 검증 필요";
    return "";
  },
  units(days, range, requested) {
    const options = [...new Set(range.map((d) => days[d].u))].reverse();
    const unit = options.includes(requested)
      ? requested
      : options[0] || days[Object.keys(days).sort().at(-1)]?.u;
    return { unit, options, valid: range.filter((d) => days[d].u === unit) };
  },
};
if (typeof module !== "undefined") module.exports = Quotes;
