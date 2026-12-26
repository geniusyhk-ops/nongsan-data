// 화면 설정: 글자 크기, 표 밀도, 고대비. 모든 화면이 함께 쓰고 이 브라우저에만 저장한다. <head>에서 먼저 실행해 화면이 바뀌어 보이지 않게 한다.
const View = (() => {
  const KEY = "nongsan.view", DEF = { size: "base", density: "base", contrast: "base" }, root = document.documentElement;
  const SETS = [["size", "글자 크기", [["base", "기본"], ["lg", "크게"], ["xl", "매우 크게"]]], ["density", "표 표시 밀도", [["compact", "간결하게"], ["base", "기본"], ["roomy", "여유 있게"]]], ["contrast", "화면 대비", [["base", "기본"], ["more", "고대비"]]]];
  const ok = (k, v) => SETS.find((x) => x[0] === k)?.[2].some((x) => x[0] === v);
  let now = { ...DEF };
  const load = () => { try { const x = JSON.parse(localStorage.getItem(KEY)); now = { ...DEF }; for (const k in DEF) if (ok(k, x?.[k])) now[k] = x[k]; } catch { now = { ...DEF }; } }, apply = () => { for (const k in DEF) root.dataset[k] = now[k]; };
  load(); apply();
  const set = (k, v) => { if (!ok(k, v)) return; now[k] = v; try { localStorage.setItem(KEY, JSON.stringify(now)); } catch { /* 저장이 막혀도 지금 화면에는 적용한다 */ } apply(); dispatchEvent(new Event("viewchange")); };
  const panel = () => `<div class="viewset">${SETS.map(([k, t, L]) => `<fieldset><legend>${t}</legend>${L.map(([v, n]) => `<label><input type="radio" name="view-${k}" value="${v}" data-view="${k}" ${now[k] === v ? "checked" : ""}>${n}</label>`).join("")}</fieldset>`).join("")}</div>`;
  function open() { let d = document.querySelector("dialog.viewdlg"); if (!d) { d = document.createElement("dialog"); d.className = "viewdlg"; d.setAttribute("aria-labelledby", "viewtitle"); document.body.append(d); } d.innerHTML = `<h2 id="viewtitle">화면 설정</h2>${panel()}<div class="end"><button type="button" class="main primary" data-view-close>확인</button></div>`; d.showModal(); }
  document.addEventListener("change", (e) => { const k = e.target.dataset?.view; if (k) set(k, e.target.value); });
  document.addEventListener("click", (e) => { if (e.target.closest?.("[data-view-open]")) { e.preventDefault(); open(); } else if (e.target.closest?.("[data-view-close]")) e.target.closest("dialog").close(); });
  addEventListener("storage", (e) => { if (e.key === KEY) { load(); apply(); dispatchEvent(new Event("viewchange")); } });
  // 시세 화면이 마지막 조회 주소를 남기면 출하일지의 '농산물 시세'가 그 자리로 돌아간다. 이 탭 안에서만 기억하고 시세 조회 조건만 들어 있다
  const BACK = "nongsan.back", remember = () => { try { sessionStorage.setItem(BACK, location.pathname + location.search + location.hash); } catch { /* 못 남기면 첫 화면으로 간다 */ } }, back = (home) => { try { const u = sessionStorage.getItem(BACK); if (u && u[0] === "/" && u[1] !== "/") return u; } catch { /* 위와 같다 */ } return home; };
  return { get: () => ({ ...now }), set, panel, open, remember, back };
})();
if (typeof module !== "undefined") module.exports = View;
