// 자료 파일의 주소를 정하는 한 곳. BASE가 비면 저장소 안의 파일을 읽고(개발), 배포판은 scripts/build_site.py가 자료 저장소 주소를 넣는다.
// 배포판의 파일 이름에는 내용의 지문이 들어 있어 옛 파일이 브라우저에 남아도 섞이지 않는다. current.json만 새로 확인한다.
const Source = (() => {
  const BASE = "", SITE = "", local = document.currentScript.src.replace(/source\.js.*$/, ""), json = async (u, how) => { const r = await fetch(u, how); if (!r.ok) throw Error(u.split("/").at(-1)); return r.json(); };
  let cur; const current = (fresh) => { if (!cur || fresh) { const p = (cur = json(BASE + "current.json", fresh ? { cache: "no-cache" } : undefined)); p.catch(() => cur === p && (cur = null)); } return cur; };
  return {
    remote: !!BASE, site: SITE,          // site: 대표 주소(canonical)에 쓰는 공식 주소. 시험 주소에서 열어도 공식 주소를 가리킨다
    // index·home·codes. fresh면 새 판이 있는지 다시 본다
    file: async (name, fresh) => (BASE ? json(`${BASE}releases/${(await current(fresh)).release}/${name}`) : json(`${local}data/${name}`, fresh ? { cache: fresh } : undefined)),
    built: async () => (BASE ? (await json(BASE + "current.json", { cache: "no-cache" })).built : (await json(`${local}data/home.json`, { cache: "no-cache" })).built),
    live: async () => (BASE ? json(BASE + "live.json", { cache: "no-cache" }) : null),          // 당일 경매(잠정). 개발 화면에는 없다
    day: (ix, item, d) => (BASE ? `${BASE}d/${item}/${d}.${ix.days[d].v}.json` : `${local}data/d/${item}/${d}.json?v=${ix.days[d].sig}`),
    sale: (ix, item) => (BASE ? `${BASE}s/${ix.sale}/${item}.json` : `${local}../data/items/${item}.json`),
  };
})();
