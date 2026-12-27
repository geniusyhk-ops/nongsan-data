// 화면(DOM) 없이 도는 부분: 브라우저 저장 구조, 재방문 비교, 자료 상태 안내, 통합 검색. Node에서 그대로 시험한다(tests/core.test.cjs).
const Core = (() => {
  // ── 저장 구조. 모양이 바뀌면 V를 올리고 migrate에 옮기는 줄을 더한다. 나중에 로그인 동기화를 붙이면 이 객체 하나를 주고받으면 된다 ──
  // 내 낙찰가와 상자 수는 여기 넣지 않는다. costs는 사용자가 '저장'을 누른 출하처별 비용이다
  const KEY = "nongsan.v4", OLD = "nongsan.precise.1", V = 4;
  const blank = () => ({ v: V, favs: [], recent: [], words: [], marks: [], home: null, last: null, costs: {}, prefs: { trade: "경매" } });
  const str = (x, n = 300) => typeof x === "string" && x.length < n, obj = (x) => x && typeof x === "object" && !Array.isArray(x);
  const seenOK = (x) => (obj(x) && str(x.day, 11) && str(x.per, 20) && Number.isFinite(x.v) ? { day: x.day, v: x.v, per: x.per, ...(str(x.at, 40) && { at: x.at }) } : null);
  // 저장한 조회의 기간. 없으면 최신 거래일이다. 7단계까지의 저장본에는 없다
  const DAY = /^\d{4}-\d\d-\d\d$/, span = (s) => (s.period === "custom" ? (DAY.test(s.from) && DAY.test(s.to) && s.from <= s.to ? { period: s.period, from: s.from, to: s.to } : {}) : /^(prev|7|30|90|180|365)$/.test(s.period) ? { period: String(s.period) } : {});
  // 관심 품목은 품목·품종(과 거래 방식)만, 저장한 조회는 그 밖의 조건이나 기간이 있는 것. 예전 저장본도 이 기준으로 나누어 보인다
  const isQuery = (s) => !!span(s).period || Object.keys(s.cond).some((k) => !["variety", "trade"].includes(k));
  // 저장본·가져온 파일은 믿지 않고 모양이 맞는 것만 받는다. items와 dims는 지금 아는 품목과 조건 이름
  function clean(o, items, dims, lines, pers) {
    const out = blank(); if (!obj(o)) return out;
    const cond = (c) => obj(c) && Object.entries(c).every(([k, v]) => dims.includes(k) && Array.isArray(v) && v.length <= 40 && v.every((x) => str(x)));
    out.favs = (Array.isArray(o.favs) ? o.favs : []).filter((x) => obj(x) && str(x.id, 2000) && str(x.text) && obj(x.s) && items.includes(x.s.item) && cond(x.s.cond)).slice(0, 200).map((x) => ({ id: x.id, text: x.text, s: { item: x.s.item, cond: x.s.cond, unit: ["kg", "pack"].includes(x.s.unit) ? x.s.unit : "auto", ...span(x.s) }, ...(str(x.name, 41) && x.name && { name: x.name }), seen: seenOK(x.seen), cur: seenOK(x.cur) }));
    out.recent = (Array.isArray(o.recent) ? o.recent : []).filter((x) => obj(x) && str(x.url, 2000) && x.url.startsWith("?") && str(x.text)).slice(0, 12).map(({ url, text, at }) => ({ url, text, at: str(at, 20) ? at : "" }));
    out.words = (Array.isArray(o.words) ? o.words : []).filter((x) => obj(x) && str(x.name || "", 100)).slice(0, 8); out.marks = (Array.isArray(o.marks) ? o.marks : []).filter((x) => str(x, 10)).slice(0, 40);
    out.home = str(o.home, 2000) ? o.home : null; out.last = obj(o.last) && items.includes(o.last.item) && cond(o.last.cond) ? { item: o.last.item, cond: o.last.cond } : null;
    if (obj(o.costs)) for (const [k, c] of Object.entries(o.costs).slice(0, 60)) if (str(k, 80) && obj(c) && str(c.name, 80) && Array.isArray(c.lines)) out.costs[k] = { name: c.name, at: str(c.at, 40) ? c.at : "", lines: c.lines.slice(0, 40).filter((l) => obj(l) && str(l.name, 60) && str(l.key, 30) && pers.includes(l.per) && (l.v === "" || /^\d{1,9}(\.\d{1,4})?$/.test(l.v))).map(({ key, name, sign, v, per }) => ({ key, name: lines[key]?.[0] || name, sign: lines[key]?.[1] || (sign > 0 ? 1 : -1), v, per })) };
    if (["경매", "all"].includes(o.prefs?.trade)) out.prefs.trade = o.prefs.trade; return out;
  }
  // 3단계 화면의 저장본을 이어받는다. 원래 것은 지우지 않는다
  function read(storage, ...known) { const get = (k) => { try { return JSON.parse(storage.getItem(k)); } catch { return null; } }; return clean(get(KEY) || get(OLD), ...known); }

  // ── 재방문: 6시간 넘게 지나 다시 오면 그때까지의 확인값(cur)이 비교 기준(seen)이 된다 ──
  const GAP = 6 * 36e5;
  function visit(fav, now, at) {
    const old = fav.cur || fav.seen; if (!old) return { ...fav, seen: null, cur: now && { ...now, at } };
    if (!old.at || Date.parse(at) - Date.parse(old.at) > GAP) return { ...fav, seen: old, cur: now && { ...now, at } };
    return { ...fav, cur: now && { ...now, at: old.at } };          // 같은 방문. 기준은 그대로 둔다
  }
  // seen=지난번 확인값, now=지금 최신값, again=지난번 그 거래일을 지금 다시 계산한 값. 정정으로 달라진 몫과 실제 가격 변화를 나눈다
  function change(seen, now, again) {
    if (!seen || !now) return null; if (seen.per !== now.per) return { kind: "unit" };
    const fixed = again != null && Math.abs(again - seen.v) >= 0.5 ? again - seen.v : 0, base = again ?? seen.v;
    return { kind: now.day > seen.day ? "new" : fixed ? "fixed" : "same", from: seen.day, to: now.day, base, diff: now.day > seen.day ? now.v - base : 0, fixed, at: seen.at };
  }

  // ── 자료 상태를 무엇이 문제이고 판단에 어떤 영향이 있는지로 풀어 쓴다. level: 3 심각, 2 주의, 1 알아 두기, 0 이상 없음 ──
  const SPEC = { variety: "품종", grade: "등급", size: "크기", pack: "포장" };
  function notices({ s, days, cond, names, day, newest, today, waiting = [] }) {
    const out = [], put = (level, id, title, text) => out.push({ level, id, title, text }), used = (s?.days || []).filter((d) => days[d]), has = (m) => !cond.market?.length || cond.market.includes(m), short = (d) => d.slice(5);
    if (!s?.trades) put(3, "none", "비교 가능한 거래 없음", "이 조건의 거래가 없어 가격을 계산할 수 없습니다. 0원을 의미하지 않습니다.");
    const age = Math.round((Date.parse(today) - Date.parse(newest)) / 864e5);
    if (age > 3) put(3, "old", `${age}일 전 자료`, `마지막으로 수집한 날이 ${short(newest)}입니다. 지금 시세와 다를 수 있으니 출하 판단에 그대로 쓰지 마세요.`);
    if (waiting.length) put(2, "failed", "마지막 수집 실패", `${waiting.slice(-3).map(short).join(", ")} 자료 수집이 완료되지 않아 표시하지 않습니다. 화면의 값은 그 전 거래일 것입니다.`);
    const lost = [...new Set(used.flatMap((d) => days[d].missing.filter(has)))];
    if (lost.length) put(3, "market", "일부 시장 자료 미확인", `${lost.slice(0, 4).map((m) => names[m]).join(", ")}${lost.length > 4 ? ` 외 ${lost.length - 4}곳` : ""} 자료가 수집되지 않았습니다. 거래량 합계와 전국 평균이 실제와 다를 수 있습니다.`);
    const gone = cond.corp?.length ? [] : [...new Set(used.flatMap((d) => Object.entries(days[d].absent).filter(([m]) => has(m)).flatMap(([m, c]) => c.map((x) => `${names[m]} ${x}`))))];
    if (gone.length) put(2, "corp", "일부 법인 자료 미확인", `평소 거래하던 ${gone.slice(0, 2).join(", ")}${gone.length > 2 ? ` 외 ${gone.length - 2}곳` : ""}의 자료가 없습니다(휴업인지 누락인지 미확인). 거래량이 적게 보일 수 있습니다.`);
    if (s?.trades && s.trades < 30) put(2, "few", `거래 건수 부족(${s.trades}건)`, "거래 1~2건에 따라 평균이 크게 달라질 수 있어 참고용입니다.");
    if (s?.shift > 0.01) put(2, "cancel", "취소 거래 확인 필요", `취소로 보이는 거래를 어떻게 보느냐에 따라 평균이 최대 ${(s.shift * 100).toFixed(1)}% 달라집니다.`);
    if (s?.badValid) put(s.badValid > s.trades * 0.05 ? 2 : 1, "bad", `금액이 맞지 않는 거래 ${s.badValid}건`, "원천자료의 단가×수량과 금액이 다릅니다. 평균은 원천의 금액으로 계산했습니다.");
    const mix = (s?.mixed || []).filter((k) => SPEC[k]).map((k) => SPEC[k]); if (s?.packs?.length > 1) mix.push("상자 무게");
    if (s?.trades && mix.length) put(1, "mixed", `서로 다른 ${mix.slice(0, 2).join("·")} 혼합`, `${josa(mix.join("·"), "이가")} 다른 거래가 포함되어 있습니다. 내 출하와 비교하려면 같은 조건을 선택해 주세요.`);
    if (used.some((d) => !days[d].settled)) put(1, "settle", "정정될 수 있는 자료", "거래일부터 8일 동안은 원천기관이 값을 고칠 수 있어 가격과 거래량이 조금 바뀔 수 있습니다.");
    if (!out.length) put(0, "ok", "최신 거래자료", "확인된 문제가 없습니다.");
    return out.sort((a, b) => b.level - a.level);
  }

  // 선택한 시장·법인의 자료가 온전한지와 다른 지역의 누락을 갈라 말한다. corpName은 선택한 법인들의 이름. 전국을 보면 그 누락이 곧 이 결과의 문제다
  function scope({ used, days, cond, names, corpName = [] }) {
    const D = used.filter((d) => days[d]), mk = cond.market || [], where = mk.length ? mk.map((m) => names[m]).join("·") + (corpName.length ? " " + corpName.join("·") : "") : "전국", hit = [], far = new Set();
    for (const d of D) { const x = days[d]; for (const m of x.missing) mk.length && !mk.includes(m) ? far.add(names[m] + " 전체") : hit.push(`${names[m]} 자료 미수집`); for (const [m, list] of Object.entries(x.absent)) for (const c of list) { if (mk.length && !mk.includes(m)) far.add(names[m] + " " + c); else if (!corpName.length || corpName.includes(c)) hit.push(`${names[m]} ${c} 자료 없음`); else far.add(names[m] + " " + c); } }
    const bad = [...new Set(hit)]; return { where, ok: D.length > 0 && !bad.length, bad, far: [...far] };
  }

  // ── 통합 검색: 품목·품종은 Calc.search, 시장·법인은 이름 부분 일치. '가락시장', '중앙청과㈜'처럼 덧붙은 말은 떼고 찾는다 ──
  const bare = (x) => String(x).toLowerCase().replace(/\s|㈜|\(주\)|\(공\)|주식회사|도매시장|공판장|시장$/g, "");
  function places(home, names, q, chosung) {
    const x = bare(q); if (!x) return []; const cho = /^[ㄱ-ㅎ]+$/.test(x), hit = (n) => { const y = cho ? chosung(bare(n)) : bare(n); return y === x ? 0 : y.startsWith(x) ? 1 : y.includes(x) ? 2 : -1; }, out = [];
    for (const [m, n] of Object.entries(names)) { const s = hit(n); if (s >= 0) out.push({ market: m, name: n, s, size: 1e15 }); }
    const size = {}; for (const [, c, , a] of home.by) size[c] = (size[c] || 0) + a;
    for (const [c, [n, m]] of Object.entries(home.corps)) { const s = Math.max(hit(n), -1), t = s < 0 ? hit(names[m] + n) : -1; if (s >= 0 || t >= 0) out.push({ corp: c, market: m, name: n, s: s >= 0 ? s : 3, size: size[c] || 0 }); }
    return out.sort((a, b) => a.s - b.s || b.size - a.size).slice(0, 6);
  }
  // '가락 설향 2kg 특'처럼 이어 쓴 말을 조건으로 바꾼다. 한 낱말이라도 뜻을 모르거나 품목이 없으면 null(짐작하지 않는다)
  const GRADES = { 특: "11", 상: "12", 중: "13", 하: "14" };
  // 산지 시군구 이름(담양, 담양군, 담양산). 다른 도에 같은 이름이 있으면(고성) 모두 돌려준다
  const areasOf = (home, w) => { const x = bare(w).replace(/산$/, ""); return x.length < 2 ? [] : (home.areas || []).filter((a) => { const g = bare(a.split("|")[1]); return g === x || g === bare(w) || g.replace(/[시군구]$/, "") === x; }); };
  function phrase(home, index, q, calc) {
    const words = String(q).trim().split(/\s+/), cond = {}, rest = [], tags = [], set = (k, v, t) => { if (cond[k]) return false; cond[k] = [v]; tags.push(t); return true; }; if (words.length < 2) return null; let corp = "";
    for (const w of words) {
      const kg = /^(\d+(?:\.\d+)?)(?:kg|킬로)$/i.exec(w), it = calc.search(index, w, 1)[0], p = places(home, index.market_names, w, calc.chosung).find((x) => x.s <= 2);
      if (kg) { if (!set("wt", +kg[1] + "|12", +kg[1] + "kg")) return null; }
      else if (GRADES[w]) { if (!set("grade", GRADES[w], w)) return null; }
      else if (p && (!it || p.s < Math.floor(it.s))) { if (p.corp) { if (corp) return null; corp = w; } else if (!set("market", p.market, p.name)) return null; }
      else if (it && it.s < 1) rest.push(w);
      else if (areasOf(home, w).length) { if (cond.area) return null; cond.area = areasOf(home, w); tags.push(cond.area.map((a) => a.replace("|", " ")).join(", ")); }
      else if (it) rest.push(w); else return null;
    }
    if (corp) {          // 같은 이름의 법인이 여러 시장에 있으면 한 곳을 짐작하지 않고 모두 고른다
      const L = places(home, index.market_names, corp, calc.chosung).filter((x) => x.corp && (!cond.market || cond.market[0] === x.market)), top = Math.min(...L.map((x) => x.s)), C = L.filter((x) => x.s === top); if (!C.length || top > 2) return null;
      if (C.length === 1) { cond.market = [C[0].market]; set("corp", C[0].corp, C[0].name); } else { cond.corp = C.map((x) => x.corp); tags.push(`${corp} 이름의 법인 ${C.length}곳`); }
    }
    const h = rest.length && (calc.search(index, rest.join(""), 1)[0] || calc.search(index, [...rest].reverse().join(""), 1)[0]); if (!h || !tags.length) return null;
    if (h.variety) cond.variety = [h.variety]; return { item: h.item, name: h.name, vname: h.vname, cond, more: tags.join(" · ") };
  }
  // 받침에 맞는 조사. 뒤에 붙은 괄호 설명은 읽지 않고, 한글로 끝나지 않으면 둘 다 적는다
  const josa = (w, pair) => { const c = String(w).replace(/\(.*\)$/, "").slice(-1).charCodeAt(0) - 0xac00; return w + (c >= 0 && c < 11172 ? pair[c % 28 ? 0 : 1] : `${pair[0]}(${pair[1]})`); };
  // ── 오늘의 브리핑: home.json의 숫자로만 만드는 문장. 원인·예측은 쓰지 않고, 문장마다 근거(basis)와 연결(item 또는 view)을 붙인다 ──
  const pct = (x) => Math.abs(x).toFixed(1) + "%", num = (x) => Math.round(x).toLocaleString("ko");
  function brief(home) {
    const L = Object.entries(home.items).filter(([, v]) => !v.fish && !v.skip), out = [], T = (v) => v.trend || {}, top = (f) => L.filter(f).sort((a, b) => b[1].amount - a[1].amount), rest = (a) => (a.length > 1 ? ` 등 ${a.length}개 품목` : ""), add = (kind, text, basis, to) => out.push({ kind, text, basis, ...to }), s = home.sum;
    if (s && home.prev) add("sum", `등락을 비교할 수 있는 농산물 ${s.items - s.none}개 중 ${s.up}개가 상승하고 ${s.down}개가 하락했습니다.`, `같은 규격끼리 · 거래가 적거나 규격이 달라 비교하지 못한 품목 ${s.none}개는 제외`, { view: "?view=rank&sort=up" });
    const avg = L.filter(([, v]) => T(v).avg && !T(v).avg.skip).sort((a, b) => T(b[1]).avg.pct - T(a[1]).avg.pct), hi = avg[0], lo = avg.at(-1), why = (v) => `같은 규격끼리 · 비교 가능 물량 ${(T(v).avg.cover * 100).toFixed(0)}% · ${num(v.trades)}건 · kg당 ${num(v.price)}원`;
    if (hi && T(hi[1]).avg.pct >= 10) add("avg", `${josa(hi[1].name, "은는")} 앞선 7거래일 평균보다 ${pct(T(hi[1]).avg.pct)} 높습니다.`, why(hi[1]), { item: hi[0] });
    if (lo && T(lo[1]).avg.pct <= -10) add("avg", `${josa(lo[1].name, "은는")} 앞선 7거래일 평균보다 ${pct(T(lo[1]).avg.pct)} 낮습니다.`, why(lo[1]), { item: lo[0] });
    const vol = L.filter(([, v]) => T(v).volavg?.pct >= 20).sort((a, b) => T(b[1]).volavg.pct - T(a[1]).volavg.pct)[0]; if (vol) add("vol", `${vol[1].name} 거래량은 이전 7거래일의 하루 평균보다 ${pct(T(vol[1]).volavg.pct)} 많았습니다.`, `평소에도 거래한 법인 ${T(vol[1]).volavg.corps}곳 기준 · ${num(vol[1].kg)}kg`, { item: vol[0] });
    for (const [k, w] of [["high", "높았습니다"], ["low", "낮았습니다"]]) { const a = top(([, v]) => T(v).peak?.hit === k); const D = a.map(([, v]) => T(v).peak.days), lo = Math.min(...D), hi = Math.max(...D); if (a.length) add(k, `${a[0][1].name}${rest(a)}${a.length > 1 ? "의" : ""} 가격이 비교할 수 있었던 최근 ${lo === hi ? lo : `${lo}~${hi}`}거래일보다 모두 ${w}.`, `${a.slice(0, 5).map(([, v]) => v.name).join(", ")} · 앞선 6거래일 중 같은 규격으로 비교할 수 있는 날만 집계`, { view: "?view=stats#" + k }); }
    for (const [sign, w, k] of [[-1, "하락했습니다", "down"], [1, "상승했습니다", "up"]]) { const a = top(([, v]) => T(v).run * sign >= 3), n = Math.min(...a.map(([, v]) => Math.abs(T(v).run))); if (a.length) add("run", `${josa(a[0][1].name + rest(a), "이가")} ${n}거래일 이상 연속 ${w}.`, `${a.slice(0, 5).map(([, v]) => v.name).join(", ")} · 날마다 같은 규격끼리 비교`, { view: "?view=stats#run" + k }); }
    return out;
  }
  // ── 정산자료(data/items)의 긴 흐름. days = {날짜: {a 금액, q 물량, u 단위, m: {시장: [물량, 금액]}}}. 품종·규격·거래 방식이 섞인 평균이다 ──
  function long(days, span, market) {
    const all = Object.keys(days).sort(), last = all.at(-1), f = (u) => (u === "g" ? 0.001 : 1), rows = []; if (!last) return null;
    const from = new Date(Date.parse(last) - 864e5 * (span - 1)).toISOString().slice(0, 10);
    for (const d of all) { const x = days[d], [q, a] = market ? x.m?.[market] || [0, 0] : [x.q, x.a]; if (d >= from && ["kg", "g"].includes(x.u) && q > 0 && a > 0) rows.push({ d, kg: q * f(x.u), a, p: a / (q * f(x.u)) }); }
    if (!rows.length) return null; const now = rows.at(-1), by = [...rows].sort((x, y) => x.p - y.p), kg = rows.reduce((s, r) => s + r.kg, 0), months = new Map();
    for (const r of rows) { const k = r.d.slice(0, 7), m = months.get(k) || { month: k, kg: 0, a: 0, n: 0, first: r.d }; m.kg += r.kg; m.a += r.a; m.n++; m.last = r.d; months.set(k, m); }
    return { rows, now, low: by[0], high: by.at(-1), avg: rows.reduce((s, r) => s + r.a, 0) / kg, below: rows.length > 1 ? (rows.filter((r) => r.p < now.p).length / (rows.length - 1)) * 100 : null, months: [...months.values()], short: all[0] > from, first: all[0] };
  }
  // ── 품목 비교. list = [{id, days}]. 정산자료의 하루 한 값으로만 셈하고 모자라면 null을 준다 ──
  function compare(list, n) {
    const none = [], ends = list.map((x) => Object.keys(x.days).sort().at(-1)).filter(Boolean).sort(), to = ends.at(-1), back = (k) => new Date(Date.parse(to) - 864e5 * k).toISOString().slice(0, 10), rows = [];
    for (const { id, days } of list) {
      const R = (to && long(days, 1e4)?.rows.filter((r) => r.d >= back(n - 1))) || []; if (!R.length) { none.push(id); continue; }
      const part = (a, b) => { const w = R.filter((r) => r.d >= back(a) && r.d <= back(b)), kg = w.reduce((s, r) => s + r.kg, 0); return w.length ? { kg, p: w.reduce((s, r) => s + r.a, 0) / kg } : null; }, now7 = part(6, 0), old7 = part(13, 7), by = [...R].sort((x, y) => x.p - y.p), step = R.slice(1).map((r, i) => (r.p / R[i].p - 1) * 100), mean = step.reduce((s, x) => s + x, 0) / step.length;
      rows.push({ id, rows: R, at: new Map(R.map((r) => [r.d, r])), n: R.length, now: R.at(-1), first: R[0], low: by[0], high: by.at(-1), change: R.length > 1 ? (R.at(-1).p / R[0].p - 1) * 100 : null, week: now7 && old7 ? (now7.p / old7.p - 1) * 100 : null, kgweek: now7 && old7 ? (now7.kg / old7.kg - 1) * 100 : null, kg: R.reduce((s, r) => s + r.kg, 0), vol: step.length > 2 ? Math.sqrt(step.reduce((s, x) => s + (x - mean) ** 2, 0) / (step.length - 1)) : null, up: step.filter((x) => x >= 0.05).length, down: step.filter((x) => x <= -0.05).length, flat: step.filter((x) => Math.abs(x) < 0.05).length });
    }
    const dates = [...new Set(rows.flatMap((r) => r.rows.map((x) => x.d)))].sort(), base = dates.find((d) => rows.every((r) => r.at.has(d))) || null; for (const r of rows) r.base = (base ? r.at.get(base) : r.first).p; return { rows, none, dates, base, from: dates[0], to: dates.at(-1) };
  }
  // ── 검색용 주소. 쪽이 따로 있는 화면은 /item/08-04/ 처럼 쓰고, 나머지 조건은 ?item=… 그대로다. 코드로 만들어 이름이 바뀌거나 같아도 주소가 겹치지 않는다 ──
  // cats = {분류 코드: 분류 이름}
  function toPath(q, cats = {}) {
    const [a, hash] = String(q).split("#"), p = new URLSearchParams(a), g = (k) => p.get(k) || "", only = (...k) => [...p.keys()].length === k.length && k.every((x) => p.has(x)), v = g("view"), end = hash ? "#" + hash : ""; let r = null;
    if (v === "list" && only("view")) r = "list/"; else if (v === "list" && only("view", "cat")) { const c = Object.keys(cats).find((k) => cats[k] === g("cat")); r = c ? `list/${c}/` : null; } else if (["markets", "stats"].includes(v) && only("view")) r = v + "/";
    else if (v === "rank" && (only("view") || only("view", "sort"))) r = `rank/${g("sort") || "up"}/`; else if (v === "market" && only("view", "market")) r = `market/${g("market")}/`;
    else if (p.has("item") && g("trade") === "경매") { if (only("item", "trade")) r = `item/${g("item")}/`; else for (const k of ["variety", "market"]) if (only("item", k, "trade")) r = `item/${g("item")}/${k}/${g(k)}/`; }
    return r && r + end;
  }
  function toQuery(path, cats = {}) {
    const [, a, b, k, v, more] = decodeURIComponent(path).replace(/index\.html$/, "").split("/"), q = (o) => "?" + new URLSearchParams(o); if (!a || more) return "";
    if (a === "item" && b) return k ? (["variety", "market"].includes(k) && v ? q({ item: b, [k]: v, trade: "경매" }) : "") : q({ item: b, trade: "경매" });
    if (a === "list") return q({ view: a, ...(cats[b] && { cat: cats[b] }) }); if (a === "markets" || a === "stats") return q({ view: a }); if (a === "rank") return q({ view: a, sort: b || "up" }); return a === "market" && b ? q({ view: a, market: b }) : "";
  }
  // 품목·품종 검색. calc.search의 점수(품목 정확 < 품종 정확 < 조합 < 부분)를 그대로 쓰고, 두 낱말이면 앞뒤를 바꿔서도 찾고, 별칭은 정식 이름으로 바꿔 찾는다
  const ALIAS = { 샤인머스캣: "샤인마스캇", 샤인머스켓: "샤인마스캇" };
  function search(index, q, calc, limit = 14) {
    const w = String(q).trim().split(/\s+/).filter(Boolean), seen = new Map();
    for (const x of [q, ...(w.length === 2 ? [w[1] + " " + w[0]] : [])]) for (const h of calc.search(index, ALIAS[x.replace(/\s/g, "")] || x, limit)) { const k = h.item + "/" + (h.variety || ""); if (!seen.has(k) || seen.get(k).s > h.s) seen.set(k, h); }
    return [...seen.values()].sort((a, b) => a.s - b.s).slice(0, limit);
  }
  // 품종은 '품목 > 품종'으로 적어 품목 이름과 섞이지 않게 한다. 품목만 있으면 품목 이름
  const label = (h) => (h.vname ? `${h.name} > ${h.vname}` : h.name);
  return { toPath, toQuery, brief, long, compare, span, isQuery, josa, KEY, OLD, V, blank, clean, read, visit, change, notices, scope, places, phrase, bare, search, label };
})();
if (typeof module !== "undefined") module.exports = Core;
