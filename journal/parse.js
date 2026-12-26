// 정산 문자와 표(CSV·엑셀·복사한 칸)를 출하 기록 모양으로 읽는다. 화면·저장소·통신을 쓰지 않는다(tests/journal.test.cjs).
// 원칙: 없는 값을 만들지 않는다. 뜻이 하나로 정해지지 않으면 '확인 필요'로 넘긴다. 문자 원문은 돌려주지 않는다.
const Parse = (() => {
  const J = typeof Journal !== "undefined" ? Journal : require("./model.js");
  const clean = (x) => String(x ?? "").normalize("NFKC").replace(/[​﻿]/g, "").replace(/\s+/g, " ").trim();

  // ── 칸 하나 읽기. 빈 칸은 null, 읽을 수 없으면 undefined ──
  function toNum(x) {
    if (typeof x === "number") return Number.isFinite(x) ? x : undefined; let t = clean(x).replace(/[₩원,\s]|상자|박스|개$/g, ""); if (!t || t === "-") return null; const neg = /^\((.+)\)$/.exec(t); if (neg) t = "-" + neg[1]; return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(t) ? +t : undefined;
  }
  const iso = (y, m, d) => { const x = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`; return J.isDay(x) ? x : undefined; };
  // 해가 없으면 오늘에서 가장 가까운 지난 날로 본다. guess는 그렇게 짐작했다는 표시
  function toDay(x, today = "") {
    if (x instanceof Date) return { d: Number.isNaN(+x) ? undefined : x.toISOString().slice(0, 10) }; if (x === null || x === undefined || clean(x) === "") return { d: null };
    if (typeof x === "number" && x > 20000 && x < 80000) return { d: new Date(Date.UTC(1899, 11, 30) + Math.floor(x) * 864e5).toISOString().slice(0, 10) }; const t = clean(x);
    let m = /^(\d{4})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})\s*[일.]?(?:\s*\(?[일월화수목금토]?\)?)?(?:[T\s]\d.*)?$/.exec(t) || /^(\d{4})(\d\d)(\d\d)$/.exec(t); if (m) return { d: iso(+m[1], +m[2], +m[3]) }; m = /^(\d\d)[-./](\d{1,2})[-./](\d{1,2})$/.exec(t); if (m) return { d: iso(2000 + +m[1], +m[2], +m[3]), guess: true };
    m = /^(\d{1,2})\s*[-./월]\s*(\d{1,2})\s*일?$/.exec(t); if (!m || !today) return { d: undefined }; const y = +today.slice(0, 4), a = iso(y, +m[1], +m[2]); return { d: a && a <= J.addDays(today, 7) ? a : iso(y - 1, +m[1], +m[2]), guess: true };
  }
  function toWt(x) { if (typeof x === "number") return { wt: x, unit: "" }; const m = /^([\d.]+)\s*(kg|g|키로|킬로|k)?$/i.exec(clean(x).replace("㎏", "kg")); return m && +m[1] > 0 ? { wt: +m[1], unit: !m[2] ? "" : m[2].toLowerCase() === "g" ? "g" : "kg" } : { wt: clean(x) === "" ? null : undefined, unit: "" }; }

  // ── 이름을 시장자료의 코드로. 못 찾으면 적힌 이름 그대로 두고 비교만 안 한다 ──
  const bare = (s) => clean(s).replace(/주식회사|\(주\)|\(공\)|\(수산\)|㈜|농협공판장|공판장|\s/g, "").toLowerCase();
  function namer({ items = {}, markets = {}, corps = {} }) {
    const I = Object.entries(items);
    const item = (t) => { const k = clean(t); const x = I.find(([, v]) => v.name === k); return x ? { item: x[0], itemName: x[1].name } : { item: "", itemName: k }; };
    const variety = (t, id) => { const k = clean(t); return I.filter(([i, v]) => (!id || i === id) && Object.values(v.vars || {}).includes(k)).map(([i, v]) => ({ item: i, itemName: v.name, variety: k })); };
    const market = (t) => { const k = clean(t).replace(/도매시장|농수산물|농산물|시장|\s/g, ""); if (!k) return { market: "", marketName: "" }; const L = Object.entries(markets), hit = L.filter(([c, n]) => c === k || n === k), near = hit.length ? hit : L.filter(([, n]) => n.endsWith(k) || k.endsWith(n)); return near.length === 1 ? { market: near[0][0], marketName: near[0][1] } : { market: "", marketName: clean(t) }; };
    const corp = (t, mk) => { const k = bare(t), all = Object.entries(corps).filter(([, [, m]]) => !mk || m === mk); if (!clean(t)) return { corp: "", corpName: "" }; const full = all.filter(([c, [n]]) => c === clean(t) || clean(n) === clean(t)), hit = full.length ? full : all.filter(([, [n]]) => k && bare(n) === k); return hit.length === 1 ? { corp: hit[0][0], corpName: hit[0][1][0], market: hit[0][1][1] } : { corp: "", corpName: clean(t), many: hit.length > 1 }; };
    const coop = (mk) => { const L = Object.entries(corps).filter(([, [n, m]]) => m === mk && /^농협/.test(n)); return L.length === 1 ? { corp: L[0][0], corpName: L[0][1][0] } : { corp: "" }; };
    return { item, variety, market, corp, coop, marketName: (c) => markets[c] || "" };
  }

  // ── 정산 문자 ──
  const GRADES = ["특", "상", "중", "하", "보통", "등외", "무등급"], LABEL = { price: /^(단가|경락가|낙찰가|경락단가|낙찰단가)$/, amount: /^(금액|판매액)$/, total: /^(합계|총액|총금액|총계|계|판매금액|낙찰금액|총판매금액)$/, cut: /^(공제|공제액|공제금액|공제합계|수수료|운송비|운임|하역비|선별비|자조금|비용)$/, net: /^(실수령액?|정산금액?|정산액|지급액|차인지급액)$/, paid: /^(입금액?|입금금액|송금액)$/ };
  const CUT = { 수수료: "fee", 운송비: "transport", 운임: "transport", 선별비: "sort", 하역비: "load", 자조금: "levy" };
  const DATES = { 경매: "auctionDate", 경매일: "auctionDate", 경락: "auctionDate", 낙찰: "auctionDate", 출하: "shipDate", 출하일: "shipDate", 정산: "settleDate", 정산일: "settleDate", 입금일: "payDate" }, SIZES = ["특대", "대", "소"];
  const TOKEN = new RegExp([String.raw`(?<day>20\d\d\s*[-./년]\s*\d{1,2}\s*[-./월]\s*\d{1,2}(?![\d-])일?|\d{1,2}\/\d{1,2}(?![\d/])|\d{1,2}월\s*\d{1,2}일)`, String.raw`(?<skip>0\d{1,2}[-) ]\d{3,4}-\d{4}|\d{2,6}-\d{2,6}-\d{2,}(?:-\d+)?(?!일))`, String.raw`(?<wt>\d+(?:\.\d+)?\s*(?:kg|키로|킬로|k|g)(?![a-z]))`, String.raw`(?<box>\d[\d,]*\s*(?:상자|박스|box|bx|짝|개))`, String.raw`(?<won>\d[\d,]*\s*원|\d{1,3}(?:,\d{3})+|\d{4,})`, String.raw`(?<num>\d+(?:\.\d+)?)`, String.raw`(?<head>\[[^\]]*\])`, String.raw`(?<word>[가-힣]+)`].join("|"), "gi");
  const int = (t) => +t.replace(/[^\d.]/g, "");
  // 문자의 머리말. 대괄호 안에서 시장·법인 쪽 말만 남긴다. 사람 이름은 규칙에도 남기지 않는다
  const headOf = (text) => [...clean(text).matchAll(/\[([^\]]*)\]/g)].map((m) => clean(m[1])).find((h) => /공판장|청과|농협|원협|시장|수산/.test(h)) || "";
  const ruleFor = (text, rules = []) => rules.find((r) => r.head && r.head === headOf(text));
  // 실제 문자로 확인한 이름만 넣는다. 다른 공판장은 문자를 받아 본 뒤에 더한다
  const ALIAS = { 가락공판장: "11000102" };
  // hints = 전표의 경매일·출하일. 해가 없는 날짜는 전표에 같은 월·일이 있으면 그 해로 본다. received = 문자를 받은 날(알면)
  function sms(text, { names, today = "", rule = null, hints = [], received = "" } = {}) {
    const N = names || namer({}), D = rule?.defaults || {}, out = [], sum = { total: null, net: null, paid: null, cut: 0, cuts: [] }, ctx = { dates: {}, guess: false, variety: "", item: "", itemName: "", market: "", marketName: "", corp: "", corpName: "", wt: null, unit: "kg" }, notes = []; let cur = null, cutName = "", label = "", when = "auctionDate", unknown = "", size = "";
    const src = String(text ?? "").normalize("NFKC").slice(0, 20000), shut = () => { if (cur && (cur.boxes !== null || cur.money.length)) out.push(cur); cur = null; }, open = () => { if (!cur || cur.money.length) { shut(); cur = { boxes: null, money: [], grade: "", odd: "", wt: ctx.wt, unit: ctx.unit, size, dates: { ...ctx.dates }, guess: ctx.guess, variety: ctx.variety, item: ctx.item, itemName: ctx.itemName, market: ctx.market, marketName: ctx.marketName, corp: ctx.corp, corpName: ctx.corpName, corpGuess: ctx.corpGuess }; size = ""; } return cur; };
    const place = (t) => { const known = names && ALIAS[clean(t).replace(/\s/g, "")], kc = known && N.corp(known); if (kc?.corp) { Object.assign(ctx, { corp: kc.corp, corpName: kc.corpName, corpGuess: false, market: kc.market, marketName: N.marketName(kc.market) }); return true; } const m = N.market(t.replace(/공판장|농협|청과.*/g, "")); if (m.market) Object.assign(ctx, m); const c = N.corp(t, ctx.market || undefined); if (c.corp) { Object.assign(ctx, { corp: c.corp, corpName: c.corpName, corpGuess: false }); if (!ctx.market) Object.assign(ctx, { market: c.market, marketName: N.marketName(c.market) }); return true; } if (/공판장/.test(t) && ctx.market) { const a = N.coop(ctx.market); if (a.corp) Object.assign(ctx, { corp: a.corp, corpName: a.corpName, corpGuess: true }); return true; } return !!m.market; };
    for (const line of src.split(/\r?\n/)) {
      label = ""; for (const m of line.matchAll(TOKEN)) {
        const g = m.groups, raw = m[0]; if (g.skip) continue;
        if (g.head) { shut(); const h = clean(raw.slice(1, -1)); if (!place(h) || !ctx.corp) h.split(" ").forEach((w) => /공판장|농협|청과|원협|시장|수산|가락/.test(w) && place(w)); continue; }
        if (g.day) { shut(); const d = toDay(raw.replace(/\s/g, ""), received || today), h = d.d && d.guess ? hints.find((x) => x && x.slice(5) === d.d.slice(5)) : ""; if (h) d.d = h; unknown = ""; if (d.d) { ctx.dates = when === "auctionDate" ? { ...ctx.dates, auctionDate: d.d } : { ...ctx.dates, [when]: d.d }; ctx.guess ||= !!d.guess; } else notes.push("올바르지 않은 날짜가 있습니다"); when = "auctionDate"; continue; }
        if (g.wt) { const w = toWt(raw.replace(/키로|킬로/, "kg").replace(/\s/g, "")); if (cur && !cur.money.length && cur.boxes === null) Object.assign(cur, { wt: w.wt, unit: w.unit || "kg" }); else shut(); ctx.wt = w.wt; ctx.unit = w.unit || "kg"; continue; }
        if (g.word) {
          const w = raw, real = rule?.grades?.[w] || w; if (/^(발신|님|고객|귀하|농가|안내|감사합니다|입니다|원|건)$/.test(w)) continue; const k = Object.keys(LABEL).find((x) => LABEL[x].test(w)); if (k) { if (["total", "cut", "net", "paid"].includes(k)) { shut(); cutName = w; } label = k; continue; } if (DATES[w]) { when = DATES[w]; continue; }
          if (GRADES.includes(real)) { if (cur && !cur.money.length && cur.boxes === null && !cur.grade) cur.grade = real; else { shut(); open().grade = real; } continue; } if (SIZES.includes(w)) { if (cur && !cur.money.length) cur.size = w; else size = w; continue; }
          const it = N.item(w); if (it.item) { shut(); Object.assign(ctx, it); continue; } const vs = N.variety(w, ctx.item || undefined); if (vs.length) { shut(); ctx.variety = w; if (vs.length === 1) Object.assign(ctx, { item: vs[0].item, itemName: vs[0].itemName }); continue; } if (place(w)) { shut(); continue; } if (/^(품종|품목|등급|수량|시장|법인|상자|규격|중량|거래|경매|완료|내역|낙찰)$/.test(w)) continue; if (cur?.money.length) shut(); unknown = /님$/.test(w) ? "" : w; continue;
        }
        const n = int(raw); if (["total", "cut", "net", "paid"].includes(label)) { if (g.won || (g.num && n >= 1000)) { if (label === "cut") { if (/^공제/.test(cutName) && sum.cuts.length) notes.push("공제 합계와 항목이 함께 있어 항목만 사용합니다"); else { sum.cut += n; sum.cuts.push({ key: CUT[cutName] || "other", name: cutName, v: n }); } } else sum[label] = n; label = ""; } continue; }
        if (g.box || (g.num && (!cur || cur.boxes === null))) { const c = open(); if (c.boxes !== null) { shut(); open(); } cur.boxes = n; if (!cur.grade && unknown) { cur.odd = unknown; } unknown = ""; continue; }
        if (g.won) { if (!cur) continue; cur.money.push({ v: n, k: label || "" }); label = ""; }
      }
    }
    shut();
    // 단가인지 금액인지: 곱해서 맞는 쪽 → 이름표 → 합계와 맞는 쪽 → 규칙. 그래도 모르면 단가로 넣어 두고 확인을 받는다
    const one = out.filter((c) => c.money.length === 1 && !c.money[0].k && c.boxes), rest = out.filter((c) => !one.includes(c)), solid = (c) => { const p = c.money.find((x) => x.k === "price"), a = c.money.find((x) => x.k === "amount"); if (a) return a.v; if (p) return p.v * c.boxes; if (c.money.length >= 2) { const [x, y] = [c.money[0].v, c.money[1].v]; return Math.max(x, y); } return 0; }, base = rest.reduce((s, c) => s + solid(c), 0), asP = base + one.reduce((s, c) => s + c.boxes * c.money[0].v, 0), asA = base + one.reduce((s, c) => s + c.money[0].v, 0), by = sum.total !== null && asP !== asA ? (asP === sum.total ? "price" : asA === sum.total ? "amount" : "") : "";
    const fill = (c, k) => c[k] || (out.filter((x) => x[k]).length === 0 ? ctx[k] : "") || D[k] || "";
    const rows = out.map((c) => {
      const why = [], bad = []; let price = null, amount = null; const M = c.money; if (!c.boxes) bad.push("상자 수 확인 불가"); if (!M.length) bad.push("금액 확인 불가"); if (M.length > 2) why.push("금액이 3개 이상이므로 처음 2개만 인식함");
      if (M.length >= 2 && c.boxes) { const p = M.find((x) => x.k === "price")?.v ?? Math.min(M[0].v, M[1].v), a = M.find((x) => x.k === "amount")?.v ?? Math.max(M[0].v, M[1].v); price = p; amount = a; } else if (M.length === 1) { const k = M[0].k || by || rule?.money || (c.boxes === 1 ? "price" : ""); if (k === "amount") { amount = M[0].v; price = c.boxes && Number.isInteger(amount / c.boxes) ? amount / c.boxes : null; } else { price = M[0].v; if (!k) why.push("단가인지 금액인지 확인"); } }
      const gap = price !== null && amount !== null && c.boxes ? price * c.boxes - amount : 0; if (!c.grade) why.push(c.odd ? `등급 '${c.odd}'을 미확인` : "등급 없음"); const wt = c.wt ?? D.wt ?? null; if (wt === null) why.push("중량 없음"); const variety = fill(c, "variety"); if (!variety) why.push("품종 없음"); if (!c.dates.auctionDate && !c.dates.shipDate) why.push("날짜 없음"); else if (c.guess && !rule) why.push("연도를 추정함"); const corp = fill(c, "corp"); if (!corp) why.push("법인 확인"); else if (c.corpGuess && !rule) why.push(`공판장을 ${c.corpName}으로 추정함`);
      return { dates: c.dates, market: fill(c, "market"), marketName: fill(c, "marketName"), corp, corpName: fill(c, "corpName"), item: fill(c, "item"), itemName: fill(c, "itemName"), row: { variety, grade: c.grade, odd: c.odd, size: c.size, pack: "", wt, unit: c.wt === null ? D.unit || "kg" : c.unit, boxes: c.boxes, price, amount }, state: bad.length ? "bad" : gap ? "gap" : why.length ? "check" : "ok", why: [...bad, ...(gap ? [`단가×상자 수(${price * c.boxes})와 금액(${amount})이 다름`] : []), ...why] };
    });
    const got = rows.reduce((s, r) => s + (r.row.amount ?? (r.row.price || 0) * (r.row.boxes || 0)), 0), off = sum.total !== null && rows.length ? sum.total - got : 0; if (off) notes.push(`문자의 합계 ${sum.total.toLocaleString("ko")}원과 읽은 금액 ${got.toLocaleString("ko")}원이 다릅니다`);
    return { rows, ...sum, got, off, head: headOf(text), notes: [...new Set(notes)], ok: rows.length > 0 };
  }
  const SMS_STATE = { ok: "정확", check: "확인 필요", bad: "읽지 못함", gap: "계산 불일치" };

  // ── 표 읽기 ──
  // UTF-8로 읽히지 않으면 한국 엑셀의 CP949로 읽는다. 둘 다 아니면 알 수 없다고 한다
  function decode(buf) { const b = new Uint8Array(buf); if (b[0] === 0x50 && b[1] === 0x4b) throw Error("엑셀 파일입니다. 파일 이름이 .xlsx인지 확인해 주세요"); if ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff)) return { text: new TextDecoder(b[0] === 0xff ? "utf-16le" : "utf-16be").decode(b), enc: "UTF-16" }; try { return { text: new TextDecoder("utf-8", { fatal: true }).decode(b), enc: b[0] === 0xef ? "UTF-8(BOM)" : "UTF-8" }; } catch { try { return { text: new TextDecoder("euc-kr", { fatal: true }).decode(b), enc: "CP949" }; } catch { throw Error("문자 인코딩을 확인할 수 없는 파일입니다. 엑셀에서 'CSV UTF-8'로 저장한 후 다시 시도해 주세요"); } } }
  function table(text, sep = "", keep = false) {      // keep = 빈 줄도 남긴다(원본 줄 번호를 말해야 할 때)
    const t = String(text).replace(/^﻿/, ""), first = t.split("\n", 12); sep ||= ["\t", ",", ";"].map((s) => [Math.max(...first.map((l) => l.split(s).length)), s]).sort((a, b) => b[0] - a[0])[0][1]; const rows = []; let row = [], cell = "", q = false, was = false;
    for (let i = 0; i < t.length; i++) { const c = t[i]; if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; } else if (c === '"' && cell === "" && !was) q = was = true; else if (c === sep) { row.push(cell); cell = ""; was = false; } else if (c === "\n") { row.push(cell.replace(/\r$/, "")); rows.push(row); row = []; cell = ""; was = false; } else cell += c; }
    if (q) throw Error("따옴표가 닫히지 않은 파일입니다"); if (cell !== "" || row.length) { row.push(cell.replace(/\r$/, "")); rows.push(row); } return rows.filter((r) => keep || r.some((x) => clean(x) !== "")).map((r) => r.map((x) => x.replace(/^'(?=[=+\-@])/, "")));      // 우리가 내보낼 때 붙인 수식 방지 따옴표를 뗀다
  }
  const FIELDS = { ref: ["출하번호", ["전표번호", "번호"]], shipDate: ["출하일", ["출하일자", "출하날짜", "발송일"]], auctionDate: ["경매일", ["경매일자", "거래일", "거래일자", "경락일", "경락일자", "낙찰일", "날짜", "일자", "판매일"]], market: ["시장", ["도매시장", "시장명", "출하처", "출하시장"]], corp: ["법인", ["도매법인", "법인명", "공판장", "청과"]], item: ["품목", ["품목명", "작물"]], variety: ["품종", ["품종명"]], grade: ["등급", ["등급명"]], size: ["크기", ["크기명", "과수"]], pack: ["포장", ["포장재", "포장명"]], wt: ["중량", ["무게", "단량", "단위중량", "규격", "상자무게", "중량(kg)"]], unit: ["단위", ["단위명"]], boxes: ["상자 수", ["상자", "수량", "박스", "박스수", "물량", "출하수량", "출하상자"]], sold: ["판매 상자", ["판매수량", "낙찰수량"]], price: ["단가", ["낙찰가", "경락가", "낙찰단가", "경락단가", "가격", "상자단가"]], amount: ["금액", ["판매금액", "낙찰금액", "총액", "매출", "출하금액"]], adjust: ["조정금액", []], trade: ["거래 방식", ["매매방법", "거래방법"]], status: ["상태", []], settled: ["실제 정산금액", ["정산금액", "정산액"]], settleDate: ["정산일", ["정산일자"]], paid: ["실제 입금금액", ["입금액", "입금금액"]], payDate: ["입금일", ["입금일자"]], fee: ["수수료", ["공판장 수수료", "상장수수료"]], transport: ["운송비", ["운임"]], rowMemo: ["줄 메모", []], memo: ["메모", ["비고", "적요"]] }, NEED = ["boxes"], NUMS = ["boxes", "sold", "price", "amount", "adjust", "settled", "paid", "fee", "transport"], DAYS = ["shipDate", "auctionDate", "settleDate", "payDate"];
  const flat = (s) => clean(s).replace(/[\s_·]/g, "").toLowerCase();
  // 이름표를 보고 열을 맞춘다. 정확히 같은 이름만 쓰고, 두 번 나오면 앞의 것
  function guessMap(head) { const H = head.map(flat), map = {}; for (const [k, [n, more]] of Object.entries(FIELDS)) { for (const x of [n, ...more]) { const i = H.indexOf(flat(x)); if (i >= 0 && !Object.values(map).includes(i)) { map[k] = i; break; } } } return map; }
  function headRow(rows) { let best = [0, 0]; rows.slice(0, 15).forEach((r, i) => { const n = Object.keys(guessMap(r.map((x) => (x instanceof Date ? "" : x)))).length; if (n > best[1]) best = [i, n]; }); return best[1] >= 2 ? best[0] : -1; }
  // 표 한 줄 = 규격 한 줄. error가 있는 줄은 고를 수 없다
  function lines(rows, map, { names, today = "", defaults = {}, from = 0 } = {}) {
    const N = names || namer({}), at = (r, k) => (map[k] === undefined || map[k] < 0 ? undefined : r[map[k]]), STAT = Object.fromEntries(Object.entries(J.STATUS).map(([k, v]) => [v, k]));
    return rows.map((r, i) => {
      const error = [], warn = [], s = {}, o = {}, txt = (k) => clean(at(r, k) ?? ""); if (/^(합계|소계|총계|계)$/.test(clean(r.find((x) => clean(x) !== "")))) return { n: from + i + 1, skip: "합계 줄", error: ["합계 줄은 건너뜀"], warn, s, row: o };
      for (const k of DAYS) { const d = toDay(at(r, k), today); if (d.d === undefined) error.push(`${FIELDS[k][0]}을(를) 확인할 수 없음(${txt(k).slice(0, 20)})`); s[k] = d.d || (at(r, k) === undefined ? defaults[k] : "") || ""; if (d.guess && d.d) warn.push(`${FIELDS[k][0]}의 연도를 추정함`); }
      for (const k of NUMS) { const v = toNum(at(r, k)); if (v === undefined) error.push(`${FIELDS[k][0]}이 숫자가 아님(${txt(k).slice(0, 20)})`); else if (v < 0 && k !== "adjust") error.push(`${FIELDS[k][0]}이 음수임`); (["settled", "paid", "fee", "transport"].includes(k) ? s : o)[k] = v ?? null; }
      const w = toWt(at(r, "wt") ?? ""), u = txt("unit").toLowerCase().replace("㎏", "kg"); if (w.wt === undefined) error.push(`중량을(를) 확인할 수 없음(${txt("wt").slice(0, 20)})`); o.wt = w.wt ?? defaults.wt ?? null; o.unit = w.unit || (u === "g" ? "g" : u === "" || u === "kg" ? "kg" : u); if (!["kg", "g"].includes(o.unit)) { error.push(`알 수 없는 단위(${u.slice(0, 10)})`); o.unit = "kg"; }
      Object.assign(s, N.item(txt("item") || defaults.itemName || "")); const m = N.market(txt("market") || defaults.marketName || ""), c = N.corp(txt("corp") || defaults.corpName || "", m.market || undefined); Object.assign(s, m, { corp: c.corp, corpName: c.corpName }); if (c.corp && !m.market && !m.marketName) Object.assign(s, { market: c.market, marketName: N.marketName(c.market) });
      const grade = txt("grade"); Object.assign(o, { variety: txt("variety") || defaults.variety || "", grade: defaults.grades?.[grade] || grade, size: txt("size"), pack: txt("pack"), memo: txt("rowMemo").slice(0, 300) }); if (!s.itemName && o.variety) { const v = N.variety(o.variety); if (v.length === 1) Object.assign(s, { item: v[0].item, itemName: v[0].itemName }); }
      Object.assign(s, { trade: txt("trade") || defaults.trade || "경매", memo: txt("memo").slice(0, 5000), ref: txt("ref"), status: ["draft", "plan", "settling", "failed", "returned", "canceled"].includes(STAT[txt("status")]) ? STAT[txt("status")] : "auto" });
      if (!s.shipDate && !s.auctionDate) error.push("날짜 없음"); if (!(o.boxes > 0)) error.push("상자 수 없음"); if (!s.itemName) error.push("품목 없음"); if (o.sold !== null && o.sold > o.boxes) error.push("판매 상자가 출하 상자보다 많음"); if (o.sold === o.boxes) o.sold = null; if (o.wt === null) warn.push("중량 없음"); if (o.price === null && o.amount === null) warn.push("단가 없음"); if (o.price !== null && o.amount !== null && s.status === "auto" && Math.abs(o.price * (o.sold ?? o.boxes) - o.amount) >= 1) warn.push("단가×상자 수와 금액이 다름"); if (s.marketName && !s.market) warn.push("시장자료에 없는 시장 이름"); if (s.corpName && !s.corp) warn.push("시장자료에 없는 법인 이름"); if (s.itemName && !s.item) warn.push("시장자료에 없는 품목 이름");
      if (o.price !== null && o.amount !== null && Math.abs(o.price * (o.sold ?? o.boxes) - o.amount) < 1) o.amount = null; if (s.status !== "auto") o.amount = null;      // 곱해서 맞는 금액은 따로 두지 않는다(단가를 고치면 함께 바뀌게)
      return { n: from + i + 1, error, warn, s, row: o };
    });
  }
  // 번호가 있으면 번호로, 없으면 날짜·시장·법인·품목·거래 방식이 같은 줄을 한 출하로 묶는다. by="each"면 줄마다 따로
  function ships(list, extra = {}, by = "head") {
    const m = new Map(); list.forEach((x, i) => { const { fee, transport, ref, ...s } = x.s, k = by === "each" ? i : JSON.stringify([ref || "", s.shipDate, s.auctionDate, s.marketName, s.corpName, s.itemName, s.trade, s.status]); if (!m.has(k)) m.set(k, J.blank({ ...s, settled: null, paid: null, ...extra, rows: [] })); const t = m.get(k); t.rows.push(J.blankRow(x.row)); x.group = t;
      for (const f of ["settled", "paid"]) if (t[f] === null) t[f] = s[f] ?? null; for (const [key, v] of [["fee", fee], ["transport", transport]]) if (v > 0) { const l = t.costs.actual.find((l) => l.key === key); if (l) l.v += v; else t.costs.actual.push({ key, name: J.LINES[key][0], sign: -1, v, per: "total" }); } if (s.memo && !t.memo.includes(s.memo)) t.memo = [t.memo, s.memo].filter(Boolean).join(" / "); });
    for (const t of m.values()) { const v = new Set(t.rows.map((r) => r.variety)); if (v.size === 1) t.variety = [...v][0]; } return [...m.values()];
  }
  // 표 모양이 같은 파일을 다시 알아보는 이름표의 도장
  const signature = (head) => head.map(flat).join("|");
  // 셀 여러 칸을 복사해 붙였을 때
  const cells = (text) => String(text).replace(/\r?\n$/, "").split(/\r?\n/).map((l) => l.split("\t"));
  return { ALIAS, clean, toNum, toDay, toWt, namer, sms, SMS_STATE, headOf, ruleFor, decode, table, FIELDS, NEED, guessMap, headRow, lines, ships, signature, cells };
})();
if (typeof module !== "undefined") module.exports = Parse;
