// 출하일지의 계산. 화면(DOM)도 저장소도 쓰지 않으므로 Node에서 그대로 시험한다(tests/journal.test.cjs).
// 시장 비교와 비용 계산은 ../precise/calc.js를 그대로 쓴다.
const Journal = (() => {
  const C = typeof Calc !== "undefined" ? Calc : require("../precise/calc.js");
  const V = 2, KIND = "nongsan.journal", MIN = 5;       // MIN: 같은 조건 거래가 이보다 적으면 비교하지 않는다
  const num = (x) => typeof x === "number" && Number.isFinite(x), tidy = (x) => Math.round(x * 1e6) / 1e6, sum = (l, f) => l.reduce((a, x) => a + (f(x) || 0), 0);

  // ── 날짜. 모두 'YYYY-MM-DD' 글자로 다룬다. 시간대에 따라 하루가 밀리지 않게 하려는 것이다 ──
  const isDay = (d) => typeof d === "string" && /^\d{4}-\d\d-\d\d$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;
  const addDays = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10), gap = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
  const addYears = (d, n) => { const x = `${+d.slice(0, 4) + n}${d.slice(4)}`; return isDay(x) ? x : `${x.slice(0, 5)}02-28`; };      // 2월 29일은 이듬해 28일로
  const week = (d) => addDays(d, -((new Date(d).getUTCDay() + 6) % 7));                                                               // 그 주 월요일
  // 매출은 경매일 하루에만 넣는다. 정산일·입금일로 다시 세지 않으므로 겹치지 않는다. 경매일을 모르면 출하일
  const baseDay = (s) => s.auctionDate || s.shipDate;
  // 오늘은 이용자 기기의 시간대와 상관없이 한국 날짜로 정한다(경매일·정산일이 모두 한국 날짜다)
  const today = (now = Date.now()) => new Date(now + 9 * 36e5).toISOString().slice(0, 10);

  // ── 휴장일. sure면 휴장으로 보고 건너뛰고, 아니면 확인하라고만 알린다 ──
  // 2026-08-01~12-25 정산자료에서 32개 시장 모두 일요일 21번에 거래가 없었다. 목록에 없는 시장은 단정하지 않는다
  const SUNDAY = "110001 110008 210001 210009 220001 230001 230003 240001 240004 250001 250003 310101 310401 310901 311201 320101 320201 320301 330101 330201 340101 350101 350301 350402 360301 370101 370401 371501 380101 380201 380303 380401".split(" ");
  const DAYNAME = "일월화수목금토", weekday = (d) => new Date(d).getUTCDay(), lunar = (d) => { try { const p = new Intl.DateTimeFormat("en-u-ca-dangi", { timeZone: "UTC", month: "numeric", day: "numeric" }).formatToParts(new Date(d)), g = (t) => p.find((x) => x.type === t)?.value; return g("month") + "-" + g("day"); } catch { return ""; } };
  // off = {시장코드: {week: [쉬는 요일 번호], dates: [임시 휴장일]}}. 이용자가 정한 값이 기본값보다 앞선다
  const weekOff = (market, off = {}) => off[market]?.week || (SUNDAY.includes(String(market)) ? [0] : []);
  function closed(d, market, off = {}) {
    if (!isDay(d) || !market) return null; const o = off[market] || {}, week = weekOff(market, off); if ((o.dates || []).includes(d)) return { sure: true, why: "직접 등록한 휴장일" }; if (week.includes(weekday(d))) return { sure: true, why: `${DAYNAME[weekday(d)]}요일 정기 휴장` };
    for (const n of [0, -1, 1, -2, 2]) { const l = lunar(addDays(d, n)); if (l === "1-1" || l === "8-15") return { sure: false, why: `${l === "1-1" ? "설" : "추석"} 연휴 기간. 시장마다 휴장일이 다릅니다` }; } return null;
  }
  // 출하한 다음 날부터 처음 경매가 열리는 날. 제안일 뿐이고 이용자가 바꿀 수 있다
  function nextAuction(ship, market, off) { let d = addDays(ship, 1); const skip = []; for (let i = 0; i < 14; i++) { const c = closed(d, market, off); if (!c?.sure) return { day: d, why: [...new Set([...skip, ...(c ? [c.why] : [])])].join(", "), maybe: !!c }; skip.push(c.why); d = addDays(d, 1); } return { day: addDays(ship, 1), why: "", maybe: true }; }
  // 시장과 견주는 날은 실제 경매일뿐이다. 모르면 비교를 기다린다. 대조는 예상 경매일로도 찾아본다
  const benchDay = (s) => s.auctionDate || "", matchDay = (s) => s.auctionDate || s.expectDate || "";

  // ── 상태. 사용자가 고르지 않으면(auto) 적힌 값에서 정한다 ──
  const STATUS = { draft: "임시저장", plan: "출하 예정", shipped: "출하 완료", waiting: "경매 대기", sold: "경매 완료", partial: "부분 판매", settling: "정산 대기", settled: "정산 완료", partpaid: "부분 입금", paid: "입금 완료", overpaid: "초과 입금", paycheck: "정산 확인 필요", failed: "유찰", returned: "반품", canceled: "취소" };
  const MANUAL = ["draft", "plan", "settling", "failed", "returned", "canceled"], OFF = ["draft", "plan", "canceled"], NOSALE = ["failed", "returned"];
  function statusOf(s, today) {
    if (MANUAL.includes(s.status) && !(s.status === "settling" && (num(s.settled) || num(s.paid)))) return s.status;
    const p = payment(s); if (p.pay in PAID) return PAID[p.pay]; if (p.settle === "done") return "settled";
    const r = s.rows.filter((x) => x.boxes > 0), priced = r.filter((x) => num(x.price) || num(x.amount));
    if (r.length && priced.length === r.length && !r.some((x) => x.pend > 0)) return r.some((x) => soldOf(x, s) < x.boxes) ? (r.every((x) => !soldOf(x, s)) ? "failed" : "partial") : "sold";
    return matchDay(s) && today && matchDay(s) <= today ? "waiting" : "shipped";
  }

  // ── 정산과 입금은 따로 본다. 저장된 금액에서 그때그때 계산하므로, 예전에 '입금 완료'로 보이던 부분 입금도 바로 고쳐 보인다 ──
  const SETTLE = { wait: "정산 대기", done: "정산 완료", none: "지급 의무 없음", "": "판매 전" }, PAY = { wait: "입금 대기", part: "부분 입금", done: "입금 완료", over: "초과 입금", check: "정산 확인 필요", none: "지급 의무 없음", "": "정산 전" }, PAID = { part: "partpaid", done: "paid", over: "overpaid", check: "paycheck" };
  // due = 정산서의 확정 지급예정액. 확정되기 전에는 미수금을 계산하지 않는다(null). 공제금액은 이미 정산금액에서 빠져 있어 다시 빼지 않는다
  function payment(s) {
    const due = num(s.settled) ? s.settled : null, paid = num(s.paid) ? s.paid : null, dead = ["canceled", "returned", "failed"].includes(s.status), sold = dead || ["draft", "plan"].includes(s.status) ? false : s.rows.some((r) => soldOf(r, s) > 0);
    const settle = due !== null ? "done" : dead ? "none" : sold || paid ? "wait" : "", pay = due === null ? (paid ? "check" : dead ? "none" : "") : s.status === "canceled" && !paid ? "none" : (paid || 0) > due ? "over" : due === 0 ? "none" : !paid ? "wait" : paid < due ? "part" : "done";
    return { due, paid, settle, pay, unpaid: due === null ? null : pay === "none" ? 0 : Math.max(0, due - (paid || 0)), over: pay === "over" ? paid - due : 0 };
  }
  // 나눠 들어온 입금. paid는 늘 누계라서 예전 화면과 예전 백업에서도 그대로 읽힌다. 내역의 합이 누계와 다르면 누계를 믿는다
  const paysOf = (s) => { const L = (s.pays || []).filter((p) => num(p.v)); return L.length && sum(L, (p) => p.v) === s.paid ? L : num(s.paid) ? [{ id: "first", v: s.paid, date: s.payDate || "", memo: "" }] : []; };
  const withPays = (s, L) => ({ ...s, pays: L, paid: L.length ? sum(L, (p) => p.v) : null, payDate: L.map((p) => p.date).filter(Boolean).sort().at(-1) || "" });
  const addPay = (s, { v, date = "", memo = "" }) => withPays(s, [...paysOf(s), { id: uid(), v, date, memo }]), dropPay = (s, id) => withPays(s, paysOf(s).filter((p) => p.id !== id));

  // ── 규격 한 줄. 무게를 모르면 null로 두고 kg 합계에서 빼며, 뺀 사실을 알린다 ──
  const kgOf = (r) => (r.wt > 0 ? (r.unit === "g" ? r.wt / 1000 : r.wt) : null);
  function soldOf(r, s) { if (OFF.includes(s.status) || NOSALE.includes(s.status)) return 0; if (!num(r.price) && !num(r.amount)) return 0; return num(r.sold) ? r.sold : r.boxes || 0; }
  function rowOf(r, s) {
    const off = OFF.includes(s.status), sent = off ? 0 : r.boxes || 0, sold = soldOf(r, s), kg = kgOf(r), calc = num(r.price) ? C.wonRound(sold * r.price) : null;
    const amount = sold ? (num(r.amount) ? r.amount : calc ?? 0) : 0, price = num(r.price) ? r.price : sold && num(r.amount) ? r.amount / sold : null;
    return { sent, sold, kg, sentKg: kg === null ? null : tidy(sent * kg), soldKg: kg === null ? null : tidy(sold * kg), amount, price, priced: num(r.price) || num(r.amount), gap: sold && num(r.amount) && calc !== null && Math.abs(r.amount - calc) >= 1 ? r.amount - calc : 0, ...left(r, s, sent, sold) };
  }
  // 보낸 상자 = 판매 확정 + 미판매 확정 + 미확정. 값이 없는 줄은 미판매 것이 아니라 아직 모르는 것이다
  function left(r, s, sent, sold) { if (!sent) return { unsold: 0, pending: 0 }; if (NOSALE.includes(s.status)) return { unsold: sent, pending: 0 }; if (!num(r.price) && !num(r.amount)) return { unsold: 0, pending: sent }; const pending = Math.min(r.pend || 0, sent - sold); return { unsold: tidy(sent - sold - pending), pending }; }
  function totals(s) {
    const L = s.rows.map((r) => rowOf(r, s)), sent = sum(L, (x) => x.sent), known = L.filter((x) => x.kg !== null), sold = sum(L, (x) => x.sold), amount = sum(L, (x) => x.amount), soldKg = tidy(sum(known, (x) => x.soldKg)), kinds = new Set(L.filter((x) => x.sold).map((x) => x.kg));
    const kgAmount = sum(known, (x) => x.amount), open = L.filter((x) => x.sent && !x.priced).length;
    return { rows: L, sent, sentKg: tidy(sum(known, (x) => x.sentKg)), sold, soldKg, amount, unsold: sum(L, (x) => x.unsold), pending: sum(L, (x) => x.pending), open, noKg: L.some((x) => x.sent && x.kg === null), perKg: soldKg ? kgAmount / soldKg : null, perBox: kinds.size === 1 && sold ? amount / sold : null, mixedWt: kinds.size > 1, adjust: sum(s.rows, (r) => r.adjust), gaps: L.filter((x) => x.gap).length };
  }

  // ── 비용. 4단계 계산기의 항목과 기준에 두 가지를 더했다: 자조금, '자조금을 뺀 금액의 %'(실제 정산에서 쓰는 순서) ──
  const LINES = { levy: ["자조금", -1, "rate"], ...C.LINES }, PER = { ...C.PER, rest: "자조금 공제 후 금액의 %" };
  const newLines = () => Object.entries(LINES).map(([key, [name, sign, per]]) => ({ key, name, sign, v: null, per }));
  // 상자당·kg당 비용은 보낸 물량에, 비율은 판매금액에 매긴다. 유찰돼도 운송비는 들었기 때문이다
  function costs(lines, t) {
    const out = [], missing = [], err = [], put = (l, per, gross) => { const amount = C.lineOf({ ...l, per }, t.sent, t.sent ? t.sentKg / t.sent : 0, gross); out.push({ key: l.key, name: l.name, sign: l.sign, per: l.per, amount }); return amount; };
    const use = (lines || []).filter((l) => { if (l.per === "none") return false; if (!num(l.v)) { missing.push(l.name); return false; } if (l.v < 0 || (["rate", "rest"].includes(l.per) && l.v >= 100)) { err.push(l.name); return false; } if (l.per === "kg" && t.noKg) { err.push(l.name + "(중량 미확인 규격 포함)"); return false; } return true; });
    const levy = sum(use.filter((l) => l.key === "levy"), (l) => put(l, l.per === "rest" ? "rate" : l.per, t.amount)); for (const l of use) if (l.key !== "levy") put(l, l.per === "rest" ? "rate" : l.per, l.per === "rest" ? t.amount - levy : t.amount);
    const deduct = sum(out.filter((x) => x.sign < 0), (x) => x.amount), add = sum(out.filter((x) => x.sign > 0), (x) => x.amount); return { lines: out, deduct, add, missing, err, any: out.length > 0 };
  }
  // 내 규격에 적어 둔 상자당 포장비·선별비. 같은 항목을 이 출하에 직접 적었으면 그 값을 쓰고 겹쳐 세지 않는다
  function specCosts(s) { if (OFF.includes(s.status)) return []; return [["packing", "cpack", "포장비"], ["sort", "csort", "선별비"]].flatMap(([key, f, name]) => { const v = sum(s.rows, (r) => (r.boxes || 0) * (r[f] || 0)); return v && !(s.costs?.expected || []).some((l) => l.key === key && num(l.v)) ? [{ key, name, sign: -1, v, per: "total" }] : []; }); }
  // 실수령액은 입금 → 정산 → 실제 비용 → 예상 비용 순으로 가장 확실한 값을 쓰고, 무엇을 썼는지 함께 돌려준다
  const BEST = { paid: "입금금액", settled: "정산금액", actual: "실제 비용으로 계산", expected: "예상금액" };
  function money(s, t = totals(s)) {
    const e = costs([...(s.costs?.expected || []), ...specCosts(s)], t), a = costs(s.costs?.actual, t), net = (c) => (c.any && !c.err.length ? t.amount - c.deduct + c.add + t.adjust : null), en = net(e), an = net(a), best = num(s.paid) ? ["paid", s.paid] : num(s.settled) ? ["settled", s.settled] : an !== null ? ["actual", an] : en !== null ? ["expected", en] : null;
    const use = a.any ? a : e, plan = an ?? en; if (!t.sold && best && ["actual", "expected"].includes(best[0]) && t.open) best.length = 0;
    return { gross: t.amount, adjust: t.adjust, expected: e, actual: a, expectedNet: t.open ? null : en, actualNet: an, best: best?.length ? { kind: best[0], text: BEST[best[0]], v: best[1], sure: ["paid", "settled"].includes(best[0]) } : null, use, settleGap: num(s.settled) && plan !== null ? s.settled - plan : null, payGap: num(s.paid) && num(s.settled) ? s.paid - s.settled : null, burden: t.amount && use.any ? (use.deduct / t.amount) * 100 : null };
  }
  // 정수 원을 무게대로 나눈다. 버린 원은 나머지가 큰 순서로 1원씩 주어 합이 늘 원래 금액과 같다
  function allocate(total, weights) {
    const W = sum(weights, (x) => x); if (!(W > 0)) return null; const sign = total < 0 ? -1 : 1, T = Math.abs(Math.round(total)), raw = weights.map((w) => (T * w) / W), out = raw.map(Math.floor); let left = T - sum(out, (x) => x);
    for (const i of raw.map((x, i) => [x - out[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map((x) => x[1])) { if (!left) break; out[i]++; left--; } return out.map((x) => x * sign || 0);
  }
  const ALLOC = { none: "나누지 않음", kg: "총중량 비례", box: "상자 수 비례", amount: "판매금액 비례", direct: "직접 나누기" };
  // 정산서에 없는 규격별 비용을 나눠 본 값이다. 확정 금액이 아니다
  function perRow(s, how, direct = {}) {
    const t = totals(s), m = money(s, t); if (how === "none" || !m.use.any || (how === "kg" && t.noKg)) return null; const cost = m.use.deduct - m.use.add - m.adjust, parts = how === "direct" ? s.rows.map((r) => Math.round(direct[r.id] || 0)) : allocate(cost, t.rows.map((x) => (how === "kg" ? x.sentKg : how === "box" ? x.sent : x.amount))); if (!parts) return null;
    return { cost, left: cost - sum(parts, (x) => x), rows: s.rows.map((r, i) => ({ id: r.id, cost: parts[i], net: t.rows[i].amount - parts[i], perBox: t.rows[i].sold ? (t.rows[i].amount - parts[i]) / t.rows[i].sold : null })) };
  }

  // ── 재출하. 처음 보낸 물량은 처음 기록에서만 출하량으로 센다. 재출하한 기록은 판매만 더한다 ──
  const kids = (s, all) => all.filter((x) => x.parent === s.id && !x.deleted);
  const leftover = (s, all) => totals(s).unsold - sum(kids(s, all).filter((x) => !OFF.includes(x.status)), (x) => totals(x).sent);
  // 줄마다 따로 센다. from은 처음 기록의 어느 줄에서 온 물량인지. 옛 기록은 같은 규격의 줄을 찾아 쓴다
  const specOf = (s, r) => JSON.stringify([r.variety || s.variety || "", kgOf(r), r.pgrade || "", r.grade || "", r.size || "", r.pack || ""]);
  const fromOf = (k, r, p) => r.from || p.rows.find((x) => specOf(p, x) === specOf(k, r))?.id || "";
  // 처음 기록 p의 줄마다: 미판매 상자, 이미 재출하 상자. lost는 처음 기록에서 짝을 못 찾은 재출하한 상자
  function allotted(p, all, skip = "") { const t = totals(p), o = { rows: Object.fromEntries(p.rows.map((r, i) => [r.id, { unsold: t.rows[i].unsold, used: 0 }])), lost: 0 }; for (const k of kids(p, all)) { if (k.id === skip || OFF.includes(k.status)) continue; for (const r of k.rows) { if (!(r.boxes > 0)) continue; const x = o.rows[fromOf(k, r, p)]; if (x) x.used += r.boxes; else o.lost += r.boxes; } } return o; }
  const nameRow = (r) => [r.wt ? r.wt + r.unit : "", r.pgrade || r.grade, r.size].filter(Boolean).join(" ") || "규격 미입력 행";
  // 처음 기록보다 많이 재출하한 곳. 저장·수정·복구·가져오기에서 모두 이 하나로 본다
  function overAllotted(p, all) { const a = allotted(p, all); return p.rows.filter((r) => a.rows[r.id].used > a.rows[r.id].unsold).map((r) => `${nameRow(r)}: 미판매 ${a.rows[r.id].unsold}상자보다 많은 ${a.rows[r.id].used}상자를 재출하했습니다`).concat(a.lost ? [`최초 출하내역에 없는 규격 ${a.lost}상자가 재출하 내역에 있습니다`] : []); }
  const resendBroken = (ships) => { const by = new Map(); for (const k of ships) if (k.parent && !k.deleted) by.has(k.parent) ? by.get(k.parent).push(k) : by.set(k.parent, [k]); return ships.filter((s) => !s.deleted && by.has(s.id)).flatMap((p) => overAllotted(p, by.get(p.id))); };
  // 지울 수 없는 까닭: 재출하한 기록이 남아 있으면 처음 물량이 출하량에서 사라진다
  const trashBlock = (ids, all) => all.filter((s) => ids.includes(s.id) && kids(s, all).some((k) => !ids.includes(k.id) && !OFF.includes(k.status))).length ? "재출하 내역이 연결된 최초 출하입니다. 재출하 내역을 먼저 삭제하거나 취소해 주세요" : "";
  const restoreBlock = (ids, all) => { const x = all.map((s) => (ids.includes(s.id) ? { ...s, deleted: "" } : s)); for (const s of x) if (ids.includes(s.id) && s.parent) { const p = x.find((y) => y.id === s.parent); if (p?.deleted) return "최초 출하내역이 휴지통에 있습니다. 최초 출하내역을 먼저 복구해 주세요"; const o = p ? overAllotted(p, x) : []; if (o.length) return `복구하면 재출하 물량이 미판매 물량을 초과합니다. ${o[0]}`; } return ""; };

  // ── 작기 ──
  const inSeason = (z, s) => { const d = baseDay(s); return isDay(d) && d >= z.start && (!z.end || d <= z.end) && (!z.item || z.item === s.item) && (!z.farm || !s.farm || z.farm === s.farm); };
  const suggest = (s, seasons) => seasons.filter((z) => !z.deleted && inSeason(z, s) && (!z.variety || !s.rows.length || !s.rows.some((r) => r.variety) || s.rows.some((r) => r.variety === z.variety)));
  // 농장이 다른 작기·재배동이 한 거래에 붙지 않게 한다. 농장을 정하지 않은 작기·재배동은 어느 농장과도 쓸 수 있다
  function farmMix(s, { farms = [], seasons = [], houses = [] }) {
    if (!s.farm) return []; const name = (id) => farms.find((f) => f.id === id)?.name || "삭제된 농장", bad = (x, t) => (x?.farm && x.farm !== s.farm ? [`${t} '${x.name}'은(는) '${name(x.farm)}' 농장에 속합니다`] : []);
    return [...bad(seasons.find((z) => z.id === s.season), "작기"), ...[...new Set([...(s.houses || []), ...s.rows.map((r) => r.house).filter(Boolean)])].flatMap((h) => bad(houses.find((x) => x.id === h), "재배동"))];
  }
  const seasonName = (item, start) => (+start.slice(5, 7) >= 7 ? `${start.slice(0, 4)}~${+start.slice(0, 4) + 1} ${item} 작기` : `${start.slice(0, 4)}년 ${+start.slice(5, 7) <= 5 ? "봄 " : ""}${item}`);
  // 비교할 두 구간. 진행 중인 것과 끝난 것을 통째로 비교하지 않도록 지난 날 수를 맞춘다. whole은 맞추지 않은 비교라는 표시
  function periods(mode, { today, season, before, from, to, first = {} }) {
    const y = today.slice(0, 4), pair = (a, b, c, d, note = "") => ({ now: [a, b], then: [c, d], note });
    if (mode === "year") return pair(`${y}-01-01`, today, `${+y - 1}-01-01`, addYears(today, -1), "두 해 모두 1월 1일부터 오늘 날짜까지");
    if (mode === "month") return pair(today.slice(0, 8) + "01", today, addYears(today.slice(0, 8) + "01", -1), addYears(today, -1), "이번 달과 지난해 같은 달의 같은 날짜까지");
    if (mode === "custom") return from && to && from <= to ? pair(from, to, addYears(from, -1), addYears(to, -1), "선택한 기간과 지난해 같은 기간") : null;
    if (!season || !before) return null; const end = (z) => (z.end && z.end < today ? z.end : today);
    if (mode === "season") { const live = !season.end || season.end >= today; return { ...pair(season.start, end(season), before.start, end(before), live ? "진행 중인 작기와 종료된 작기의 총액이므로 직접 비교하기 어렵습니다" : "두 작기 전체"), whole: live }; }
    const a = mode === "harvest" ? season.harvest || first[season.id] : season.start, c = mode === "harvest" ? before.harvest || first[before.id] : before.start; if (!a || !c) return null; const n = gap(a, end(season)); if (n < 0) return null;
    return pair(a, addDays(a, n), c, addDays(c, n), `${mode === "harvest" ? "첫 수확" : "작기 시작"}부터 ${n + 1}일째까지`);
  }

  // ── 묶어 보기. 규격 한 줄을 한 줄로 펴고, 분석 결과(시장 기준)를 붙인다 ──
  const live = (s) => !s.deleted && !OFF.includes(s.status);
  function explode(ships, ana = {}) {
    const out = []; for (const s of ships) { if (!live(s)) continue; const t = totals(s), a = ana[s.id]?.last?.rows || {}; s.rows.forEach((r, i) => out.push({ s, r, ...t.rows[i], day: baseDay(s), again: !!s.parent, variety: r.variety || s.variety || "", house: r.house || (s.houses?.length === 1 ? s.houses[0] : s.houses?.length ? "mixed" : ""), bench: a[r.id]?.state === "ok" ? a[r.id] : null })); }
    return out;
  }
  function add(rows) {
    const known = rows.filter((x) => x.kg !== null), fresh = rows.filter((x) => !x.again), b = rows.filter((x) => x.bench && x.sold), amount = sum(rows, (x) => x.amount), soldKg = tidy(sum(known, (x) => x.soldKg)), exp = sum(b, (x) => x.bench.expected), act = sum(b, (x) => x.bench.actual), wts = new Set(rows.filter((x) => x.sold).map((x) => x.kg)), sold = sum(rows, (x) => x.sold);
    return { ships: new Set(rows.map((x) => x.s.id)).size, sent: sum(fresh, (x) => x.sent), sentKg: tidy(sum(fresh, (x) => x.sentKg)), sold, soldKg, amount, perKg: soldKg ? sum(known, (x) => x.amount) / soldKg : null, perBox: wts.size === 1 && sold ? amount / sold : null, noKg: known.length < rows.length, expected: exp, actual: act, diff: b.length ? act - exp : null, pct: exp ? (act / exp - 1) * 100 : null, cover: amount ? (act / amount) * 100 : null, coverBox: sold ? (sum(b, (x) => x.sold) / sold) * 100 : null };
  }
  // 출하 건 단위의 정산. 실수령액을 모르는 건은 0원으로 치지 않고 따로 센다
  // 진행 중인 작기 전부. 농장이 둘이면 작기도 둘이 함께 진행된다
  const current = (seasons, today) => seasons.filter((z) => z.start <= today && (!z.end || z.end >= today)).sort((a, b) => (a.start < b.start ? 1 : -1));
  function settled(ships) {
    const o = { settled: 0, settledN: 0, paid: 0, paidN: 0, wait: 0, waitN: 0, unpaid: 0, unpaidN: 0, partN: 0, over: 0, overN: 0, checkN: 0, net: 0, netKg: 0, netGross: 0, netN: 0, loose: 0, unknown: 0, deduct: 0, add: 0, lines: {} };
    for (const s of ships) { if (!live(s)) continue; const t = totals(s), m = money(s, t); if (num(s.settled)) { o.settled += s.settled; o.settledN++; } if (num(s.paid)) { o.paid += s.paid; o.paidN++; }
      if (t.sold && !num(s.settled) && !num(s.paid)) { o.wait += t.amount; o.waitN++; } const p = payment(s); if (p.unpaid) { o.unpaid += p.unpaid; o.unpaidN++; } if (p.pay === "part") o.partN++; if (p.over) { o.over += p.over; o.overN++; } if (p.pay === "check") o.checkN++;
      if (m.best && t.sold) { o.net += m.best.v; o.netN++; o.netGross += t.amount; if (!t.noKg) { o.netKg += t.soldKg; o.netForKg = (o.netForKg || 0) + m.best.v; } if (!m.best.sure) o.loose++; } else if (t.sold) o.unknown++;
      if (t.sold) for (const l of m.use.lines) { const x = (o.lines[l.key + l.name] ||= { name: l.name, sign: l.sign, v: 0 }); x.v += l.amount; if (l.sign < 0) o.deduct += l.amount; else o.add += l.amount; } }
    o.perKg = o.netKg ? o.netForKg / o.netKg : null; return o;
  }
  const KEYS = { day: (x) => x.day, week: (x) => week(x.day), month: (x) => x.day.slice(0, 7), year: (x) => x.day.slice(0, 4), season: (x) => x.s.season || "", house: (x) => x.house, item: (x) => x.s.itemName, variety: (x) => x.variety, spec: (x) => [x.kg === null ? "중량 미확인" : x.kg + "kg", x.r.grade, x.r.size, x.r.pack].filter(Boolean).join(" "), grade: (x) => x.r.grade || "", size: (x) => x.r.size || "", pack: (x) => x.r.pack || "", wt: (x) => (x.kg === null ? "" : x.kg + "kg"), market: (x) => x.s.marketName || "", corp: (x) => [x.s.marketName, x.s.corpName].filter(Boolean).join(" "), farm: (x) => x.s.farm || "",
    pspec: (x) => packText(x.r, x.kg), pgrade: (x) => x.r.pgrade || "", tiers: (x) => (x.r.tiers ? x.r.tiers + "단" : ""), array: (x) => (x.r.nx && x.r.ny ? `${x.r.nx}×${x.r.ny}` : ""), packg: (x) => (x.r.packG ? x.r.packG + "g" : "") };
  // 농가가 실제로 담은 규격. 크기 코드(35내 등)로 바꾸지 않는다. 낱개 수는 1단이고 배열과 팩 수량을 모두 알 때만 센다
  const packText = (r, kg = kgOf(r)) => { const p = [r.nx && r.ny ? `${r.nx}×${r.ny}` : "", r.tiers ? r.tiers + "단" : "", r.packG && r.packs ? `${r.packG}g×${r.packs}팩` : r.packs ? r.packs + "팩" : r.packG ? r.packG + "g팩" : ""].filter(Boolean); return r.specName || p.length || r.pgrade ? [kg ? kg + "kg" : "", r.pgrade, ...p].filter(Boolean).join(" ") : ""; };
  const fruits = (r) => (r.tiers === 1 && r.nx > 0 && r.ny > 0 && r.packs > 0 ? r.nx * r.ny * r.packs : null);
  function group(rows, by) { const m = new Map(); for (const x of rows) { const k = KEYS[by](x); m.has(k) ? m.get(k).push(x) : m.set(k, [x]); } return [...m].map(([key, list]) => ({ key, list, ...add(list), ships: new Set(list.map((x) => x.s.id)).size, ids: new Set(list.map((x) => x.s)) })); }

  // ── 같은 출하를 두 번 적었는지. 막지 않고 알리기만 한다 ──
  const rowKey = (s, r) => [r.variety || s.variety || "", kgOf(r), r.grade || "", r.size || "", r.pack || "", r.boxes, num(r.price) ? r.price : num(r.amount) && r.boxes ? r.amount / r.boxes : ""].join("|"), headKey = (s) => [baseDay(s), s.market || s.marketName || "", s.corp || s.corpName || "", s.item || s.itemName || ""].join("|");
  function duplicates(s, all) {
    const mine = s.rows.filter((r) => r.boxes > 0).map((r) => rowKey(s, r)), out = []; if (!mine.length) return out; const h = headKey(s);
    for (const o of all) { if (o.id === s.id || o.deleted || o.status === "draft" || (s.parent && s.parent === o.id) || headKey(o) !== h) continue; const left = o.rows.map((r) => rowKey(o, r)); let n = 0; for (const k of mine) { const i = left.indexOf(k); if (i >= 0) { left.splice(i, 1); n++; } } if (n) out.push({ ship: o, same: n, of: mine.length, all: n === mine.length && n === o.rows.length }); }
    return out.sort((a, b) => b.same - a.same);
  }

  // ── 저장 전 확인. error는 저장을 막고 warn은 알리기만 한다 ──
  function check(s, all = [], today = "") {
    const error = [], warn = [], day = { shipDate: "출하일", expectDate: "예상 경매일", auctionDate: "경매일", settleDate: "정산일", payDate: "입금일" };
    for (const [k, n] of Object.entries(day)) if (s[k] && !isDay(s[k])) error.push(`${n}의 날짜가 올바르지 않습니다`); if (s.expectDate && s.shipDate && s.expectDate < s.shipDate) warn.push("예상 경매일이 출하일보다 앞섭니다"); if (!s.shipDate && !s.auctionDate) error.push("출하일 또는 경매일을 입력해 주세요"); if (!s.itemName) error.push("품목을 선택해 주세요");
    for (const [k, n] of [["settled", "정산금액"], ["paid", "입금금액"]]) if (num(s[k]) && s[k] < 0) error.push(`${n}에 음수를 입력할 수 없습니다`);
    const r = s.rows.filter((x) => x.boxes || x.price || x.amount); if (!r.length && s.status !== "draft") error.push("상자 수를 1행 이상 입력해 주세요");
    s.rows.forEach((x, i) => { const at = `${i + 1}번째 행`; if ((num(x.price) || num(x.amount)) && !(x.boxes > 0)) error.push(`${at}: 상자 수가 입력되지 않았습니다`); for (const [k, n] of [["boxes", "상자 수"], ["price", "단가"], ["amount", "금액"], ["wt", "중량"], ["sold", "판매 상자 수"]]) if (num(x[k]) && x[k] < 0) error.push(`${at}: ${n}에 음수를 입력할 수 없습니다`); if (num(x.boxes) && !Number.isInteger(x.boxes)) warn.push(`${at}: 상자 수가 정수가 아닙니다`); if (num(x.sold) && x.sold > (x.boxes || 0)) error.push(`${at}: 판매 상자 수가 출하 상자 수보다 많습니다`); if (x.boxes && !kgOf(x)) warn.push(`${at}: 중량이 없어 kg 합계에서 빠집니다`); });
    const t = totals(s); if (t.gaps) warn.push(`${t.gaps}개 행은 단가×상자 수와 금액이 다릅니다. 입력한 금액을 사용합니다`); if (s.auctionDate && s.shipDate && s.auctionDate < s.shipDate) warn.push("경매일이 출하일보다 앞섭니다"); if (s.shipDate && s.auctionDate && gap(s.shipDate, s.auctionDate) > 7) warn.push("출하일과 경매일의 차이가 7일을 초과합니다"); if (t.sold && !s.auctionDate) warn.push("실제 경매일이 없어 시장가격과 비교할 수 없습니다"); if (today && s.auctionDate > today && t.sold) warn.push("경매일이 오늘 이후인데 단가가 입력되어 있습니다"); if (s.settleDate && s.auctionDate && s.settleDate < s.auctionDate) warn.push("정산일이 경매일보다 앞섭니다"); if (s.payDate && s.settleDate && s.payDate < s.settleDate) warn.push("입금일이 정산일보다 앞섭니다");
    if (s.parent) { const p = all.find((x) => x.id === s.parent); if (p) { const left = leftover(p, all.filter((x) => x.id !== s.id)); if (t.sent > left) warn.push(`재출하한 ${t.sent}상자가 최초 출하내역의 미판매 수량 ${left}상자보다 많습니다`); if (!OFF.includes(s.status)) for (const x of overAllotted(p, [...all.filter((y) => y.id !== s.id), s])) error.push(`${x}. 추가로 출하한 물량은 별도 출하내역으로 등록해 주세요`); } }
    if (kids(s, all).length) for (const x of overAllotted(s, all.filter((y) => y.id !== s.id))) error.push(`이미 재출하 내역이 있습니다. ${x}`);
    s.rows.forEach((x, i) => { if (num(x.pend) && x.pend < 0) error.push(`${i + 1}번째 행: 미확정 상자 수에 음수를 입력할 수 없습니다`); if (num(x.pend) && x.pend > (x.boxes || 0) - soldOf(x, s)) error.push(`${i + 1}번째 행: 미확정 상자가 남은 상자보다 많습니다`); if (x.packs && x.packG && kgOf(x) && Math.abs((x.packs * x.packG) / 1000 - kgOf(x)) > 0.001) warn.push(`${i + 1}번째 행: 팩당 ${x.packG}g × ${x.packs}팩이 상자 중량 ${kgOf(x)}kg과 다릅니다`); });
    return { error, warn };
  }

  // ── 시장 비교 ──
  // 같은 이름의 코드를 그날 표에서 찾는다. 시장자료에 없는 이름이면 넓히지 않고 '비교할 거래 없음'이 된다
  const byName = (t, dim, name) => t.col[dim].v.filter((v, j) => t.col[dim].names[j] === name), byKg = (t, kg) => t.col.wt.v.filter((v, j) => t.kg[j] !== null && Math.abs(t.kg[j] - kg) < 1e-9);
  const WIDE = { corp: "같은 시장의 전체 법인", size: "크기 조건 제외", pack: "포장 조건 제외", market: "다른 시장과 비교" };
  // wide = {corp, size, pack: true, market: 시장코드}. 사용자가 고른 것만 푼다
  function benchRow(s, r, t, wide = {}) {
    const x = rowOf(r, s); if (!x.sold || x.price === null) return { state: "unsold" }; const need = [], vr = r.variety || s.variety, market = wide.market || s.market;
    if (!vr) need.push("품종"); if (!market) need.push("시장"); if (!s.corp && !wide.corp && !wide.market) need.push("법인"); if (x.kg === null) need.push("중량"); if (!r.grade) need.push("등급"); if (!s.trade) need.push("거래 방식"); if (need.length) return { state: "need", need };
    if (!t || !benchDay(s)) return { state: "wait", ...(!benchDay(s) && { nodate: true }) };
    const cond = { variety: byName(t, "variety", vr), market: [market], wt: byKg(t, x.kg), grade: byName(t, "grade", r.grade), trade: [s.trade] }, loose = []; if (!wide.corp && !wide.market) cond.corp = [s.corp]; else loose.push("법인");
    for (const [k, n] of [["size", "크기"], ["pack", "포장"]]) if (r[k] && !wide[k]) cond[k] = byName(t, k, r[k]); else loose.push(n);
    if (Object.values(cond).some((v) => !v.length)) return { state: "none", cond, loose, trades: 0 };
    const p = C.position(C.pick([t], cond), x.price); if (p.error) return { state: "none", cond, loose, trades: 0 }; const m = p.stats, few = m.trades < MIN;
    return { state: few ? "few" : "ok", cond, loose, wide, trades: m.trades, boxes: m.qty, avg: m.perPack, median: m.pack.median, q10: m.pack.q10, q90: m.pack.q90, min: m.pack.min, max: m.pack.max, price: x.price, diff: p.diff, pct: p.diffPct, medianDiff: p.diffMedian, byTrades: p.byTrades, byBoxes: p.byBoxes, sold: x.sold, expected: m.perPack * x.sold, actual: x.price * x.sold, shift: m.shift || 0, bad: m.badValid };
  }
  // table = 그 품목·경매일의 시장자료(없으면 null), days = index.json의 날짜 상태
  function bench(s, table, day, wides = {}) {
    const rows = {}; for (const r of s.rows) rows[r.id] = benchRow(s, r, table, wides[r.id]); const L = Object.values(rows), ok = L.filter((x) => x.state === "ok"), total = totals(s).amount, expected = sum(ok, (x) => x.expected), actual = sum(ok, (x) => x.actual), wait = L.some((x) => x.state === "wait");
    return { day: baseDay(s), state: wait ? "wait" : ok.length ? "ok" : "none", ver: day?.sig || "", settled: !!day?.settled, rows, comparable: ok.length, of: L.filter((x) => x.state !== "unsold").length, expected, actual, diff: ok.length ? actual - expected : null, pct: expected ? (actual / expected - 1) * 100 : null, cover: total ? Math.min(100, (actual / total) * 100) : null };
  }
  // 기록에서 비교에 쓰이는 부분만의 도장. 메모를 고쳤다고 다시 분석하지 않는다
  const stamp = (s) => JSON.stringify([benchDay(s), s.item, s.market, s.corp, s.trade, s.variety || "", s.status, s.rows.map((r) => [r.id, r.variety || "", r.wt, r.unit, r.grade, r.size, r.pack, r.boxes, r.sold, r.price, r.amount])]);
  // 처음 결과는 그대로 두고 달라질 때마다 이유를 적는다. 사용자가 적은 가격과 수량은 여기서 바뀌지 않는다
  function analyzed(old, s, res, at, wides = old?.wides || {}) {
    const cur = { at, mark: stamp(s), wides: JSON.stringify(wides), ...res }, base = { id: s.id, wides }; if (!old?.last) return { ...base, first: res.state === "wait" ? null : cur, last: cur, log: [] };
    const p = old.last, same = p.state === cur.state && Math.abs((p.expected || 0) - (cur.expected || 0)) < 0.5 && Math.abs((p.actual || 0) - (cur.actual || 0)) < 0.5 && p.comparable === cur.comparable; if (same) return { ...old, ...base, first: old.first || (cur.state === "wait" ? null : cur), last: cur };
    const why = cur.state === "wait" && !benchDay(s) ? "실제 경매일이 없어 비교를 멈춤" : p.state === "wait" ? "시장자료가 수집됨" : p.mark !== cur.mark ? "출하내역을 수정함" : p.wides !== cur.wides ? "비교 범위를 바꿈" : p.ver !== cur.ver ? "시장자료가 정정됨" : "계산 방법이 바뀜";
    return { ...base, first: old.first || (cur.state === "wait" ? null : cur), last: cur, log: [...(old.log || []), { at, why, ver: [p.ver, cur.ver], expected: [p.expected, cur.expected], actual: [p.actual, cur.actual], diff: [p.diff, cur.diff], pct: [p.pct, cur.pct] }].slice(-30) };
  }
  // 두 기간의 같은 규격끼리: 시장이 얼마나 움직였고 내 가격이 얼마나 움직였는지. 무게는 두 기간의 판매 상자 합
  function relative(before, after) {
    const key = (x) => JSON.stringify([x.s.item, x.variety, x.s.market, x.s.corp, x.s.trade, KEYS.spec(x)]), side = (l) => { const m = new Map(); for (const x of l) if (x.bench && x.sold) { const o = m.get(key(x)) || { n: 0, mine: 0, mkt: 0 }; o.n += x.sold; o.mine += x.bench.actual; o.mkt += x.bench.expected; m.set(key(x), o); } return m; }, a = side(before), b = side(after); let p = 0, q = 0, u = 0, v = 0, n = 0;
    for (const [k, y] of b) { const x = a.get(k); if (!x) continue; const w = x.n + y.n; p += (w * x.mine) / x.n; q += (w * y.mine) / y.n; u += (w * x.mkt) / x.n; v += (w * y.mkt) / y.n; n++; }
    return n ? { specs: n, mine: (q / p - 1) * 100, market: (v / u - 1) * 100, gap: ((q / p) / (v / u) - 1) * 100 } : null;
  }

  // ── 기록 하나를 말로. 계산된 값만 쓰고 원인·품질을 짐작하지 않는다 ──
  const w0 = (x) => Math.round(x).toLocaleString("ko"), kgText = (x) => x.toLocaleString("ko", { maximumFractionDigits: 2 });
  // 바로 아래에 같은 수치의 표가 있는 화면(brief)에서는 출하량과 판매금액을 되풀이하지 않는다
  function say(s, a, today = "", brief = false) {
    const t = totals(s), L = [], when = !today || baseDay(s) === today ? "오늘" : `${+baseDay(s).slice(5, 7)}월 ${+baseDay(s).slice(8)}일`; if (!t.sent) return ["출하량이 입력되지 않았습니다."]; if (!brief) L.push(`${when} 총 ${w0(t.sent)}상자${t.sentKg ? `, ${kgText(t.sentKg)}kg` : ""}을 출하했습니다.`); if (t.noKg) L.push("중량이 확인되지 않은 규격은 총중량에서 제외했습니다.");
    if (!brief && t.pending && t.sold) L.push(`결과 미확인 ${w0(t.pending)}상자가 있습니다.`); if (!t.sold) { L.push(t.open ? "낙찰단가를 입력하면 시장가격과 비교합니다." : "판매된 물량이 없습니다."); return L; } if (!brief) L.push(`판매금액은 ${w0(t.amount)}원입니다.`); if (t.open) L.push(`단가가 입력되지 않은 ${t.open}개 행은 판매금액에서 제외되어 있습니다.`);
    if (!s.auctionDate) L.push("실제 경매일을 입력하면 해당 날짜의 시장가격과 비교합니다."); else if (!a || a.state === "wait") L.push("이 날짜의 시장자료가 아직 없습니다. 수집되면 자동으로 비교합니다."); else if (a.diff === null) L.push("같은 조건의 시장 거래가 부족하여 비교할 수 없습니다.");
    else { L.push(`같은 조건의 시장 평균보다 ${Math.abs(a.diff) < 1 ? "같은 금액입니다." : `${w0(Math.abs(a.diff))}원(${Math.abs(a.pct).toFixed(1)}%) ${a.diff > 0 ? "더" : "덜"} 받았습니다.`}`); if (a.cover < 99.5) L.push(`비교에 포함된 금액은 전체의 ${a.cover.toFixed(0)}%입니다.`); }
    return L;
  }

  // ── 새 기록과 복사 ──
  const uid = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : "x" + Date.now().toString(36) + Math.random().toString(36).slice(2, 12));
  const blankRow = (o = {}) => ({ id: uid(), variety: "", grade: "", size: "", wt: null, unit: "kg", pack: "", boxes: null, sold: null, price: null, amount: null, adjust: null, house: "", memo: "", ...ROW2(), ...o });
  // 2판에서 더한 칸. pgrade~specName은 농가가 적는 실제 포장, pub은 대조해 확인한 경매내역의 값, prices는 단가 변경 이력, links는 연결한 거래
  const PACKF = ["pgrade", "tiers", "packG", "packs", "nx", "ny", "specId", "specName", "cpack", "csort"], ROW2 = () => ({ pgrade: "", tiers: null, packG: null, packs: null, nx: null, ny: null, specId: "", specName: "", cpack: null, csort: null, pend: null, from: "", pub: null, buyer: "", prices: [], links: [] }), packOf = (r) => Object.fromEntries(PACKF.map((k) => [k, r[k]]));
  const blank = (o = {}) => ({ id: uid(), v: V, slip: "", expectDate: "", todo: [], shipDate: "", auctionDate: "", settleDate: "", payDate: "", farm: "", season: "", houses: [], item: "", itemName: "", variety: "", market: "", marketName: "", corp: "", corpName: "", trade: "경매", status: "auto", memo: "", ref: "", source: "직접", batch: "", parent: "", rows: [blankRow()], costs: { expected: [], actual: [] }, settled: null, paid: null, pays: [], alloc: "none", direct: {}, created: "", updated: "", deleted: "", ...o });
  // 복사하면 시장·규격만 온다. 날짜, 상자 수, 단가, 정산 값은 비운다
  const copy = (s) => blank({ ...structuredClone(s), id: uid(), v: V, slip: "", expectDate: "", todo: [], shipDate: "", auctionDate: "", settleDate: "", payDate: "", status: "auto", memo: "", ref: "", source: "복사", batch: "", parent: "", settled: null, paid: null, pays: [], alloc: s.alloc === "direct" ? "none" : s.alloc, direct: {}, created: "", updated: "", deleted: "", costs: { expected: structuredClone(s.costs?.expected || []), actual: [] }, rows: s.rows.map((r) => blankRow({ variety: r.variety, grade: r.grade, size: r.size, wt: r.wt, unit: r.unit, pack: r.pack, house: r.house, ...packOf(r) })) });
  // 팔리지 않은 줄만 다시 보낸다
  function resend(s) { const t = totals(s), c = copy(s); c.parent = s.id; c.source = "재출하"; c.rows = s.rows.map((r, i) => [r, t.rows[i]]).filter(([, x]) => x.unsold > 0).map(([r, x]) => blankRow({ from: r.id, ...packOf(r), variety: r.variety, grade: r.grade, size: r.size, wt: r.wt, unit: r.unit, pack: r.pack, house: r.house, boxes: x.unsold })); return c; }
  const templateOf = (s, name) => { const c = copy(s); return { id: uid(), name, item: c.item, itemName: c.itemName, variety: c.variety, market: c.market, marketName: c.marketName, corp: c.corp, corpName: c.corpName, trade: c.trade, farm: c.farm, houses: c.houses, costs: c.costs, rows: c.rows }; };

  // ── 단가 변경 이력. 지금 쓰는 값은 늘 r.price 하나이고, prices는 앞뒤 사정을 남길 뿐이라 매출에 두 번 들어가지 않는다 ──
  const REASON = "미확인";
  // 새 가격을 적용한다. late=false면 먼저 온 문자로 보고 지난 값에만 넣는다. 금액을 따로 적어 둔 줄은 새 금액을 받거나 비운다
  function reprice(r, price, { src = "문자", at = "", why = REASON, late = true, amount = null } = {}) {
    const P = r.prices?.length ? r.prices : num(r.price) ? [{ v: r.price, src: "이전 입력값", at: "", why: "" }] : [], e = { v: price, src, at, why };
    if (!late) return { ...r, prices: P.some((x) => x.v === price) ? P : [e, ...P] }; if (num(r.price) && r.price === price) return { ...r, prices: P }; return { ...r, price, amount, prices: [...P, e] };
  }
  function priceView(r) { const P = r.prices || [], cur = num(r.price) ? r.price : null, first = P.length ? P[0].v : cur, n = num(r.sold) ? r.sold : r.boxes || 0, last = (s) => P.filter((x) => x.src === s).at(-1)?.v ?? null; return { first, current: cur, revised: P.length > 1 && cur !== first, times: Math.max(0, P.length - 1), sms: last("문자"), origin: r.pub?.price ?? null, realtime: r.pub?.first ?? null, settled: last("정산서"), firstAmount: num(first) ? first * n : null, amount: num(cur) ? cur * n : null, diff: num(cur) && num(first) ? (cur - first) * n : null, at: P.length > 1 ? P.at(-1).at : "", src: P.at(-1)?.src || "", why: P.length > 1 ? P.at(-1).why || REASON : "", list: P }; }

  // ── 문자 한 통과 있던 기록 맞추기 ──
  const lineKey = (s, r) => `${r.variety || s.variety || ""}|${soldOf(r, s) || r.boxes}`;      // 문자에는 판매 상자만 온다
  // 같은 경매일·법인·품목에 수량 구성이 같고 일부 가격만 다른 기록. 저절로 고치지 않고 후보로만 돌려준다
  function revisions(msg, all) {
    const out = []; for (const o of all) { if (o.deleted || o.id === msg.id || OFF.includes(o.status) || headKey(o) !== headKey(msg)) continue; const A = msg.rows.filter((r) => r.boxes > 0), B = o.rows.filter((r) => r.boxes > 0 && num(r.price)); if (!A.length || A.length !== B.length) continue;
      const left = [...B], pairs = [], g = (r) => r.grade || r.pgrade || "", take = (a, f) => { const i = left.findIndex(f); if (i < 0) return false; pairs.push([a, left.splice(i, 1)[0]]); return true; }, same = (a) => (b) => lineKey(o, b) === lineKey(msg, a) && g(a) === g(b), rest = A.filter((a) => !take(a, (b) => same(a)(b) && b.price === a.price)); const vague = rest.some((a, i) => rest.some((b, j) => i !== j && same(a)(b))); if (!rest.every((a) => take(a, same(a)))) continue;
      const changed = pairs.filter(([a, b]) => a.price !== b.price); if (!changed.length || changed.length === pairs.length && pairs.length > 2) continue; const old = totals(o).amount, now = old + sum(changed, ([a, b]) => (a.price - b.price) * soldOf(b, o));
      out.push({ ship: o, vague, known: changed.every(([a, b]) => (b.prices || []).some((p) => p.v === a.price)), changes: changed.map(([a, b]) => ({ row: b.id, boxes: soldOf(b, o), was: b.price, now: a.price, diff: (a.price - b.price) * soldOf(b, o) })), was: old, now, diff: now - old }); }
    return out.sort((a, b) => a.changes.length - b.changes.length);
  }
  // 이미 반영한 문자를 다시 붙인 것. 문자에 없는 중량은 비교하지 않는다
  function repeats(msg, all) { const k = (s) => s.rows.filter((r) => r.boxes > 0 && num(r.price)).map((r) => `${lineKey(s, r)}|${r.grade || ""}|${r.price}`).sort().join(), m = k(msg); return !m ? [] : all.filter((o) => !o.deleted && o.id !== msg.id && !OFF.includes(o.status) && headKey(o) === headKey(msg) && k(o) === m).map((ship) => ({ ship, same: msg.rows.length, of: msg.rows.length, all: true })); }
  const revise = (s, changes, o) => ({ ...s, rows: s.rows.map((r) => { const c = changes.find((x) => x.row === r.id); return c ? reprice(r, c.now, o) : r; }), todo: (s.todo || []).filter((t) => t.kind !== "price") });
  // 이 문자의 결과를 기다리는 전표. 시장·법인·품목이 어긋나면 넣지 않는다. 상자 수가 많이 맞는 순서. 덜 팔렸을 수 있는 전표(hit 0)도 뒤에 붙인다
  function slipsFor(msg, all, days = 3) {
    const d = msg.auctionDate; return all.filter((o) => { if (o.deleted || OFF.includes(o.status) || o.id === msg.id || !totals(o).open) return false; for (const k of ["market", "corp", "item"]) if (o[k] && msg[k] && o[k] !== msg[k]) return false; if (o.itemName && msg.itemName && o.itemName !== msg.itemName) return false; const e = matchDay(o); return !d || (e ? e === d : o.shipDate && o.shipDate <= d && gap(o.shipDate, d) <= days); })
      .map((o) => { const p = pairRows(msg.rows, o.rows.filter((r) => r.boxes > 0 && !num(r.price)), o); return { ship: o, pairs: p, hit: p.filter((x) => x.rows.length).length, exact: p.every((x) => x.sure) }; }).filter((x) => x.hit || msg.rows.some((l) => x.ship.rows.some((r) => !num(r.price) && r.boxes > l.boxes))).sort((a, b) => b.hit - a.hit || +b.exact - +a.exact);
  }
  // 문자 줄마다 전표의 어느 줄인지. 한 줄 = 한 줄, 여러 줄 = 전표 한 줄(나눠 팔림), 한 줄 = 전표 여러 줄(묶여 팔림). 하나로 정해질 때만 sure
  function pairRows(lines, rows, s = {}) {
    const out = lines.map(() => ({ rows: [], sure: false })), free = new Set(rows.map((r) => r.id)), g = (r) => r.pgrade || r.grade || "", todo = () => lines.map((l, i) => i).filter((i) => !out[i].rows.length), fit = (l, r) => !l.variety || !(r.variety || s.variety) || l.variety === (r.variety || s.variety);
    for (const strict of [true, false]) { const open = todo(), was = new Set(free); for (const i of open) { const L = lines[i], ok = (r) => r.boxes === L.boxes && fit(L, r) && (!strict || g(r) === L.grade), c = rows.find((r) => free.has(r.id) && ok(r)); if (!c) continue; out[i] = { rows: [c.id], sure: rows.filter((r) => was.has(r.id) && ok(r)).length === 1 && !open.some((j) => j !== i && lines[j].boxes === L.boxes && (!strict || lines[j].grade === L.grade)) }; free.delete(c.id); } }
    const subsets = (list, need) => { const r = [], go = (i, left2, acc) => { if (r.length > 1) return; if (left2 === 0 && acc.length > 1) { r.push(acc); return; } for (let j = i; j < list.length; j++) if (list[j].boxes <= left2) go(j + 1, left2 - list[j].boxes, [...acc, list[j]]); }; go(0, need, []); return r; };
    for (const r of rows) { if (!free.has(r.id)) continue; const L = todo().slice(0, 12).map((i) => ({ i, boxes: lines[i].boxes })).filter((x) => fit(lines[x.i], r)), c = subsets(L, r.boxes); if (c.length) { for (const x of c[0]) out[x.i] = { rows: [r.id], sure: c.length === 1, split: true }; free.delete(r.id); } }
    for (const i of todo()) { const c = subsets(rows.filter((r) => free.has(r.id) && fit(lines[i], r)).slice(0, 12), lines[i].boxes); if (c.length) { out[i] = { rows: c[0].map((r) => r.id), sure: c.length === 1, bundle: true }; for (const r of c[0]) free.delete(r.id); } }
    return out;
  }
  // 전표에 결과를 채운다. 전표에 적은 무게·선별등급·단수·배열은 바꾸지 않는다. pairs[i].rows가 비면 새 줄로 더한다. more = 전표보다 적게 판매된 줄의 나머지: "unsold" | "pending"
  function fill(s, msg, pairs, { at = "", src = "문자", more = "pending" } = {}) {
    const out = structuredClone(s), put = (r, l, boxes) => ({ ...reprice({ ...r, pgrade: r.pgrade || (!num(r.price) ? r.grade : "") }, l.price, { src, at, why: "", amount: num(l.amount) && boxes === l.boxes ? l.amount : null }), grade: l.grade || r.grade, pub: l.pub || r.pub, links: l.links || r.links });
    for (const r of [...out.rows]) { const L = msg.rows.filter((l, i) => pairs[i]?.rows.includes(r.id)); if (!L.length) continue; const at2 = out.rows.indexOf(r), whole = L.length === 1 && pairs[msg.rows.indexOf(L[0])].rows.length > 1;
      if (whole) { out.rows[at2] = put(r, L[0], r.boxes); continue; }
      if (L.length === 1) { const n = Math.min(L[0].boxes, r.boxes), x = put(r, L[0], L[0].boxes); if (L[0].boxes > r.boxes) throw Error(`문자의 ${L[0].boxes}상자가 전표의 ${r.boxes}상자보다 많습니다. 전표의 상자 수를 먼저 확인해 주세요`); if (n < r.boxes) { x.sold = n; x.pend = more === "pending" ? r.boxes - n : null; } out.rows[at2] = x; continue; }
      const got = sum(L, (l) => l.boxes); if (got > r.boxes) throw Error(`문자의 ${got}상자가 전표의 ${r.boxes}상자보다 많습니다`); const parts = L.map((l, i) => ({ ...put(r, l, l.boxes), id: i ? uid() : r.id, boxes: l.boxes })); if (got < r.boxes) parts.push({ ...r, id: uid(), boxes: r.boxes - got }); out.rows.splice(at2, 1, ...parts); }
    msg.rows.forEach((l, i) => { if (!pairs[i]?.rows.length) out.rows.push(blankRow({ ...l, id: uid(), prices: [{ v: l.price, src, at, why: "" }] })); });
    out.auctionDate = msg.auctionDate || out.auctionDate; for (const k of ["market", "marketName", "corp", "corpName"]) out[k] ||= msg[k]; return out;
  }

  // ── 견주는 네 단계. 무엇이 같고 무엇을 확인하지 못했는지 함께 돌려준다. 35내와 3×5를 같다고 보지 않는다 ──
  function levels(s, r, t, all = []) {
    const x = rowOf(r, s); if (!x.sold || x.price === null || x.kg === null) return null; const vr = r.variety || s.variety, out = [], go = (cond) => { if (!t || !benchDay(s) || Object.values(cond).some((v) => !v.length)) return null; const p = C.position(C.pick([t], cond), x.price); return p.error ? null : { avg: p.stats.perPack, trades: p.stats.trades, boxes: p.stats.qty, pct: p.diffPct }; };
    const A = t && benchDay(s) ? { market: [s.market].filter(Boolean), wt: byKg(t, x.kg), trade: [s.trade] } : { market: [] }, B = t ? { ...A, variety: byName(t, "variety", vr), grade: byName(t, "grade", r.grade) } : A, size = r.pub?.size || r.size, pk = r.pub?.pack || r.pack, Z = t ? { ...B, corp: [s.corp].filter(Boolean), ...(size && { size: byName(t, "size", size) }), ...(pk && { pack: byName(t, "pack", pk) }) } : A;
    out.push({ n: 1, name: "품목과 중량", same: ["시장", "품목", "중량", "거래 방식"], not: ["품종", "경매등급", "법인", "크기", "포장"], ...go(A) }, { n: 2, name: "품종과 경매등급까지", same: ["품종", "경매등급"], not: ["법인", "크기", "포장"], ...go(B) }, { n: 3, name: "법인·크기·포장까지", same: ["법인", ...(size ? ["크기 " + size] : []), ...(pk ? ["포장 " + pk] : [])], not: [...(size ? [] : ["크기"]), ...(pk ? [] : ["포장"]), "배열·단수"], ...go(Z) });
    const me = packText(r); let n = 0, q = 0, a = 0; if (me) for (const o of all) if (o.id !== s.id && live(o) && o.itemName === s.itemName) { const T = totals(o); o.rows.forEach((y, i) => { if (packText(y) === me && T.rows[i].sold) { n++; q += T.rows[i].sold; a += T.rows[i].amount; } }); } out.push({ n: 4, name: "같은 포장규격의 이전 출하내역", same: me ? [me] : [], not: me ? ["그날의 시세 차이"] : ["단수·배열·선별등급 미입력"], ...(q && { avg: a / q, trades: n, boxes: q, pct: (x.price / (a / q) - 1) * 100 }), mine: true }); return out;
  }
  // 농협 게시판에 올리는 표와 같은 열. 기관용 기능은 다음 단계이고 지금은 모양만 맞춰 둔다
  function board(ships, x = {}) { const H = ["출하자명", "품종", "중량", "경매등급", "크기", "수량", "낙찰단가", "판매금액", "중도매인 번호", "비고"], m = new Map(); for (const s of ships) if (live(s)) { const k = nameIn(x.farms || [], s.farm) || "이름 없음"; m.set(k, [...(m.get(k) || []), s]); } return [H, ...[...m].flatMap(([k, L]) => { const R = L.flatMap((s) => { const t = totals(s); return s.rows.map((r, i) => [k, r.variety || s.variety, r.wt ? r.wt + r.unit : "", r.grade, r.pub?.size || r.size, r.boxes, r.price, t.rows[i].priced ? t.rows[i].amount : null, r.buyer, [r.tiers ? r.tiers + "단" : "", r.nx && r.ny ? `${r.nx}×${r.ny}` : "", r.packs ? r.packs + "팩" : "", r.memo].filter(Boolean).join(" ")]); }); return [...R, [k + " 소계", "", "", "", "", sum(R, (r) => r[5]), null, sum(R, (r) => r[7]), "", ""]]; })]; }

  // ── 백업과 복원 ──
  const STORES = ["farms", "seasons", "houses", "ships", "templates", "maps", "analyses", "history", "batches", "specs"];
  const sums = (d) => ({ ...Object.fromEntries(STORES.map((k) => [k, (d[k] || []).length])), rows: sum(d.ships || [], (s) => s.rows.length), boxes: sum(d.ships || [], (s) => sum(s.rows, (r) => r.boxes)), amount: Math.round(sum(d.ships || [], (s) => totals(s).amount)) });
  const pack = (data, settings, at) => ({ kind: KIND, v: V, created: at, sums: sums(data), settings, data: Object.fromEntries(STORES.map((k) => [k, data[k] || []])) });
  // 모양이 바뀌면 V를 올리고 {옛 버전: 옮기는 함수}를 여기 더한다. 원래 파일은 고치지 않는다
  // 1판 → 2판: 칸만 더하고 있던 값은 그대로 둔다. 가격이 없던 줄의 등급은 경매 전에 적은 것이므로 선별등급에도 적어 둔다
  function up2(s) { const a = s.id ? { ...s } : s; if (!Array.isArray(s.rows)) return a; return { ...a, v: 2, slip: s.slip || "", expectDate: s.expectDate || "", todo: s.todo || [], rows: s.rows.map((r) => ({ ...ROW2(), ...r, pgrade: r.pgrade ?? (!num(r.price) && !num(r.amount) ? r.grade || "" : "") })) }; }
  const STEPS = { 1: (o) => ({ ...o, data: { ...o.data, ships: (o.data?.ships || []).map((s) => (isObj(s) ? up2(s) : s)), specs: o.data?.specs || [] } }) };
  function migrate(o, to = V, steps = STEPS) { let x = structuredClone(o); while (x.v < to) { const f = steps[x.v] || STEPS[x.v]; if (!f) throw Error(`${x.v}버전의 자료를 변환할 수 없습니다`); x = { ...f(x), v: x.v + 1 }; } return x; }
  const S = (x, n = 300) => typeof x === "string" && x.length <= n, N = (x) => x === null || x === undefined || num(x), isObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
  function badShip(s) {
    if (!isObj(s) || !S(s.id, 80) || !s.id) return "기록 번호 없음"; for (const k of ["shipDate", "expectDate", "auctionDate", "settleDate", "payDate"]) if (s[k] && !isDay(s[k])) return `날짜가 잘못됨(${k})`; if (!isDay(s.shipDate || s.auctionDate) && s.status !== "draft") return "출하일·경매일 없음"; for (const k of ["itemName", "marketName", "corpName", "trade", "status", "season", "farm", "parent", "ref"]) if (s[k] !== undefined && !S(s[k])) return `글자가 아님(${k})`; if (s.memo !== undefined && !S(s.memo, 5000)) return "메모가 잘못됨"; if (s.status !== "auto" && !(s.status in STATUS)) return "알 수 없는 상태";
    if (!Array.isArray(s.rows) || s.rows.length > 500) return "규격 행이 없음"; const ids = new Set(); for (const r of s.rows) { if (!isObj(r) || !S(r.id, 80) || ids.has(r.id)) return "규격 번호가 없거나 중복됨"; ids.add(r.id); for (const k of ["prices", "links"]) if (r[k] !== undefined && (!Array.isArray(r[k]) || r[k].length > 200 || r[k].some((x) => !isObj(x)))) return `형식이 올바르지 않음(${k})`; if (r.pub && !isObj(r.pub)) return "경매내역이 잘못됨"; for (const k of ["boxes", "sold", "price", "amount", "wt", "adjust", "tiers", "packG", "packs", "nx", "ny", "cpack", "csort", "pend"]) if (!N(r[k]) || (k !== "adjust" && r[k] < 0)) return `숫자가 아님(${k})`; for (const k of ["variety", "grade", "size", "pack", "unit", "house", "memo", "pgrade", "specName", "buyer", "from"]) if (r[k] !== undefined && !S(r[k])) return `글자가 아님(${k})`; } if (!N(s.settled) || !N(s.paid)) return "정산 금액이 숫자가 아님"; if (s.pays !== undefined && (!Array.isArray(s.pays) || s.pays.length > 200 || s.pays.some((p) => !isObj(p) || !S(p.id, 80) || !num(p.v) || p.v < 0 || (p.date && !isDay(p.date)) || (p.memo !== undefined && !S(p.memo))))) return "입금 내역이 잘못됨"; if (!isObj(s.costs)) return "비용이 잘못됨"; for (const k of ["expected", "actual"]) if (!Array.isArray(s.costs[k]) || s.costs[k].some((l) => !isObj(l) || !S(l.name, 60) || !N(l.v) || !(l.per in PER) || ![1, -1].includes(l.sign))) return "비용이 잘못됨"; if (!Array.isArray(s.houses) || s.houses.some((h) => !S(h, 80))) return "재배동이 잘못됨"; return "";
  }
  // 번호·단위 칸은 화면의 속성에 그대로 들어간다. 꾸며 만든 백업이 태그를 끼우지 못하게 그 칸에서만 < > " ' 를 지운다. 번호와 그 번호를 가리키는 칸을 똑같이 지우므로 연결은 그대로다. 표 양식(maps)의 번호는 머리글로 만들고 화면에서 이미 글자로 바꾼다
  const CODE = new Set(["id", "ids", "parent", "farm", "season", "house", "houses", "specId", "unit", "key", "ship"]), scrub = (x, k) => (typeof x === "string" ? (CODE.has(k) ? x.replace(/[<>"']/g, "") : x) : Array.isArray(x) ? x.map((y) => scrub(y, k)) : isObj(x) ? Object.fromEntries(Object.entries(x).map(([n, y]) => [n, n === "maps" ? y : scrub(y, n)])) : x);
  // 파일을 쓰기 전에 모두 확인한다. 하나라도 어긋나면 아무것도 저장하지 않는다
  function inspect(o, steps = STEPS, to = V) {
    const error = [], warn = []; if (!isObj(o) || o.kind !== KIND) return { error: ["출하일지 백업 파일이 아닙니다"], warn }; if (!Number.isInteger(o.v) || o.v < 0) return { error: ["저장 구조 버전을 알 수 없습니다"], warn }; if (o.v > to) return { error: [`이 화면보다 새 버전(${o.v})에서 만든 파일입니다. 화면을 새로고침한 후 다시 시도해 주세요`], warn };
    let x; try { x = migrate(o, to, steps); } catch (e) { return { error: [e.message], warn }; } const d = scrub(x.data); if (!isObj(d)) return { error: ["자료 부분이 없습니다"], warn };
    for (const k of STORES) { if (d[k] === undefined) d[k] = []; if (!Array.isArray(d[k])) { error.push(`${k} 부분이 손상되었습니다`); d[k] = []; continue; } const ids = new Set(); for (const r of d[k]) { if (!isObj(r) || !S(r.id, 80) || !r.id) { error.push(`${k}에 번호 없는 자료가 있습니다`); break; } if (ids.has(r.id)) { error.push(`${k}에 같은 번호가 두 번 있습니다(${r.id.slice(0, 8)})`); break; } ids.add(r.id); } }
    // 묶음의 목록이 빠졌으면 빈 목록으로 채운다. 출하내역까지 복원을 막지는 않는다
    let torn = 0; d.batches = d.batches.map((z) => { const need = ["ids", ...(z.kind === "거래자료" ? ["rows"] : [])].filter((k) => !Array.isArray(z[k])); torn += !!need.length; return need.length ? { ...z, ...Object.fromEntries(need.map((k) => [k, []])) } : z; }); if (torn) warn.push(`가져온 자료 ${torn}건은 내용이 빠져 있어 이름만 복원됩니다. 출하내역에는 영향이 없습니다`);
    if (error.length) return { error, warn }; const bad = d.ships.map((s, i) => [i, badShip(s)]).filter((b) => b[1]); if (bad.length) error.push(`출하 기록 ${bad.length}건이 손상되었습니다: ${bad.slice(0, 3).map(([i, w]) => `${i + 1}번째 ${w}`).join(", ")}`);
    for (const z of d.seasons) if (!S(z.name, 100) || !isDay(z.start) || (z.end && !isDay(z.end))) error.push("작기 날짜가 올바르지 않습니다"); if (error.length) return { error: [...new Set(error)], warn };
    const has = (k) => new Set(d[k].map((z) => z.id)), sh = has("ships"), se = has("seasons"), fa = has("farms"), ho = has("houses"); let lost = 0; for (const s of d.ships) lost += !!(s.season && !se.has(s.season)) + !!(s.farm && !fa.has(s.farm)) + !!(s.parent && !sh.has(s.parent)) + s.houses.filter((h) => !ho.has(h)).length + s.rows.filter((r) => r.house && !ho.has(r.house)).length; if (lost) warn.push(`가리키는 작기·농장·재배동·처음 출하가 파일에 없는 곳이 ${lost}건 있습니다. 출하내역은 복원되며 연결 정보만 표시되지 않습니다`);
    for (const x of resendBroken(d.ships).slice(0, 3)) warn.push(`재출하 물량이 일치하지 않습니다. ${x}`);
    const now = sums(d), keys = o.v === to ? Object.keys(now) : Object.keys(now).filter((k) => o.sums && k in o.sums); for (const k of keys) if (!o.sums || o.sums[k] !== now[k]) { error.push(`합계가 일치하지 않습니다(${{ ships: "출하내역", rows: "규격 행", boxes: "상자 수", amount: "판매금액" }[k] || k}: 백업 기록 ${o.sums?.[k] ?? "없음"}, 현재 계산 ${now[k]}). 파일이 손상되었을 수 있습니다`); break; }
    return { error, warn, data: d, settings: isObj(x.settings) ? scrub(x.settings) : {}, sums: now, created: x.created };
  }
  // 합치기: 없는 것은 더하고, 같은 번호면 나중에 고친 쪽을 남긴다
  function merge(mine, theirs) { const out = {}, n = { added: 0, newer: 0, kept: 0 }; for (const k of STORES) { const m = new Map((mine[k] || []).map((x) => [x.id, x])); for (const x of theirs[k] || []) { const o = m.get(x.id); if (!o) { m.set(x.id, x); if (k === "ships") n.added++; } else if ((x.updated || x.at || x.last?.at || "") > (o.updated || o.at || o.last?.at || "")) { m.set(x.id, x); if (k === "ships") n.newer++; } else if (k === "ships") n.kept++; } out[k] = [...m.values()]; } return { data: out, count: n }; }
  // 마지막 백업 뒤에 바뀐 건수와 지난 날로 정한다
  const needBackup = (m, now) => !!m.changes && (!m.backupAt || m.changes >= 10 || Date.parse(now) - Date.parse(m.backupAt) > 7 * 864e5);

  // ── 내보내기 표. 첫 줄은 가져오기가 그대로 알아보는 이름이다 ──
  const nameIn = (list, id) => list.find((x) => x.id === id)?.name || "";
  const SPECSTATE = { auto: "자동 추천(미확인)", user: "직접 선택", slip: "전표", ok: "확인 완료", check: "재확인 필요", old: "가져온 기록" };
  // 전국 평가를 내보낼 때의 칸. 비교할 수 없으면 숫자 칸을 비우고 상태만 적는다
  const RSCOPE = { nat: "전국", market: "출하 시장", corp: "출하 법인", sido: "내 시도", gu: "내 시군구" }, RSTATE = { ok: "정상 비교", prov: "잠정 비교", ref: "참고용 비교", few: "비교 대상 부족", nodata: "시장자료 누락", nodate: "경매일 미입력", nounit: "단위 환산 불가", none: "동일 조건 없음", need: "조건 확인 필요", cross: "직접 비교하지 않음", unsold: "낙찰단가 없음" };
  const rateHead = () => Object.values(RSCOPE).flatMap((n) => [`${n} 평균`, `${n} 평균과 차이(원)`, `${n} 평균과 차이(%)`, `${n}: 나보다 높은 거래(%)`, `${n} 거래 건수`, `${n} 비교 상태`]);
  const rateCells = (o) => Object.keys(RSCOPE).flatMap((k) => { const x = o?.[k], ok = x && ["ok", "prov", "ref"].includes(x.state); return ok ? [x.avg, x.price - x.avg, (x.price / x.avg - 1) * 100, x.above, x.n, RSTATE[x.state]] : [null, null, null, null, x?.n ?? null, RSTATE[x?.state] || "분석 전"]; });
  const kday = (t) => (t ? today(new Date(t)) : "");
  function sheet(kind, ships, x = {}) {
    const an = x.analyses || {}, L = ships.filter((s) => !s.deleted).sort((a, b) => (baseDay(a) || "").localeCompare(baseDay(b) || "")), st = (s) => STATUS[statusOf(s, x.today)], head = (s) => [s.id.slice(0, 8), s.shipDate, s.auctionDate, s.marketName, s.corpName, s.itemName], H = ["출하번호", "출하일", "경매일", "시장", "법인", "품목"];
    if (kind === "ships") return [[...H, "품종", "등급", "크기", "포장", "중량", "단위", "상자 수", "판매 상자", "총중량(kg)", "단가", "금액", "조정금액", "거래 방식", "상태", "작기", "재배동", "줄 메모", "메모", "등록 방식", "재출하 원본", "등록일", "수정일", "선별등급", "단수", "팩당 중량(g)", "팩 수", "배열", "예상 경매일", "최초 단가", "미판매 상자", "미확정 상자", "연결 상태", "생산자 규격", "규격 상태", "최종 단가", "정정 차액", "농장", "정산 상태", "입금 상태"], ...L.flatMap((s) => { const t = totals(s), pv = payment(s); return s.rows.map((r, i) => [...head(s), r.variety || s.variety, r.grade, r.size, r.pack, r.wt, r.unit, r.boxes, t.rows[i].priced ? t.rows[i].sold : null, t.rows[i].kg === null ? null : tidy((r.boxes || 0) * t.rows[i].kg), r.price, t.rows[i].priced ? t.rows[i].amount : null, r.adjust, s.trade, st(s), nameIn(x.seasons || [], s.season), r.house ? nameIn(x.houses || [], r.house) : s.houses.map((h) => nameIn(x.houses || [], h)).join("+"), r.memo, s.memo, s.source, s.parent ? s.parent.slice(0, 8) : "", kday(s.created), kday(s.updated), r.pgrade, r.tiers, r.packG, r.packs, r.nx && r.ny ? `${r.nx}×${r.ny}` : "", s.expectDate, priceView(r).first, t.rows[i].unsold, t.rows[i].pending, r.links?.length ? "확인 완료" : "대조 전", r.specName || packText(r), SPECSTATE[r.specState] || "", r.price, priceView(r).revised ? priceView(r).diff : null, nameIn(x.farms || [], s.farm), SETTLE[pv.settle], PAY[pv.pay]]); })];
    if (kind === "board") return board(L, x);
    if (kind === "costs") return [[...H, "구분", "비용 항목", "추가/공제", "입력값", "기준", "금액"], ...L.flatMap((s) => { const m = money(s); return [["예상", "expected"], ["실제", "actual"]].flatMap(([n, k]) => m[k].lines.map((l) => { const o = s.costs[k].find((y) => y.key === l.key); return [...head(s), n, l.name, l.sign > 0 ? "더하기" : "제외", o?.v, PER[l.per], l.amount]; })); })];
    if (kind === "settle") return [[...H, "상태", "판매금액", "공제 합계", "추가 지급 합계", "예상 실수령액", "정산금액", "정산일", "입금금액", "입금일", "정산 차액", "입금 차액", "실수령액 근거", "정산번호", "정산 상태", "입금 상태", "미수금", "입금 횟수"], ...L.map((s) => { const m = money(s), p = payment(s); return [...head(s), st(s), m.gross, m.use.any ? m.use.deduct : null, m.use.any ? m.use.add : null, m.expectedNet, s.settled, s.settleDate, s.paid, s.payDate, m.settleGap, m.payGap, m.best?.text || "미입력", s.ref, SETTLE[p.settle], PAY[p.pay], p.unpaid, paysOf(s).length || null]; })];
    return [[...H, "품종", "등급", "크기", "포장", "중량(kg)", "판매 상자", "내 단가", "시장 평균", "시장 중앙가격", "하위 10%", "상위 10%", "평균 대비(원)", "평균 대비(%)", "내 단가보다 낮은 거래(건수 %)", "내 단가보다 낮은 거래(상자 %)", "비교 거래 건수", "비교 거래 상자", "비교 상태", "구분하지 않은 조건", "처음 분석", "최근 분석", "시장자료 버전", ...rateHead(), "생산자 규격", "전국 비교 조건"], ...L.flatMap((s) => { const a = an[s.id], t = totals(s); return s.rows.filter((r, i) => t.rows[i].sold).map((r) => { const b = a?.last?.rows?.[r.id] || {}, o = rowOf(r, s); return [...head(s), r.variety || s.variety, r.grade, r.size, r.pack, o.kg, o.sold, o.price, b.avg, b.median, b.q10, b.q90, b.diff, b.pct, b.byTrades?.below, b.byBoxes?.below, b.trades, b.boxes, STATE[b.state || "wait"], (b.loose || []).join("·"), a?.first?.at?.slice(0, 16), a?.last?.at?.slice(0, 16), a?.last?.ver, ...rateCells(a?.last?.rate?.rows?.[r.id]), r.specName || packText(r), "경매일·품목·품종·중량·거래 방식·경매등급"]; }); })];
  }
  const STATE = { ok: "비교함", few: `거래 ${MIN}건 미만`, none: "같은 조건 거래 없음", need: "비교 조건 부족", wait: "시장시장자료 대기", unsold: "판매 전" };

  return { current, today, weekOff, closed, nextAuction, payment, paysOf, addPay, dropPay, SETTLE, PAY, farmMix, V, KIND, MIN, STATUS, OFF, LINES, PER, ALLOC, BEST, WIDE, STATE, STORES, KEYS, isDay, addDays, addYears, gap, week, baseDay, statusOf, kgOf, rowOf, totals, newLines, costs, money, allocate, perRow, kids, leftover, inSeason, suggest, seasonName, periods, live, explode, add, settled, group, headKey, duplicates, check, bench, benchDay, matchDay, stamp, analyzed, relative, say, uid, blank, blankRow, copy, resend, templateOf, pack, sums, migrate, inspect, merge, needBackup, sheet, num, up2, packOf, packText, fruits, nameRow, fromOf, allotted, overAllotted, resendBroken, trashBlock, restoreBlock, specCosts, reprice, priceView, revisions, repeats, revise, slipsFor, pairRows, fill, levels, board };
})();
if (typeof module !== "undefined") module.exports = Journal;
