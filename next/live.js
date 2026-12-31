// 오늘 경매(잠정)를 확정 자료 뒤에 하루로 이어 붙인다. scripts/live.py가 30분마다 올리는 live/now.json은 home.json·index.json과 같은 형식이라
// 홈·목록·순위·시장·품목 화면이 모두 같은 계산으로 오늘 기준이 된다. 확정 자료가 그날까지 나오면 저절로 쓰지 않는다. 등급·크기·수산물은 당일 자료에 없다.
let fixed = null;                                         // 확정 자료 그대로: [index, home]
const LIVE = (d) => ix?.days[d]?.live, early = (d) => !!LIVE(d)?.early, clock = (d) => { const u = LIVE(d).until; return `${u.slice(0, 10) === d ? "" : md(u.slice(0, 10)) + " "}${u.slice(11)}`; };
const liveText = (d) => (early(d) ? `${clock(d)} 낙찰까지 집계 중` : `${clock(d)} 낙찰까지 잠정 집계`), noSize = (c) => ["grade", "size"].filter((k) => c[k]).map((k) => Calc.DIMS[k]).join("·");
function withLive([a, b], l) {
  if (l?.v !== 2 || !(l.day > b.day) || !l.home?.board) return [a, b]; const items = { ...a.items };
  for (const [i, [name, cat, sum, vars]] of Object.entries(l.items)) { const x = items[i]; items[i] = { ...(x || { name, cat }), auc: 1, days: { ...x?.days, [l.day]: sum }, vars: { ...x?.vars, ...vars } }; }
  return [{ ...a, items, days: { ...a.days, [l.day]: { ...l.state, kept: l.kept } } }, { ...l.home, built: b.built, corps: { ...b.corps, ...l.home.corps }, areas: [...b.areas, ...l.home.areas] }];
}
// 지난 날짜(1년 넘게): 목록은 품목 화면에서 한 번만 받고, 상세 파일은 그 날짜를 볼 때만 받는다. 이미 있는 날은 그대로 둔다
let olds;
function addOld(a, o) {
  const days = Object.fromEntries(Object.entries(o.days).map(([d, x]) => [d, { ...x, old: 1 }])), items = { ...a.items };
  for (const [i, x] of Object.entries(o.items)) if (items[i]) items[i] = { ...items[i], days: { ...Object.fromEntries(x.days.map((d) => [d, 0])), ...items[i].days } };
  return { ...a, items, days: { ...days, ...a.days } };
}
// 새로 받았을 때만 true
const withOld = () => (olds ||= Source.old(ix).then((o) => { if (!o) return false; ix = addOld(ix, o); if (fixed) fixed = [addOld(fixed[0], o), fixed[1]]; return true; }, () => (olds = null))) ;
// 요즘 거래가 없는 품목(철 지난 것)도 찾고 열 수 있게 이름만 넣어 둔다. 거래일은 그 품목을 열 때 withOld가 채운다. 마지막 거래가 정가수의인 품목이 많아 auc를 두지 않는다(전체 거래로 연다)
const withPast = (a) => (a.past ? { ...a, items: { ...Object.fromEntries(Object.entries(a.past).map(([i, x]) => [i, { ...x, days: {}, vars: {} }])), ...a.items } } : a), noDays = (i) => !Object.keys(ix.items[i].days).length, offSeason = (i) => !!ix.past?.[i] && !ix.items[i].auc;
// 실패하면 오늘 값이 없다고 알린다. 이미 받은 오늘 값이 화면에 있으면 다음 차례에 다시 받으므로 알리지 않는다
async function getLive() { let l = null, ok = true; try { l = await Source.live(); } catch { ok = false; } $("#nolive").hidden = ok || !!LIVE(home?.day); return l; }
const typing = () => /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || "") || popKey;
// 열어 둔 창: 새 값이 올라오면 보던 자리 그대로 바꾼다. 무엇을 입력하거나 고르는 중이면 다음 차례에 바꾼다
async function loadLive() {
  if (!fixed || !home || !S || typing()) return; const l = await getLive(); if (!l || typing() || (LIVE(home.day) ? l.day === home.day && l.at === LIVE(home.day).at : !(l.day > home.day))) return;
  for (const k of tables.keys()) if (k.endsWith("/" + l.day)) tables.delete(k); natCache.clear(); [ix, home] = withLive(fixed, l); drawMenu(); if (S.view === "item") await open(); else drawPage();
}
setInterval(() => document.hidden || loadLive(), 5 * 6e4); document.addEventListener("visibilitychange", () => document.hidden || loadLive());
