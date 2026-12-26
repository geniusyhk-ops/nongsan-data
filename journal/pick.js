// 긴 선택 칸(품목·품종·시장)에 검색을 붙인다. 원래 select는 눈에만 안 보이게 두고 값과 change를 그대로 쓰므로 저장하는 쪽은 바뀌지 않는다.
// 시세 화면의 '내 출하 기록' 탭과 출하일지가 함께 쓴다. 이름은 전역에 남기지 않는다.
(() => {
  const WHERE = "select:is([data-qh=item], [data-qh=variety], [data-qh=market], [data-sl=item], [data-sl=market], [data-pick=item], [data-pick=variety], [data-pick=market])", LONG = 20;
  const NAME = { item: "품목", variety: "품종", market: "시장" }, esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]), plain = (s) => s.toLowerCase().replace(/\s/g, "");
  const kind = (sel) => sel.dataset.qh || sel.dataset.sl || sel.dataset.pick, text = (sel) => (sel.value ? sel.selectedOptions[0]?.text || "" : ""), cat = (sel, id) => (kind(sel) === "item" && typeof ix !== "undefined" && ix?.items[id]?.cat) || "";
  const box = document.createElement("div"), live = document.createElement("div"); box.id = "pk"; box.hidden = true; live.className = "vh"; live.setAttribute("role", "status"); document.body.append(box, live);
  let at = null, L = [], hi = -1;                    // 지금 연 칸 {sel, inp}, 보이는 보기, 고른 자리

  function find(sel, q) {
    const x = plain(q), all = [...sel.options].filter((o) => o.value && o.value !== "__" && o.text.trim()).map((o) => ({ v: o.value, t: o.text, c: cat(sel, o.value) })); if (!x) return all;
    const cho = /^[ㄱ-ㅎ]+$/.test(x), score = (t) => { const n = cho ? Calc.chosung(t) : plain(t); return n === x ? 0 : n.startsWith(x) ? 1 : n.includes(x) ? 2 : 9; };
    return all.map((o) => [score(o.t), o]).filter(([s]) => s < 9).sort((a, b) => a[0] - b[0]).map(([, o]) => o);
  }
  function show(q = "") {
    const { sel, inp } = at, what = NAME[kind(sel)], self = [...sel.options].find((o) => o.value === "__"); L = find(sel, q); const n = L.length; hi = q ? (n ? 0 : -1) : L.findIndex((o) => o.v === sel.value);
    if (self) L.push({ v: "__", t: self.text, c: "" });
    box.innerHTML = `<p>${n ? `${what} ${n}개${q ? "" : " · 이름이나 초성으로 찾기"}` : `'${esc(q)}' ${what} 검색 결과가 없습니다. 검색어를 줄이거나 초성(예: ${what === "시장" ? "ㄱㄹ" : "ㄸㄱ"})으로 검색해 주세요.`}</p><div role="listbox" id="pkl" aria-label="${what}">${L.map((o, i) => `<div role="option" id="pk${i}" data-pk="${i}"><b>${esc(o.t)}</b>${o.c && !o.t.includes(o.c) ? `<small>${esc(o.c)}</small>` : ""}</div>`).join("")}</div>`;
    box.hidden = false; box.scrollTop = 0; inp.setAttribute("aria-expanded", "true"); inp.setAttribute("aria-controls", "pkl"); live.textContent = n ? `${what} ${n}개` : `맞는 ${what} 없음`; place(); mark();
  }
  function place() {
    if (!at || box.hidden) return; const r = at.inp.getBoundingClientRect(), v = window.visualViewport, H = v ? v.offsetTop + v.height : innerHeight, W = document.documentElement.clientWidth, w = Math.min(Math.max(r.width, 280), W - 16), below = H - r.bottom - 10, up = below < 200 && r.top > below;
    Object.assign(box.style, { width: w + "px", left: Math.max(8, Math.min(r.left, W - w - 8)) + scrollX + "px", maxHeight: Math.max(140, Math.min(380, up ? r.top - 10 : below)) + "px" }); box.style.top = (up ? r.top - box.offsetHeight - 4 : r.bottom + 4) + scrollY + "px";
  }
  function mark() { box.querySelectorAll("[data-pk]").forEach((x, i) => { x.setAttribute("aria-selected", i === hi); if (i === hi) box.scrollTop = Math.max(0, Math.min(box.scrollTop, x.offsetTop - 40), x.offsetTop + x.offsetHeight - box.clientHeight); }); hi >= 0 ? at.inp.setAttribute("aria-activedescendant", "pk" + hi) : at.inp.removeAttribute("aria-activedescendant"); }
  function shut() { if (!at) return; const { sel, inp } = at; at = null; box.hidden = true; box.innerHTML = live.textContent = ""; inp.setAttribute("aria-expanded", "false"); inp.removeAttribute("aria-activedescendant"); inp.value = text(sel); }
  function take(o) {
    const { sel, inp } = at, same = sel.value === o.v; sel.value = o.v; shut(); if (same) return;
    sel.dataset.mute = 1; sel.focus({ preventScroll: true }); delete sel.dataset.mute; sel.dispatchEvent(new Event("change", { bubbles: true })); if (sel.isConnected && document.activeElement === sel) inp.focus({ preventScroll: true });       // 다시 그리는 쪽이 select의 자리를 기억해 되돌린다
  }
  function open(sel, inp) { if (at?.inp === inp) return; shut(); if (sel.disabled) return; at = { sel, inp }; inp.select(); show(); if (innerWidth <= 640 && innerHeight - inp.getBoundingClientRect().bottom < 420) { inp.scrollIntoView({ block: "start" }); place(); } }

  function dress(sel) {
    let inp = sel.previousElementSibling; const has = inp?.classList.contains("pki"), long = sel.options.length > LONG;
    if (!long) { if (has) { inp.remove(); sel.classList.remove("vh"); sel.removeAttribute("tabindex"); sel.removeAttribute("aria-hidden"); } return; }
    if (!has) {
      const focused = document.activeElement === sel; inp = document.createElement("input"); inp.className = "pki " + sel.className; inp.type = "text"; inp.placeholder = "이름으로 찾기"; for (const [k, v] of Object.entries({ role: "combobox", "aria-expanded": "false", "aria-autocomplete": "list", autocomplete: "off", spellcheck: "false", enterkeyhint: "done" })) inp.setAttribute(k, v);
      sel.before(inp); sel.classList.add("vh"); sel.tabIndex = -1; sel.setAttribute("aria-hidden", "true"); sel.addEventListener("focus", () => sel.dataset.mute || inp.focus()); sel.addEventListener("change", () => at?.inp !== inp && (inp.value = text(sel)));
      inp.addEventListener("click", () => open(sel, inp)); inp.addEventListener("change", (e) => e.stopPropagation()); inp.addEventListener("blur", () => at?.inp === inp && shut());
      inp.addEventListener("input", (e) => { e.stopPropagation(); if (at?.inp !== inp) { shut(); at = { sel, inp }; } show(inp.value.trim()); });
      inp.addEventListener("keydown", (e) => {
        if (e.isComposing) return; const mine = at?.inp === inp, down = e.key === "ArrowDown";
        if (down || e.key === "ArrowUp") { e.preventDefault(); e.stopPropagation(); if (!mine) return open(sel, inp); if (L.length) { hi = hi < 0 ? (down ? 0 : L.length - 1) : (hi + (down ? 1 : L.length - 1)) % L.length; mark(); } }
        else if (mine && e.key === "Enter") { e.preventDefault(); e.stopPropagation(); if (L[hi]) take(L[hi]); } else if (mine && e.key === "Escape") { e.preventDefault(); e.stopPropagation(); shut(); }
      });
      if (focused) inp.focus({ preventScroll: true });
    }
    if (at?.inp !== inp && inp.value !== text(sel)) inp.value = text(sel);
  }
  const all = () => { if (at && !at.inp.isConnected) { at = null; box.hidden = true; } document.querySelectorAll(WHERE).forEach(dress); };
  box.addEventListener("mousedown", (e) => e.preventDefault());              // 누르는 동안 칸의 초점을 지킨다
  box.addEventListener("click", (e) => { const o = e.target.closest("[data-pk]"); if (o && at) take(L[+o.dataset.pk]); });
  addEventListener("resize", place); window.visualViewport?.addEventListener("resize", place);
  new MutationObserver(all).observe(document.querySelector("#main"), { childList: true, subtree: true }); all();
})();
