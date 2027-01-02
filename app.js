const $ = (s) => document.querySelector(s),
  V = document.body.id,
  A = V === "a",
  B = V === "b",
  C = V === "c";
const esc = (x) =>
  String(x ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll('"', "&quot;");
const num = (x) => (x == null ? "—" : Math.round(x).toLocaleString("ko")),
  money = (x) => (x >= 1e8 ? (x / 1e8).toFixed(1) + "억원" : num(x) + "원");
const qty = (r) =>
  r.u === "kg" && r.q >= 1000
    ? (r.q / 1000).toLocaleString("ko", { maximumFractionDigits: 1 }) + "톤"
    : r.q.toLocaleString("ko") + r.u;
const shift = (d, n) =>
  new Date(+new Date(d) + 86400000 * n).toISOString().slice(0, 10);
const pct = (p, o) => (p > 0 && o > 0 ? (p / o - 1) * 100 : null);
const change = (x) =>
  x == null
    ? "—"
    : `<b class="${x > 0.05 ? "up" : x < -0.05 ? "down" : "neutral"}">${x > 0.05 ? "▲ " : x < -0.05 ? "▼ " : ""}${Math.abs(x) <= 0.05 ? "변동 없음" : Math.abs(x).toFixed(1) + "%"}</b>`;
// 날짜는 2026-12-26 (토) 형식, 오늘은 한국시간 기준
const dayOf = (d) => d + " (" + "일월화수목금토"[new Date(d + "T12:00:00+09:00").getDay()] + ")";
const today = () => new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10);
const btn = (t, act, x = "", cls = "") =>
  `<button data-act="${act}" data-x="${esc(x)}" class="${cls}">${t}</button>`;
const sel = (key, list, val) =>
  `<select aria-label="${{ mk: "도매시장", pd: "조회기간", size: "표시 개수", id: "품목", u: "가격 단위", part: "상세 조건", unit: "상세 가격 단위" }[key]}" data-key="${key}">${list.map(([x, t]) => `<option value="${esc(x)}" ${x == val ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>`;
const cache = new Map();
function get(k) {
  if (!cache.has(k))
    cache.set(
      k,
      fetch("data/" + k + ".json")
        .then((r) => {
          if (!r.ok) throw Error(k);
          // 이름을 화면 여러 곳에 그대로 넣으므로 읽을 때 태그가 될 글자를 지운다
          return r.text().then((t) => JSON.parse(t, (_, v) => (typeof v === "string" ? v.replace(/[<>"']/g, "") : v)));
        })
        .catch((e) => {
          cache.delete(k);
          throw e;
        }),
    );
  return cache.get(k);
}
const key = "nongsan.site.2." + V,
  common = "nongsan.site.shared.3";
let mem = { fav: [], seen: [], terms: [], saved: [], font: 16 },
  timer;
try {
  Object.assign(mem, JSON.parse(localStorage.getItem(key)));
  const shared = JSON.parse(localStorage.getItem(common));
  if (shared) Object.assign(mem, shared);
  else
    for (const v of "abc")
      if (v !== V) {
        const old = JSON.parse(localStorage.getItem("nongsan.site.2." + v));
        for (const k of ["fav", "saved", "seen", "terms"])
          if (old?.[k]) mem[k] = [...new Set([...mem[k], ...old[k]])];
      }
} catch {}
// 예전에 저장한 조건과 공유 주소에 "경남" 같은 별칭이 남아 있어도 같은 산지로 연다
const region = (x) => {
  if (x?.part?.startsWith?.("p"))
    x.part = "p" + Regions.name(x.part.slice(1));
  return x;
};
[...mem.fav, ...mem.saved, mem.last].forEach(region);
// 예전 글자 크기(px)와 선명한 화면은 공통 화면 설정(next/view.js)으로 한 번 옮긴다
if (localStorage.getItem("nongsan.view") === null) {
  View.set("size", mem.font >= 20 ? "xl" : mem.font >= 18 ? "lg" : "base");
  if (mem.vivid) View.set("contrast", "more");
}
window.addEventListener("storage", (e) => {
  if (e.key === common && e.newValue) {
    try {
      Object.assign(mem, JSON.parse(e.newValue));
    } catch {}
  }
});
function notice(t) {
  $("#toast").textContent = t;
  clearTimeout(timer);
  timer = setTimeout(() => ($("#toast").textContent = ""), 2600);
}
function save() {
  try {
    localStorage.setItem(key, JSON.stringify(mem));
    const { last, ...settings } = mem;
    localStorage.setItem(common, JSON.stringify(settings));
  } catch {
    notice("브라우저 저장 실패 · 현재 창에서만 유지됩니다");
  }
}
const init = {
  cat: "fruit",
  id: "",
  mk: "",
  pd: "30",
  sort: "a",
  dir: -1,
  page: 1,
  size: 15,
  tab: "m",
  order: "a",
  way: -1,
  query: "",
  open: false,
  u: "",
  unit: "",
  part: "",
  wide: false,
  expanded: false,
  extra: false,
  checked: [],
  from: "",
  to: "",
  variety: "",
};
let s,
  items,
  groups,
  markets,
  dates,
  status,
  last,
  prev,
  week,
  rows,
  all,
  current,
  rev = 0,
  chart,
  files = {},
  hidden = new Set();
function read() {
  try {
    const params = new URLSearchParams(location.search);
    const direct = find(params.get("item"));
    // 예전 주소는 #뒤에 조건 JSON을 담았다. 그대로 읽고, 새 주소는 쿼리 값을 읽는다
    let legacy = null;
    try {
      legacy = location.hash.length > 1 ? JSON.parse(decodeURIComponent(location.hash.slice(1))) : null;
    } catch {}
    const fromQuery = [...params.keys()].some((k) => k !== "view")
      ? {
          id: direct?.id || "",
          cat: direct?.cat || init.cat,
          open: !!direct,
          mk: params.get("market") || "",
          pd: params.get("pd") || init.pd,
          from: params.get("from") || "",
          to: params.get("to") || "",
          tab: params.get("tab") || init.tab,
          part: params.get("part") || "",
          unit: params.get("unit") || "",
          u: params.get("u") || "",
          query: params.get("q") || "",
          variety: params.get("variety") || "",
        }
      : null;
    const raw = legacy ?? fromQuery ?? mem.last;
    const v = { ...init };
    for (const k of Object.keys(v))
      if (
        typeof raw?.[k] === typeof v[k] &&
        (!Array.isArray(v[k]) || Array.isArray(raw[k]))
      )
        v[k] = raw[k];
    if (
      !Object.hasOwn(tabs, v.tab) ||
      !periods.some(([p]) => p === v.pd) ||
      !groups.some((g) => g.id === v.cat) ||
      (v.mk && !markets.some((m) => m.code === v.mk)) ||
      (v.pd === "custom" &&
        ![v.from, v.to].every((d) => /^\d{4}-\d\d-\d\d$/.test(d))) ||
      v.size < 1 ||
      v.page < 1
    )
      return { ...init };
    if (
      v.id &&
      !groups.find((g) => g.id === v.cat)?.every.some((i) => i.id === v.id)
    )
      return { ...init };
    if (v.variety && !(find(v.id)?.subs || []).some((x) => x.code === v.variety)) v.variety = "";
    if (v.part && !["g", "z", "p", "c"].includes(v.part[0])) v.part = "";
    if (v.part) v.mk = "";
    region(v);
    if (
      !["label", "p", "q", "a", "hi", "lo", "c", "w", "diff"].includes(v.sort)
    )
      v.sort = "a";
    if (!["label", "p", "q", "a", "hi", "lo", "share", "d"].includes(v.order))
      v.order = "a";
    return v;
  } catch {
    return { ...init };
  }
}
// 공유 주소: 기본값과 화면 상태(페이지·펼침·체크)는 뺀 조회 조건만 짧게 담는다
function publicPath(state, view = V) {
  const q = new URLSearchParams();
  if (state.id && (state.open || !C)) q.set("item", state.id);
  if (state.id && state.variety) q.set("variety", state.variety);
  if (state.mk) q.set("market", state.mk);
  if (state.pd !== init.pd) q.set("pd", state.pd);
  if (state.pd === "custom") {
    q.set("from", state.from);
    q.set("to", state.to);
  }
  if (state.tab !== init.tab) q.set("tab", state.tab);
  if (state.part) q.set("part", state.part);
  if (state.unit) q.set("unit", state.unit);
  if (state.u) q.set("u", state.u);
  if (state.query) q.set("q", state.query);
  q.set("view", view);
  return "./?" + q;
}
history.scrollRestoration = "manual";
function go(o, top = false) {
  const steps =
    C && (o.open ?? s.open)
      ? !s.open
        ? 1
        : history.state?.steps
          ? history.state.steps + 1
          : 0
      : 0;
  history.replaceState(
    { ...history.state, y: scrollY, t: $(".grid")?.scrollTop },
    "",
  );
  history.pushState({ steps }, "", publicPath({ ...s, ...o }));
  Object.assign(s, o);
  render();
  if (top) scrollTo(0, 0);
}
onpopstate = (e) => {
  s = read();
  render().then(() => {
    scrollTo(0, e.state?.y || 0);
    if ($(".grid")) $(".grid").scrollTop = e.state?.t || 0;
  });
};
const find = (id) => items.find((i) => i.id === id),
  mk = (k) => markets.find((m) => m.code === k)?.name || k || "전국";
function pick(id, search = false, variety = "") {
  const i = find(id);
  if (!i) return;
  mem.seen = [id, ...mem.seen.filter((x) => x !== id)].slice(0, 8);
  let q = $("#q").value.trim();
  if (search && q)
    mem.terms = [q, ...mem.terms.filter((t) => t !== q)].slice(0, 6);
  $("#suggest").hidden = true;
  go(
    {
      id,
      variety,
      cat: i.cat,
      unit: "",
      open: true,
      part: "",
      wide: false,
      ...(search
        ? { query: q || i.name, page: 1, u: "", sort: "a", dir: -1 }
        : !match(i, s.query)
          ? { query: "", page: 1 }
          : {}),
    },
    search || C || B,
  );
}
const stale = (i) => (i.live ? "" : " · 최근 거래 " + i.last);
const match = (i, q) =>
  q
    .split(/\s+/)
    .filter(Boolean)
    .every((t) => i.label?.includes(t) || i.subs?.some((x) => x.name?.includes(t)));
// 검색 순서: 1 품목명 일치 · 2 품종명 일치 · 3 품목+품종 조합 · 5 부분 일치 (별칭 자료는 없다)
// 품종 결과는 '딸기 > 설향'으로 보이고, 가격은 품목 전체 기준이다
const hitsOf = (q) => {
  const t = q.split(/\s+/).filter(Boolean), out = [];
  if (!t.length) return out;
  for (const i of items)
    for (const c of [null, ...(i.subs || []).filter((x) => !["00", "99"].includes(x.code))]) {
      const name = (c ? c.name : i.name) || "";
      const rank = !c && name === q ? 1 : c && name === q ? 2 : c && t.length > 1 && t.includes(i.name) && t.includes(c.name) ? 3 : t.every((x) => name.includes(x)) ? 5 : 0;
      if (rank)
        out.push({ rank, i, v: !!c, x: c ? i.id + ":" + c.code : i.id, title: c ? i.name + " > " + c.name : i.label });
    }
  return out
    .sort((a, b) => a.rank - b.rank || Number(!stale(b.i)) - Number(!stale(a.i)))
    .slice(0, 30);
};
let idx = -1;
function suggest() {
  const q = $("#q").value.trim(),
    box = $("#suggest");
  idx = -1;
  const hits = hitsOf(q);
  box.hidden = false;
  $("#q").setAttribute("aria-expanded", "true");
  $("#q").removeAttribute("aria-activedescendant");
  box.innerHTML = !q
    ? `<small>최근 검색</small> ${mem.terms.map((t) => btn(esc(t), "term", t)).join("") || "없음"} ${btn("기록 삭제", "forget")}<hr>최근 조회 ${recent()}`
    : hits
        .map((h) =>
          btn(
            `<strong>${esc(h.title)}</strong> <small>${h.i.group} · ${h.i.g} · ${h.v ? "품종 · 가격은 품목 전체 기준" : "품목 전체"}${stale(h.i)}</small>`,
            "hit",
            h.x,
          ),
        )
        .join("") || "검색 결과가 없습니다. 품목명의 일부로 다시 검색해 주세요.";
  box.setAttribute("role", q ? "listbox" : "group");
  box.querySelectorAll("[data-act=hit]").forEach((el, i) => {
    el.id = "option-" + i;
    if (q) {
      el.setAttribute("role", "option");
      el.setAttribute("aria-selected", "false");
    }
  });
}
const recent = () =>
  mem.seen
    .filter(find)
    .map((id) => btn(find(id).label, "hit", id))
    .join("") || "없음";
const isFav = (id, board = false) =>
  mem.fav.some(
    (x) =>
      x.id === id &&
      (board ||
        (x.mk === s.mk && x.part === s.part && (x.unit || "") === s.unit)),
  );
const star = (id, board = false) =>
  `<button class="star" aria-label="${find(id).label} 관심" aria-pressed="${isFav(id, board)}" data-act="fav" data-x="${id}">${isFav(id, board) ? "★" : "☆"}</button>`;
function modal(title, html) {
  $("#dlg").innerHTML =
    `<div class="line"><h2>${title}</h2>${btn("닫기 ×", "close")}</div>${html}`;
  $("#dlg").showModal();
}
function library() {
  modal(
    "관심 품목과 저장 조건",
    ["fav", "saved"]
      .map(
        (k) =>
          `<h3>${k === "fav" ? "관심 품목" : "저장한 조회"}</h3>` +
          (mem[k]
            .map(
              (x, j) =>
                `<div class="line">${btn(esc((find(x.id)?.label || "전체") + " · " + scopeName(x) + (x.unit ? " · 원/" + x.unit : "") + " · " + period(x)), "restore", k + j)}${btn("삭제", "remove", k + j)}</div>`,
            )
            .join("") || "저장된 항목이 없습니다."),
      )
      .join("") +
      `<p>이 브라우저에만 저장됩니다.</p>${btn("최근 기록 및 마지막 조건 삭제", "forget")}`,
  );
}
const periods = [
  ["7", "7일"],
  ["30", "1개월"],
  ["90", "3개월"],
  ["180", "6개월"],
  ["365", "1년"],
  ["1095", "3년"],
  ["all", "전체"],
  ["custom", "직접 선택"],
];
const period = (x) =>
  x.pd === "custom"
    ? x.from + " ~ " + x.to
    : periods.find((p) => p[0] === x.pd)?.[1];
const tabs = {
  m: "시장별",
  g: "등급별",
  p: "산지별",
  c: "법인별",
  z: "크기별",
  d: "일별 시세",
};
function sortBy(list, k, d) {
  return list.sort((a, b) =>
    a[k] == null
      ? 1
      : b[k] == null
        ? -1
        : d *
          (["p", "q", "diff"].includes(k) && a.u !== b.u
            ? a.u.localeCompare(b.u)
            : typeof a[k] === "string"
              ? a[k].localeCompare(b[k], "ko")
              : a[k] - b[k]),
  );
}
function heads(cols, detail = false) {
  const k = detail ? s.order : s.sort,
    d = detail ? s.way : s.dir;
  return Object.entries(cols)
    .map(
      ([x, t]) =>
        `<th aria-sort="${k === x ? (d === 1 ? "ascending" : "descending") : "none"}">${btn(t + (k === x ? (d === 1 ? " ↑" : " ↓") : " ↕"), detail ? "order" : "sort", x)}</th>`,
    )
    .join("");
}
function board() {
  let small = ["c", "w"].includes(s.sort);
  rows = sortBy(
    all.filter(
      (i) =>
        (!small || i.a >= 1e7) && (!s.u || i.u === s.u) && match(i, s.query),
    ),
    s.sort,
    s.dir,
  );
  const pages = Math.max(1, Math.ceil(rows.length / s.size));
  s.page = Math.min(pages, s.page);
  files.board = [
    "전국시세",
    [
      "날짜",
      "품목",
      "평균가(원)",
      "단위",
      "직전 대비(%)",
      "1주 대비(%)",
      "수량",
      "정산금액(원)",
      "최고가(원)",
      "최저가(원)",
      "자료 상태",
    ],
    rows.map((r) => [
      last,
      r.label,
      r.p,
      r.u,
      r.c,
      r.w,
      r.q,
      r.a,
      r.hi,
      r.lo,
      r.issue,
    ]),
  ];
  const cols = {
    label: "품목",
    p: "평균가",
    c: "직전 대비",
    w: "1주 대비",
    q: "출하량",
    a: "정산금액",
    ...(s.extra ? { hi: "최고가", lo: "최저가", diff: "차액(원)" } : {}),
  };
  return `<section id="board"><div class="pad"><div class="line"><h2>전국 시세 <em>${rows.length}개</em></h2><div>${btn("비교 " + s.checked.length, "compare")} ${btn("표 설정", "columns")} ${btn(s.wide ? "기본 보기" : "넓게", "wide")} ${btn("↓ CSV 저장", "csv", "board", "primary")}</div></div>
 <small>${last} 정산 · 직전 ${prev} · 1주 전 ${week} ${small ? "· 1천만원 이상만 표시" : ""}</small>
 ${s.query ? btn(esc(s.query) + " ×", "clear") : ""}${s.u ? btn(esc(s.u) + " ×", "unit") : ""}</div>
 <div class="grid"><table><thead><tr><th>관심</th>${heads(cols)}</tr></thead><tbody>${rows
   .slice((s.page - 1) * s.size, s.page * s.size)
   .map(
     (r) =>
       `<tr data-act="pick" data-x="${r.id}" class="${r.id === s.id ? "selected" : ""}"><td>${star(r.id, true)}</td><td><input type="checkbox" aria-label="${r.label} 비교" data-check="${r.id}" ${s.checked.includes(r.id) ? "checked" : ""}> <a href="${esc(publicPath({ ...s, id: r.id, open: true, part: "", unit: "", variety: "" }))}">${r.label}</a>${r.issue ? " · 검증 필요" : ""}</td><td><strong>${num(r.p)}</strong> <small>원/${r.u}</small></td><td>${change(r.c)}</td><td>${change(r.w)}</td><td>${qty(r)}</td><td>${money(r.a)}</td>${s.extra ? `<td>${num(r.hi)}</td><td>${num(r.lo)}</td><td>${num(r.diff)}</td>` : ""}</tr>`,
   )
   .join(
     "",
   )}</tbody></table>${rows.length ? "" : "<p>거래 자료가 없습니다. 검색어 또는 단위를 변경해 주세요.</p>"}</div>
 <div class="pad line">${sel(
   "size",
   [15, 30, 50, 100].map((x) => [x, x + "개씩"]),
   s.size,
 )}<div>${btn("이전", "page", Math.max(1, s.page - 1))}　${s.page} / ${pages}　${btn("다음", "page", Math.min(pages, s.page + 1))}</div>${btn("초기화", "reset")}</div></section>`;
}
function summary() {
  let big = all
    .filter((x) => x.a >= 1e7 && x.c != null)
    .sort((a, b) => b.c - a.c);
  const cell = (t, r, val) =>
    btn(
      `<small>${t}</small><strong>${r?.label || "—"}</strong> ${r ? val(r) : ""}`,
      r ? "pick" : "info",
      r?.id,
    );
  return `<section class="strip">${cell(
    "상승률 1위",
    big.find((r) => r.c > 0),
    (r) => change(r.c),
  )}${cell(
    "하락률 1위",
    big.reverse().find((r) => r.c < 0),
    (r) => change(r.c),
  )}${cell("정산금액 1위", all[0], (r) => money(r.a))}${btn(`<small>${current.name} 전국 정산금액</small><strong>${money(all.reduce((a, r) => a + r.a, 0))}</strong> ${all.length}개`, "cat", s.cat)}</section>`;
}

let lastBoard = "",
  lastLayout = "";
function scopeName(x) {
  const k = x.part?.[0],
    name = x.part?.slice(1);
  const value =
    k === "c"
      ? mk(name.split("|")[0]) + " " + name.split("|").slice(1).join("|")
      : name === "."
        ? "표시 없음"
        : name;
  return mk(x.mk) + (k ? " · " + tabs[k] + " " + value : "");
}
async function monthly(id, dates, extra, failed) {
  const months = [...new Set(dates.map((d) => d.slice(0, 7)))];
  const results = await Promise.allSettled(
    months.map((m) => get("detail/" + id + "/" + m)),
  );
  results.forEach((r, i) => {
    if (r.status === "fulfilled" && r.value?.days)
      Object.assign(extra, r.value.days);
    else failed.add(months[i]);
  });
}
async function loadDetail(item, state, token) {
  const { days } = await get("items/" + item.id);
  if (token !== rev) return;
  const ds = Object.keys(days).sort(),
    end = ds.at(-1);
  const start =
    state.pd === "custom"
      ? state.from
      : state.pd === "all"
        ? ds[0]
        : shift(end, 1 - Number(state.pd));
  const stop = state.pd === "custom" ? state.to : end;
  const range = ds.filter((d) => d >= start && d <= stop);
  const { unit, options, valid } = Quotes.units(days, range, state.unit);
  const field = state.part.slice(0, 1),
    name = state.part.slice(1);
  const extra = {},
    failed = new Set(),
    needs = (k) => ["p", "z", "c"].includes(k);
  const source = (d, f) => {
    const record = days[d][f] || extra[d]?.[f] || {};
    return f === "p" ? Regions.merge(record) : record;
  };
  const value = (d) =>
    field
      ? source(d, field)[name]
      : state.mk
        ? days[d].m[state.mk]
        : [days[d].q, days[d].a];
  if (needs(field) || needs(state.tab)) {
    await monthly(item.id, valid, extra, failed);
    if (token !== rev) return;
    if (needs(field)) {
      const lastDay = valid.filter((d) => value(d)?.[0] > 0).at(-1);
      if (lastDay) {
        const targets = [7, 30, 365].map((n) => shift(lastDay, -n));
        const history = ds.filter(
          (d) =>
            d < start &&
            days[d].u === unit &&
            !extra[d] &&
            (targets.some((t) => d <= t && d >= shift(t, -3)) ||
              (d >= shift(start, -369) && d <= shift(stop, -361))),
        );
        await monthly(item.id, history, extra, failed);
        if (token !== rev) return;
      }
    }
    for (const d of valid)
      for (const f of [field, state.tab])
        if (needs(f) && !extra[d]?.[f]) {
          failed.add(d.slice(0, 7));
          cache.delete("detail/" + item.id + "/" + d.slice(0, 7));
        }
  }
  const series = ds
    .filter((d) => days[d].u === unit)
    .flatMap((d) => {
      const v = value(d);
      if (!v) return [];
      const r = {
        d,
        u: unit,
        q: v[0],
        a: v[1],
        ...(!field && !state.mk ? { hi: days[d].hi, lo: days[d].lo } : {}),
      };
      return [
        {
          ...r,
          p: Quotes.price(r),
          issue: Quotes.check(r) || Quotes.check(days[d]),
        },
      ];
    });
  const chartSeries = valid.flatMap((d) => { const v = value(d); return v?.[0] > 0 ? [{ d, u: unit, q: v[0], a: v[1], p: v[1] / v[0] }] : []; });
  const records = series.filter((r) => r.d >= start && r.d <= stop);
  const pts = records.filter((r) => r.p != null);
  const issues = records.filter((r) => r.issue);
  const missing = [...failed].sort().join(", ");
  const partial = valid.some((d) => failed.has(d.slice(0, 7)));
  function aggregate(f) {
    const map = new Map();
    for (const d of valid)
      for (const [k, [q, a]] of Object.entries(source(d, f))) {
        const r = map.get(k) || {
          invalid: false,
          k,
          label:
            f === "m"
              ? mk(k)
              : f === "c"
                ? mk(k.split("|")[0]) + " " + k.split("|").slice(1).join("|")
                : k === "."
                  ? "표시 없음"
                  : k,
          q: 0,
          a: 0,
          u: unit,
          flag: false,
        };
        r.q += q;
        r.a += a;
        r.invalid ||= q <= 0 && a > 0;
        r.flag ||= (q <= 0 && a > 0) || !!Quotes.check(days[d]);
        map.set(k, r);
      }
    const arr = [...map.values()],
      total = arr.reduce((sum, r) => sum + r.a, 0);
    return arr
      .map((r) => ({
        ...r,
        p: r.invalid ? null : Quotes.price(r),
        share: total ? (r.a / total) * 100 : null,
      }))
      .sort((a, b) => b.a - a.a);
  }
  return {
    start,
    stop,
    range,
    unit,
    options,
    valid,
    field,
    name,
    series: series.filter((r) => r.p != null),
    chartSeries,
    records,
    pts,
    issues,
    missing,
    partial,
    aggregate,
  };
}

async function render() {
  document.getElementById("quote-meta")?.remove();
  const focus = document.activeElement?.dataset,
    active = document.activeElement,
    token = ++rev,
    i = find(s.id);
  current = groups.find((g) => g.id === s.cat) || groups[0];
  all = current.list.filter((r) => r.a != null);
  if (!i && all.length) s.id = all[0].id;
  const item = find(s.id);
  document.title =
    (item ? item.label + " " + scopeName(s) : current.name) +
    " 시세 | 농수산물 시세·출하량";
  history.replaceState(history.state, "", publicPath(s));
  View.remember();
  mem.last = { ...s };
  save();
  $("#q").value = s.query;
  $("#view").value = V;
  $("#nav").innerHTML =
    `<div>${btn("전국 시세", "list")}${btn("품목 분석", "analysis")}${btn("관심 품목 " + mem.fav.length, "library")}${btn("출처·계산 기준", "info")}<button type="button" data-view-open>화면 설정</button></div><small>거래 기준 <b>${dayOf(last)}</b>　갱신 ${status.run_at || status.date}</small>`;
  $("#cats").innerHTML =
    groups
      .map((g) =>
        btn(
          g.name + " <small>" + g.list.length + "</small>",
          "cat",
          g.id,
          g === current ? "active" : "",
        ),
      )
      .join("") + `<small>최근 2거래일 ${groups.reduce((n, g) => n + g.list.length, 0)}개 · 과거 거래 포함 ${items.length}개 검색 가능 · 등락 순위 1천만원 이상</small>`;
  $("#short").innerHTML = B
    ? '<div class="ticker"><small>전국 거래금액 상위</small>' +
      all
        .slice(0, 4)
        .map((r) =>
          btn(
            r.label + "　" + num(r.p) + "원/" + r.u + "　" + change(r.c),
            "pick",
            r.id,
          ),
        )
        .join("") +
      "</div>"
    : C
      ? `최근 조회　${recent()}　 관심　${mem.fav.map((x, j) => btn(esc((find(x.id)?.label || "보기") + " · " + scopeName(x)), "restore", "fav" + j)).join("") || "☆로 등록하세요"}`
      : "";
  const main = $("main");
  if (!item) {
    main.innerHTML =
      '<section class="pad">해당 분류의 거래 자료가 없습니다. 축산은 수집 준비 중입니다. ' +
      btn("초기화", "reset") +
      "</section>";
    lastBoard = lastLayout = "";
    return;
  }
  const list = board(),
    sum = summary(),
    panel =
      '<div id="panel"><section class="pad">정산 자료를 읽고 있습니다…</section></div>',
    table = '<div id="table">' + list + "</div>";
  let pos = $("#board .grid")?.scrollTop || 0;
  const layout = JSON.stringify([s.wide, C && s.open, s.cat]);
  main.className = A && !s.wide ? (s.expanded ? "expanded" : "split") : "";
  if (layout !== lastLayout) {
    lastLayout = layout;
    main.innerHTML = s.wide
      ? table
      : A
        ? sum + table + panel
        : B
          ? panel + sum + table
          : C && s.open
            ? btn("← 시세 목록", "back") + panel
            : sum + table;
  } else if ($("#table") && lastBoard !== list) {
    $("#table").innerHTML = list;
    $("#board .grid").scrollTop = pos;
  }
  lastBoard = list;
  function restoreFocus() {
    if (
      !focus ||
      (document.activeElement !== document.body &&
        document.activeElement !== active)
    )
      return;
    const target = [...document.querySelectorAll("button,select,input")].find(
      (el) => {
        const d = el.dataset;
        if (focus.key) return d.key === focus.key;
        if (focus.check) return d.check === focus.check;
        return (
          focus.act &&
          d.act === focus.act &&
          d.x === focus.x &&
          el.closest("section")?.id === active.closest("section")?.id
        );
      },
    );
    target?.focus({ preventScroll: true });
  }
  if (!$("#panel")) {
    restoreFocus();
    return;
  }
  $("#panel").inert = true;
  $("#panel").setAttribute("aria-busy", "true");
  try {
    const detail = await loadDetail(item, { ...s }, token);
    if (!detail || token !== rev) return;
    const {
      start,
      stop,
      range,
      unit,
      options,
      valid,
      field,
      name,
      series,
      records,
      pts,
      issues,
      missing,
      partial,
      aggregate,
    } = detail;
    const p = pts.at(-1),
      pr = pts.at(-2);
    const context = scopeName(s);
    const schema =
      document.getElementById("quote-meta") || document.createElement("script");
    schema.id = "quote-meta";
    schema.type = "application/ld+json";
    schema.textContent = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Dataset",
      name: item.label + " " + context + " 정산 시세",
      description:
        "공영도매시장 정산자료의 가격과 출하량. 가격 단위 원/" + unit,
      temporalCoverage: start + "/" + stop,
      variableMeasured: ["평균가격", "출하량", "정산금액"],
    });
    if (records.length && !missing) document.head.append(schema);
    document.title =
      item.label +
      " " +
      context +
      " 시세 · 원/" +
      unit +
      " | 농수산물 시세·출하량";
    const dailyPartial = partial && ["p", "c", "z"].includes(field),
      comparisonPartial = partial && ["p", "c", "z"].includes(s.tab);
    const vname = s.variety ? item.subs?.find((x) => x.code === s.variety)?.name || "" : "";
    const warning =
      (vname
        ? `<p role="note">${esc(vname)} 단독 시세를 제공할 수 없어 ${esc(item.name)} 전체 품종의 평균가격을 표시합니다. <a href="next/?item=${esc(item.id)}&variety=${esc(s.variety)}">${esc(vname)} 정밀 시세 보기</a></p>`
        : "") +
      (missing
        ? `<p role="alert">일부 자료 누락 · ${missing} · 가능한 날짜만 집계합니다. ${btn("다시 시도", "retry")}</p>`
        : "") +
      (issues.length
        ? `<details class="warn"><summary>검증 필요 ${issues.length}일 · 원본 단위 유지</summary>${issues.map((r) => `<p>${r.d} · ${r.issue} · ${qty(r)} · ${num(r.a)}원</p>`).join("")}</details>`
        : "");
    const filters = `<div class="line"><h2>${star(item.id)} ${vname ? esc(item.name) + " 전체 평균가격 [모든 품종 포함]" : item.label}</h2><div>${btn("조건 저장", "save")} ${btn("주소 복사", "share")} ${btn("초기화", "reset")}</div></div>
 <div class="filters">${sel(
   "id",
   current.every.map((r) => [r.id, r.label + (r.live ? "" : " · " + r.last.slice(2))]),
   s.id,
 )}${sel("mk", [["", "전국"], ...markets.map((m) => [m.code, m.name])], s.mk)}${sel("pd", periods, s.pd)}${A ? btn(s.expanded ? "시세판 복귀" : "분석 넓게", "expand") : ""}${
   options.length > 1
     ? sel(
         "unit",
         options.map((u) => [u, "원/" + u]),
         unit,
       )
     : ""
 }${field ? btn(esc(tabs[field] + " " + name) + " ×", "unpart") : ""}${s.mk ? btn("시장 ×", "nation") : ""}</div>
 <small>${start} ~ ${stop} · 거래 ${records.length}일 / 수집 ${dates.filter((d) => d >= start && d <= stop).length}일 ${stale(item)} ${start < dates[0] ? "· " + dates[0] + "부터 보유" : ""} ${range.length > valid.length ? "· 다른 단위 " + (range.length - valid.length) + "일 제외" : ""}</small>`;
    const back = (n) =>
      series
        .filter((r) => r.d <= shift(p.d, -n) && r.d >= shift(p.d, -n - 3))
        .at(-1);
    const metrics = p
      ? `<div class="metrics"><div><small>${p.d} · ${esc(context)} 평균가${p.issue ? " (검증 필요)" : ""}</small><strong>${num(p.p)} <small>원/${unit}</small></strong></div><div><small>직전 ${pr?.d || "자료 없음"}</small><strong>${change(pct(p.p, pr?.p))}</strong>${pr ? num(p.p - pr.p) + "원" : ""}</div><div><small>출하량</small><strong>${qty(p)}</strong></div><div><small>정산금액</small><strong title="${p.a}원">${money(p.a)}</strong></div></div>`
      : records.length
        ? "<p>저장된 수량의 확인이 필요합니다. 일별 시세에서 원본 금액을 확인해 주세요.</p>"
        : missing
          ? "<p>자료 누락으로 해당 조건의 거래 여부를 확인할 수 없습니다.</p>"
          : "<p>이 시장·기간의 거래 자료가 없습니다. 전국 또는 다른 기간을 선택해 주세요.</p>";
    const daily = s.tab === "d",
      cmp = daily
        ? sortBy([...records], s.order, s.way)
        : sortBy(aggregate(s.tab), s.order, s.way);
    const scope =
      item.label +
      " · " +
      (daily ? context : "전국") +
      " · 원/" +
      unit +
      (comparisonPartial ? " · 일부 누락 " + missing : "") +
      " · " +
      start +
      " ~ " +
      stop;
    files.daily = [
      "일별시세",
      [
        "날짜",
        `평균가(원/${unit})`,
        `최고가(원/${unit})`,
        `최저가(원/${unit})`,
        `수량(${unit})`,
        "정산금액(원)",
      ],
      records.map((r) => [r.d, r.p, r.hi, r.lo, r.q, r.a]),
      item.label +
        " · " +
        context +
        " · 원/" +
        unit +
        (dailyPartial ? " · 일부 누락 " + missing : "") +
        (issues.length ? " · 검증 필요" : "") +
        " · " +
        start +
        " ~ " +
        stop,
    ];
    files.extended = [
      "일별상세",
      [...files.daily[1], "품목", "조회 조건", "단위", "자료 상태", "누락 월"],
      records.map((r, j) => [
        ...files.daily[2][j],
        item.label,
        context,
        unit,
        r.issue || "원본",
        missing,
      ]),
      files.daily[3],
    ];
    files.cmp = [
      tabs[s.tab],
      [
        tabs[s.tab],
        `평균가(원/${unit})`,
        `수량(${unit})`,
        "정산금액(원)",
        "금액 비중(%)",
        "자료 상태",
      ],
      cmp.map((r) => [
        r.label,
        r.p,
        r.q,
        r.a,
        r.share,
        [r.flag ? "검증 필요" : "", comparisonPartial ? "누락 " + missing : ""]
          .filter(Boolean)
          .join(" · "),
      ]),
      scope,
    ];
    const comparison = `<section id="compare"><div class="pad"><div class="line"><h2>${daily ? "일별 시세" : "기간 비교"}</h2>${btn("↓ CSV 저장", "csv", daily ? "daily" : "cmp", "primary")}</div><div class="tabs">${Object.entries(
      tabs,
    )
      .map(([k, t]) => btn(t, "tab", k, k === s.tab ? "active" : ""))
      .join(
        "",
      )}</div><small>${esc(scope)} · ${cmp.length}건 · ${daily ? "일별 정산" : "항목 선택 시 상세 조건 전환"}</small></div>
 <div class="grid"><table><thead><tr>${heads({ ...(daily ? { d: "날짜" } : { label: tabs[s.tab] }), p: "평균가", q: "출하량", a: "금액", ...(daily ? { hi: "최고", lo: "최저" } : { share: "금액 비중" }) }, true)}</tr></thead><tbody>${cmp.map((r) => `<tr class="${r.k && (s.tab === "m" ? s.mk === r.k : s.part === s.tab + r.k) ? "selected" : ""}"><td>${r.issue || r.flag ? "검증 필요 · " : ""}${daily ? r.d : btn(esc(r.label), "part", r.k)}</td><td>${num(r.p)}원/${unit}</td><td>${qty(r)}</td><td title="${r.a}원">${money(r.a)}</td>${daily ? `<td>${num(r.hi)}</td><td>${num(r.lo)}</td>` : `<td><meter min="0" max="100" value="${r.share}"></meter> ${r.share?.toFixed(1) ?? "—"}%</td>`}</tr>`).join("")}</tbody></table>${cmp.length ? "" : "비교 자료 없음"}</div></section>`;
    const rank = aggregate("m")
        .filter((r) => r.p != null)
        .slice(0, 6),
      max = Math.max(1, ...rank.map((r) => r.p));
    $("#panel").innerHTML =
      `<section class="pad">${filters}${warning}${metrics}</section><div class="graphs"><section class="pad"><div class="line"><h3>가격과 출하량</h3><div>${p ? btn("확대", "zoom") : ""} ${btn("↓ 일별 CSV", "csv", "daily")}</div></div>
 ${p ? `<div id="plot"></div><small>전국 전 등급 최고 / 최저　${p.hi == null ? "조건별 미제공" : num(p.hi) + " / " + num(p.lo) + "원/" + unit}</small><div class="changes">${[7, 30, 365].map((n, j) => `<span title="${back(n)?.d || "자료 없음"}">${["1주", "1개월", "1년"][j]} ${change(pct(p.p, back(n)?.p))}</span>`).join("")}</div>` : records.length ? "수량 검증 전에는 가격 추이를 표시할 수 없습니다." : missing ? "자료 불러오기 미완료" : "거래 자료 없음"}</section>
 ${A ? "" : `<section class="pad"><h3>시장별 평균가 <small>원/${unit}</small></h3><p>선택 기간 · 전국 거래금액 상위 6곳</p>${rank.map((r) => btn(`${r.label}<i style="width:${(r.p / max) * 100}%"></i><b>${num(r.p)}</b>`, "market", r.k, "bar " + (s.mk === r.k ? "active" : ""))).join("")}</section>`}</div>${comparison}`;
    $("#panel").inert = false;
    $("#panel").removeAttribute("aria-busy");
    chart = { pts, unit, start, stop, series };
    if (p) plot();
    restoreFocus();
  } catch (e) {
    console.error(e);
    if (token === rev) {
      $("#panel").inert = false;
      $("#panel").removeAttribute("aria-busy");
    }
    if (token === rev)
      $("#panel").innerHTML =
        '<section class="pad">상세 파일을 불러오지 못했습니다. ' +
        btn("다시 시도", "retry") +
        btn("초기화", "reset") +
        "</section>";
  }
}
function plot() {
  const el = $("#big") || $("#plot");
  if (!el || !chart) return;
  const { pts, unit, series, chartSeries = pts } = chart,
    w = el.clientWidth,
    h = $("#big") ? 420 : A ? 172 : innerHeight < 850 ? 174 : 248;
  if (!pts.length || !w) return;
  const x = (d) =>
    70 +
    ((w - 140) * (new Date(d) - new Date(pts[0].d))) /
      Math.max(86400000, new Date(pts.at(-1).d) - new Date(pts[0].d));
  const old =
    series[0]?.d > shift(pts.at(-1).d, -360)
      ? []
      : chartSeries.map((r) =>
          [0, -1, 1, -2, 2, -3, 3]
            .map((k) =>
              chartSeries.find(
                (v) =>
                  v.d === shift(+r.d.slice(0, 4) - 1 + r.d.slice(4), k - 0),
              ),
            )
            .find(Boolean),
        );
  const mx =
      Math.max(...pts.concat(old.filter(Boolean)).map((r) => r.p), 1) * 1.08,
    mq = Math.max(...pts.map((r) => r.q)) * 1.1,
    y = (v) => h - (h * v) / mx;
  const keys = ["평균가", "출하량", ...(old.some(Boolean) ? ["전년"] : [])];
  const line = (arr, color) =>
    arr
      .map((r, j) => {
        if (!r) return "";
        const before = arr[j - 1],
          cx = x(pts[j].d),
          cy = y(r.p);
        return (
          `<circle cx="${cx}" cy="${cy}" r="2.6" fill="${color}"/>` +
          (before
            ? `<line x1="${x(pts[j - 1].d)}" y1="${y(before.p)}" x2="${cx}" y2="${cy}" stroke="${color}" stroke-width="2.6" stroke-dasharray="${arr === pts ? "none" : "5 4"}"/>`
            : "")
        );
      })
      .join("");
  el.innerHTML = `<div>${keys.map((k, j) => btn(["━ ", "▥ ", "┄ "][j] + k, "legend", j, hidden.has(j) ? "off" : "key" + j)).join("")} ${keys.length === 2 ? "<small>전년 자료 없음</small>" : ""}</div>
 <svg role="img" aria-label="평균가격과 출하량 추이" width="100%" height="${h + 54}" viewBox="0 0 ${w} ${h + 54}"><g transform="translate(0 23)"><text y="-9">원/${unit}</text><text x="${w - 2}" text-anchor="end" y="-9">${unit}</text>${[0, 0.25, 0.5, 0.75, 1].map((v) => `<path d="M65 ${h * v} H${w - 65}" stroke="#dde6e4"/><text x="60" text-anchor="end" y="${h * v + 5}">${num(mx * (1 - v))}</text><text x="${w - 60}" y="${h * v + 5}">${num(mq * (1 - v))}</text>`).join("")}
 ${pts
   .map(
     (r, j) =>
       `${hidden.has(1) ? "" : `<path d="M${x(r.d)} ${h} v-${(h * r.q) / mq}" stroke="#5a9c86" stroke-width="${Math.min(18, ((w - 140) / Math.max(1, (new Date(pts.at(-1).d) - new Date(pts[0].d)) / 86400000)) * 0.62)}"/>`}${
         !j ||
         x(r.d) -
           x(
             pts
               .slice(0, j)
               .reverse()
               .find((v) => v.tick)?.d || pts[0].d,
           ) >
           68
           ? ((r.tick = true),
             `<text text-anchor="middle" x="${x(r.d)}" y="${h + 22}">${r.d.slice(5)}</text>`)
           : ((r.tick = false), "")
       }`,
   )
   .join("")}
 ${hidden.has(0) ? "" : line(pts, "#09634e")}${hidden.has(2) ? "" : line(old, "#687780")}<path id="cursor" stroke="#52655e" stroke-dasharray="3 3"/></g></svg><output></output>`;
  const svg = el.querySelector("svg"),
    show = (r, txt) => {
      el.querySelector("output").textContent =
        txt +
        " " +
        r.d +
        " · " +
        num(r.p) +
        "원/" +
        unit +
        " · " +
        qty(r) +
        " · " +
        num(r.a) +
        "원";
      svg
        .querySelector("path:last-child")
        .setAttribute("d", "M" + x(r.d) + " 0 v" + h);
    };
  let cursor = pts.length - 1;
  svg.setAttribute("tabindex", "0");
  svg.setAttribute(
    "aria-label",
    "가격과 출하량. 좌우 화살표로 날짜 이동, Home 첫날, End 최근일",
  );
  el.querySelector("output").setAttribute("aria-live", "polite");
  svg.onkeydown = (e) => {
    const pos = {
      ArrowLeft: cursor - 1,
      ArrowRight: cursor + 1,
      Home: 0,
      End: pts.length - 1,
    }[e.key];
    if (typeof pos !== "number") return;
    e.preventDefault();
    cursor = Math.max(0, Math.min(pts.length - 1, pos));
    show(pts[cursor], "조회");
  };
  svg.onblur = () => {
    cursor = pts.length - 1;
    show(pts[cursor], "최근");
  };
  svg.onmousemove = (e) => {
    const t = e.clientX - svg.getBoundingClientRect().left;
    show(
      pts.reduce((a, b) =>
        Math.abs(x(a.d) - t) < Math.abs(x(b.d) - t) ? a : b,
      ),
      "조회",
    );
  };
  svg.onmouseleave = () =>
    show(pts[document.activeElement === svg ? cursor : pts.length - 1], "최근");
  svg.onmouseleave();
}
onresize = () => requestAnimationFrame(plot);
addEventListener("viewchange", () => requestAnimationFrame(plot));

function download(k) {
  const [title, cols, data, scope] = files[k];
  const info =
    scope ||
    [
      current.name,
      "전국",
      last,
      s.query,
      s.u,
      ["w", "c"].includes(s.sort) ? "1천만원 이상" : "",
    ].join(" ");
  modal(
    title + " CSV",
    `<p>${esc(info)}</p><p>전체 조회 결과 ${data.length}건 · UTF-8</p>${data.length ? btn(k === "daily" ? "기본 6열 저장" : "파일 저장", "file", k, "primary") + (k === "daily" ? btn("상세 CSV · 조건과 검증 상태", "file", "extended") : "") : "자료 없음"}`,
  );
}
function csvCell(v) {
  if (typeof v === "number") return String(v);
  const t = String(v ?? "");
  return (
    '"' +
    (/^\s*[=+@-]|^[\r\n\t]/.test(t) ? "'" : "") +
    t.replaceAll('"', '""') +
    '"'
  );
}
function file(k) {
  try {
    notice("CSV 준비 중");
    const [title, cols, data, scope] = files[k],
      a = document.createElement("a");
    a.download =
      (
        (scope || current.name + "_전국_" + last + "_" + s.query) +
        "_" +
        title
      ).replace(/[\\/:*?"<>| ·~]+/g, "_") + ".csv";
    a.href = URL.createObjectURL(
      new Blob(
        [
          "\ufeff" +
            [cols, ...data]
              .map((row) => row.map(csvCell).join(","))
              .join("\r\n"),
        ],
        { type: "text/csv;charset=utf-8" },
      ),
    );
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    notice("CSV 생성 완료 · 브라우저 다운로드 확인");
  } catch {
    notice("파일 생성 실패");
  }
}
document.onchange = (e) => {
  const { key: k, check } = e.target.dataset,
    v = e.target.value;
  if (check)
    return go({
      checked: e.target.checked
        ? [...s.checked, check]
        : s.checked.filter((x) => x !== check),
    });
  if (!k) return;
  if (k === "view" && ["a", "b", "c"].includes(v)) {
    try {
      localStorage.setItem("nongsan.site.layout", v);
    } catch {}
    location.assign(
      publicPath(
        {
          ...s,
          open: v === "c" ? s.open || !!s.mk || !!s.part || !!s.query : true,
        },
        v,
      ),
    );
    return;
  }
  if (k === "id") return pick(v);
  if (k === "pd" && v === "custom") {
    e.target.value = s.pd;
    return modal(
      "조회기간",
      `<input aria-label="시작일" id="from" type="date" value="${s.from || dates[0]}"> ~ <input aria-label="종료일" id="to" type="date" value="${s.to || last}"> ${btn("적용", "dates")}`,
    );
  }
  $("#dlg").close();
  go({
    ...(k === "pd" ? { unit: "" } : {}),
    [k]: k === "size" ? +v : v,
    page: 1,
    ...(k === "mk" ? { part: "" } : {}),
  });
};
document.onclick = async (e) => {
  if (!e.target.closest("form")) $("#suggest").hidden = true;
  if (e.target.matches("input")) return;
  const b = e.target.closest("[data-act]");
  if (!b || e.ctrlKey || e.metaKey) return;
  e.preventDefault();
  const { act: a, x } = b.dataset,
    dlg = $("#dlg");
  if (!["legend", "dates"].includes(a)) dlg.close();
  const reset = { ...init, cat: s.cat };
  switch (a) {
    case "cat":
      return go({ ...reset, cat: x }, true);
    case "list":
      return go({ open: false, wide: B }, true);
    case "analysis":
      return go({ open: true, wide: false }, true);
    case "back":
      if (history.state?.steps && history.length > history.state.steps)
        return history.go(-history.state.steps);
      return go({ open: false }, true);
    case "pick":
    case "hit": {
      const [id, variety = ""] = x.split(":");
      return pick(id, a === "hit", variety);
    }
    case "term":
      $("#q").value = x;
      $("#q").focus();
      return suggest();
    case "forget":
      if (!confirm("최근 검색어와 최근 조회 기록, 마지막 조회 조건을 지웁니다. 관심 품목과 저장한 조회는 지워지지 않습니다.")) return;
      mem.terms = [];
      mem.seen = [];
      mem.last = null;
      save();
      $("#suggest").hidden = true;
      if (C) {
        $("#short").innerHTML =
          "최근 조회　없음　 관심　" +
          mem.fav
            .map((x, j) =>
              btn(
                esc((find(x.id)?.label || "보기") + " · " + scopeName(x)),
                "restore",
                "fav" + j,
              ),
            )
            .join("");
      }
      return notice("기록 삭제 완료");
    case "clear":
      $("#q").value = "";
      $("#suggest").hidden = true;
      return go({ query: "", page: 1 });
    case "unit":
      return go({ u: "" });
    case "sort":
      return go({
        sort: x,
        dir: s.sort === x ? -s.dir : x === "label" ? 1 : -1,
        page: 1,
      });
    case "order":
      return go({ order: x, way: s.order === x ? -s.way : -1 });
    case "page":
      go({ page: +x });
      $("#board .grid").scrollTop = 0;
      return;
    case "expand":
      return go({ expanded: !s.expanded }, true);
    case "wide":
      return go({ wide: !s.wide, open: false });
    case "columns":
      return modal(
        "시세표 설정",
        sel(
          "u",
          [
            ["", "모든 가격 단위"],
            ...[...new Set(all.map((r) => r.u))].map((u) => [u, "원/" + u]),
          ],
          s.u,
        ) + btn(s.extra ? "추가 열 숨김" : "최고·최저·차액 표시", "extra"),
      );
    case "extra":
      return go({ extra: !s.extra });
    case "compare":
      return modal(
        "전국 품목 비교 · " + last,
        all
          .filter((r) => s.checked.includes(r.id))
          .map(
            (r) =>
              `<p>${r.label}　<b>${num(r.p)}원/${r.u}</b>　${change(r.c)}　${qty(r)}　${money(r.a)}</p>`,
          )
          .join("") + (s.checked.length ? `<p><a href="next/?view=compare&items=${s.checked.slice(0, 4).map(esc).join(",")}">가격 흐름·변화율·변동성 비교</a>${s.checked.length > 4 ? " (앞의 4개 품목)" : ""}</p>` : "") || "품목명 옆의 확인란을 선택해 주세요.",
      );
    case "fav": {
      const fromBoard = !!b.closest("#board");
      if (fromBoard && isFav(x, true)) {
        const saved = mem.fav.filter((r) => r.id === x);
        if (
          saved.length === 1 &&
          !saved[0].mk &&
          !saved[0].part &&
          !saved[0].unit
        ) {
          mem.fav = mem.fav.filter((r) => r.id !== x);
          notice("관심 해제");
          return render();
        }
        return library();
      }
      const state = !fromBoard ? { ...s } : { ...init, id: x, cat: s.cat };
      if (!fromBoard && isFav(x)) {
        mem.fav = mem.fav.filter(
          (r) =>
            !(
              r.id === x &&
              r.mk === state.mk &&
              r.part === state.part &&
              (r.unit || "") === state.unit
            ),
        );
        notice("관심 해제");
      } else {
        mem.fav.unshift({ ...state, open: true, wide: false });
        notice("관심 등록 완료");
      }
      return render();
    }
    case "save":
      mem.saved.unshift({ ...s });
      save();
      return notice("이 브라우저에 조건 저장 완료");
    case "library":
      return library();
    case "restore":
    case "remove": {
      const k = x.startsWith("fav") ? "fav" : "saved",
        j = +x.slice(k.length);
      if (a === "restore") return go(mem[k][j], true);
      mem[k].splice(j, 1);
      render();
      return library();
    }
    case "info":
      return modal(
        "출처와 계산 기준",
        `<p>한국농수산식품유통공사 · 공영도매시장 정산자료</p><p>오늘 ${dayOf(today())} · 수집 ${dates[0]} ~ ${last} (${dates.length}일)</p><p>평균가 = 정산 총금액 ÷ 총수량. 하루 중 거래금액이 가장 큰 단위만 수집합니다. 단위별로 정렬하며 상세는 선택 기간에서 마지막으로 거래된 단위를 기본으로 하며 단위별로 전환할 수 있습니다.</p><p>전국 표는 기준일 거래분, 분류 수는 최근 두 거래일 합집합입니다. 그 전에 거래된 품목은 검색과 품목 선택에서 찾을 수 있고 마지막 거래일을 함께 표시합니다. 등락률 순위와 등락률 정렬은 1천만원 이상만 포함합니다.</p><p>상세 직전은 기간 내 직전 거래, 1주·1개월·1년은 7·30·365일 전부터 앞쪽 3일 이내입니다. — 는 비교 불가 또는 미제공입니다. 빈 날짜는 휴장·미수집을 구분할 수 없습니다. 최근 며칠은 늦은 정산으로 값이 바뀔 수 있습니다.</p><p>시장·등급·산지·크기는 별도 집계로 교차 조회할 수 없습니다. 등급 구성이 다르면 가격 비교에 주의하세요. 품종을 검색하면 품목 전체 시세가 표시됩니다. 품종별 가격은 이 화면에 없습니다.</p><p id="privacy">개인정보 처리 안내 · 관심 품목, 최근 검색 및 화면 설정은 이 브라우저에 저장됩니다. 관심 품목 메뉴에서 기록을 삭제할 수 있습니다.</p>`,
      );
    case "settings":
      return View.open();
    case "share": {
      const link = new URL(publicPath(s), location.href).href;
      try {
        await navigator.clipboard.writeText(link);
        notice("조회 주소 복사 완료");
      } catch {
        prompt("주소 복사", link);
      }
      return;
    }
    case "reset":
      return go({ ...init }, true);
    case "retry":
      return render();
    case "dates": {
      const from = $("#from").value,
        to = $("#to").value;
      if (!from || !to || from > to)
        return alert("시작일과 종료일을 확인해 주세요.");
      dlg.close();
      return go({ from, to, pd: "custom", unit: "" });
    }
    case "tab":
      return go({ tab: x, order: x === "d" ? "d" : "a", way: -1 });
    case "part":
      if (s.tab !== "m") return go({ mk: "", part: s.tab + x }, true);
    case "market":
      return go({ mk: x, part: "" }, true);
    case "nation":
      return go({ mk: "", part: "" });
    case "unpart":
      return go({ part: "" });
    case "legend":
      hidden.has(+x) ? hidden.delete(+x) : hidden.add(+x);
      return plot();
    case "zoom":
      modal(
        esc(
          find(s.id).label +
            " · " +
            scopeName(s) +
            " · 원/" +
            chart.unit +
            " · " +
            chart.start +
            " ~ " +
            chart.stop,
        ),
        '<div id="big"></div>',
      );
      dlg.onclose = () => {
        dlg.onclose = null;
        if (!dlg.open) dlg.innerHTML = "";
        plot();
      };
      return plot();
    case "csv":
      return download(x);
    case "file":
      return file(x);
  }
};
async function start() {
  const initialAnchor=location.hash;
  let catalog;
  [catalog, markets, status, dates] = await Promise.all(
    ["catalog", "markets", "status", "dates"].map(get),
  );
  last = dates.at(-1);
  prev = dates.at(-2);
  week = dates.filter((d) => d <= shift(last, -7)).at(-1);
  const [l, p, w] = await Promise.all(
    [last, prev, week].map((d) => get("daily/" + d)),
  );
  groups = catalog.bundles.map((b) => {
    const list = b.groups
      .flatMap((g) =>
        g.items.map((i) => {
          const r = l[i.id],
            price = Quotes.price(r),
            prior = (t) => (r && t?.u === r.u ? Quotes.price(t) : null),
            o = prior(p[i.id]);
          return {
            ...i,
            ...r,
            cat: b.id,
            group: b.name,
            g: g.name,
            p: price,
            c: pct(price, o),
            w: pct(price, prior(w[i.id])),
            diff: o == null || price == null ? null : price - o,
            issue: r ? Quotes.check(r) : "",
            live: !!(r || p[i.id]),
          };
        }),
      )
      .filter((i) => i.last || i.live) // 배포 직후 예전 catalog가 캐시에 남아도 최근 품목은 보이게
      .sort((x, y) => (y.a || 0) - (x.a || 0) || (y.last || "").localeCompare(x.last || ""));
    list.forEach(
      (i) =>
        (i.label =
          i.name +
          (list.filter((t) => t.name === i.name).length > 1
            ? " (" + i.g + ")"
            : "")),
    );
    // list = 최근 2거래일에 거래된 품목(시세표·분류 수), every = 한 번이라도 거래된 품목(검색·상세)
    return { ...b, every: list, list: list.filter((i) => i.live) };
  });
  items = groups.flatMap((g) => g.every);
  s = read();
  history.replaceState(history.state || {}, "", publicPath(s));
  View.remember();
  const q = $("#q"),
    box = $("#suggest");
  new MutationObserver(() => {
    if (box.hidden) {
      q.setAttribute("aria-expanded", "false");
      q.removeAttribute("aria-activedescendant");
    }
  }).observe(box, { attributes: true, attributeFilter: ["hidden"] });
  q.closest("form").onfocusout = (e) => {
    if (e.relatedTarget && !q.closest("form").contains(e.relatedTarget))
      box.hidden = true;
  };
  q.onfocus = q.oncompositionend = suggest;
  q.oninput = (e) => {
    if (!e.isComposing) suggest();
  };
  q.onkeydown = (e) => {
    if (e.isComposing) return;
    if (e.key === "Escape") {
      box.hidden = true;
      idx = -1;
    }
    if (["ArrowDown", "ArrowUp"].includes(e.key)) {
      e.preventDefault();
      if (box.hidden) suggest();
      const a = box.querySelectorAll("button[data-act=hit]");
      if (!a.length) return;
      if (idx === -1 && e.key === "ArrowUp") idx = 0;
      idx = (idx + (e.key === "ArrowDown" ? 1 : -1) + a.length) % a.length;
      a.forEach((b, j) => b.classList.toggle("active", idx === j));
      a.forEach((el, j) => el.setAttribute("aria-selected", String(idx === j)));
      q.setAttribute("aria-activedescendant", a[idx].id);
      a[idx]?.scrollIntoView({ block: "nearest" });
    }
  };
  $("form").onsubmit = (e) => {
    e.preventDefault();
    if (!q.value.trim()) return suggest();
    if (box.hidden) suggest();
    box.querySelectorAll("[data-act=hit]")[Math.max(0, idx)]?.click();
  };
  await render();
  if (["#about","#privacy"].includes(initialAnchor)) document.querySelector("[data-act=info]")?.click();
}
start().catch((e) => {
  console.error(e);
  $("main").innerHTML =
    '자료 로딩 실패 · 인터넷 연결을 확인해 주세요. <a href="">다시 시도</a>';
});
