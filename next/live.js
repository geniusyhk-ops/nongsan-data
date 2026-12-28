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
async function getLive() { try { return await Source.live(); } catch { return null; } }
const typing = () => /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || "") || popKey;
// 열어 둔 창: 새 값이 올라오면 보던 자리 그대로 바꾼다. 무엇을 입력하거나 고르는 중이면 다음 차례에 바꾼다
async function loadLive() {
  if (!fixed || !home || !S || typing()) return; const l = await getLive(); if (!l || typing() || (LIVE(home.day) ? l.day === home.day && l.at === LIVE(home.day).at : !(l.day > home.day))) return;
  for (const k of tables.keys()) if (k.endsWith("/" + l.day)) tables.delete(k); natCache.clear(); [ix, home] = withLive(fixed, l); drawMenu(); if (S.view === "item") await open(); else drawPage();
}
setInterval(() => document.hidden || loadLive(), 5 * 6e4); document.addEventListener("visibilitychange", () => document.hidden || loadLive());
