// 자료 파일의 주소를 정하는 한 곳. BASE가 비면 저장소 안의 파일을 읽고(개발), 배포판은 scripts/build_site.py가 자료 저장소 주소를 넣는다.
// 배포판의 파일 이름에는 내용의 지문이 들어 있어 옛 파일이 브라우저에 남아도 섞이지 않는다. current.json만 새로 확인한다.
// GitHub Pages처럼 자료 폴더 없이 올라간 주소에서는 공개 자료 저장소를 읽는다(저장소에는 precise/data가 없어 404가 난다). 내 컴퓨터에서만 저장소 안의 파일을 쓴다.
const Source = (() => {
  const BASE = "", SITE = "", FROM = BASE || (/^(localhost|127\.|\[::1\]|$)|\.(localhost|test)$/.test(location.hostname) ? "" : "https://data.antspring.com/"), local = document.currentScript.src.replace(/source\.js.*$/, ""), json = async (u, how) => { const r = await fetch(u, { signal: AbortSignal.timeout?.(30000), ...how }); if (!r.ok) throw Error(u.split("/").at(-1)); return r.json(); };
  let cur; const current = (fresh) => { if (!cur || fresh) { const p = (cur = json(FROM + "current.json", fresh ? { cache: "no-cache" } : undefined)); p.catch(() => cur === p && (cur = null)); } return cur; };
  return {
    remote: !!FROM, site: SITE,          // site: 대표 주소(canonical)에 쓰는 공식 주소. 시험 주소에서 열어도 공식 주소를 가리킨다
    // index·home·codes. fresh면 새 판이 있는지 다시 본다
    file: async (name, fresh) => (FROM ? json(`${FROM}releases/${(await current(fresh)).release}/${name}`) : json(`${local}data/${name}`, fresh ? { cache: fresh } : undefined)),
    built: async () => (FROM ? (await json(FROM + "current.json", { cache: "no-cache" })).built : (await json(`${local}data/home.json`, { cache: "no-cache" })).built),
    live: async () => (FROM ? json(FROM + "live/now.json", { cache: "no-cache", signal: AbortSignal.timeout(6000) }) : null),          // 당일 경매(잠정). 늦으면 확정 자료로 먼저 그린다. 개발 화면에는 없다
    old: async (ix) => (FROM && ix.old ? json(`${FROM}o/${ix.old}/days.json`) : null),          // 지난 날의 상태와 거래일. 품목 화면을 다 그린 뒤 받는다
    long: (ix, item) => Object.entries(ix.items[item].h || {}).map(([y, v]) => (FROM ? `${FROM}h/${item}/${y}.${v}.json` : `${local}data/h/${item}/${y}.json?v=${v}`)),
    day: (ix, item, d) => (ix.days[d].old ? `${FROM}o/${ix.old}/${item}/${d}.json` : ix.days[d].live ? `${FROM}live/d/${item}.json?v=${ix.days[d].live.at}` : FROM ? `${FROM}d/${item}/${d}.${ix.days[d].v}.json` : `${local}data/d/${item}/${d}.json?v=${ix.days[d].sig}`),
    sale: (ix, item) => (FROM ? `${FROM}s/${ix.sale}/${item}.json` : `${local}../data/items/${item}.json`),
  };
})();
