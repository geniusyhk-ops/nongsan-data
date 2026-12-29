// 오늘 경매(잠정)를 확정 자료 뒤에 하루로 이어 붙인다. scripts/live.py가 30분마다 올리는 live/now.json은 home.json·index.json과 같은 형식이라
// 홈·목록·순위·시장·품목 화면이 모두 같은 계산으로 오늘 기준이 된다. 확정 자료가 그날까지 나오면 저절로 쓰지 않는다. 등급·크기·수산물은 당일 자료에 없다.
let fixed = null;                                         // 확정 자료 그대로: [index, home]
const LIVE = (d) => ix?.days[d]?.live, early = (d) => !!LIVE(d)?.early, clock = (d) => { const u = LIVE(d).until; return `${u.slice(0, 10) === d ? "" : md(u.slice(0, 10)) + " "}${u.slice(11)}`; };
const liveText = (d) => (early(d) ? `${clock(d)} 낙찰까지 집계 중` : `${clock(d)} 낙찰까지 잠정 집계`), noSize = (c) => ["grade", "size"].filter((k) => c[k]).map((k) => Calc.DIMS[k]).join("·");
function withLive([a, b], l) {
  if (l?.v !== 2 || !(l.day > b.day) || !l.home?.board) return [a, b]; const items = { ...a.items };
  for (const [i, [name, cat, sum, vars]] of Object.entries(l.items)) { const x = items[i]; items[i] = { ...(x || { name, cat }), auc: 1, days: { ...x?.days, [l.day]: sum }, vars: { ...x?.vars, ...vars } }; }
  return [{ ...a, items, days: { ...a.days, [l.day]: l.state } }, { ...l.home, built: b.built, corps: { ...b.corps, ...l.home.corps }, areas: [...b.areas, ...l.home.areas] }];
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
async function getLive() { try { return await Source.live(); } catch { return null; } }
const typing = () => /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || "") || popKey;
// 열어 둔 창: 새 값이 올라오면 보던 자리 그대로 바꾼다. 무엇을 입력하거나 고르는 중이면 다음 차례에 바꾼다
async function loadLive() {
  if (!fixed || !home || !S || typing()) return; const l = await getLive(); if (!l || typing() || (LIVE(home.day) ? l.day === home.day && l.at === LIVE(home.day).at : !(l.day > home.day))) return;
  for (const k of tables.keys()) if (k.endsWith("/" + l.day)) tables.delete(k); natCache.clear(); [ix, home] = withLive(fixed, l); drawMenu(); if (S.view === "item") await open(); else drawPage();
}
setInterval(() => document.hidden || loadLive(), 5 * 6e4); document.addEventListener("visibilitychange", () => document.hidden || loadLive());
