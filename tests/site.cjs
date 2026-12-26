// 실제 브라우저 회귀 시험. 수정 전(BASE)과 수정 후(NEW)를 로컬 서버로 띄워 비교한다.
//   NODE_PATH=<playwright가 있는 node_modules> BASE=http://127.0.0.1:8771/ NEW=http://127.0.0.1:8772/ node tests/site.cjs [캡처 폴더]
const { chromium } = require("playwright"), assert = require("node:assert/strict"), fs = require("node:fs");
const { BASE, NEW } = process.env, shots = process.argv[2];
const hash = (o) => "#" + encodeURIComponent(JSON.stringify(o));
let n = 0;
const ok = (name, extra = "") => console.log("통과", ++n, name, extra);
(async () => {
  const b = await chromium.launch(), errors = [];
  const open = async (path, o = {}) => {
    const c = await b.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true, ...o }), p = await c.newPage();
    p.setDefaultTimeout(15000);
    p.on("pageerror", (e) => errors.push(path + " " + e.message));
    if (o.store) await p.addInitScript((s) => { for (const k in s) if (!localStorage.getItem(k)) localStorage.setItem(k, s[k]); }, o.store);
    await p.goto(path); await ready(p); return p;
  };
  const ready = async (p) => { await p.waitForTimeout(120); await p.waitForFunction(() => document.querySelector("#board,#panel .graphs") && !document.querySelector("#panel[aria-busy=true]")); };
  const go = async (p, o) => { await p.evaluate((x) => go(x), o); await ready(p); };
  const table = (p, k) => p.evaluate((k) => files[k][2], k);

  // 1. 시세표·상세 숫자가 수정 전과 같은가 (모든 분류, 활성 품목 전부)
  const o = await open(BASE + "?view=b"), w = await open(NEW + "?view=b");
  const cats = await o.evaluate(() => groups.map((g) => g.id));
  let same = 0;
  for (const cat of cats) {
    const pick = async (p) => { await go(p, { cat, id: "", wide: true, open: false, query: "", page: 1 }); return p.evaluate(() => Object.fromEntries((files.board?.[2] || []).map((r, i) => [rows[i].id, r.filter((_, j) => j !== 1)]))); };
    const [x, y] = [cat === "livestock" ? {} : await pick(o), cat === "livestock" ? {} : await pick(w)];
    for (const id in x) { assert.deepEqual(y[id], x[id], cat + id); same++; }
  }
  ok("시세표 숫자 동일", same + "개 품목");
  for (const id of ["08-04", "06-01", "12-01", "10-01", "08-03", "17-01", "71-04"]) for (const tab of ["m", "g", "c", "z", "d"]) {
    const st = { id, cat: await w.evaluate((i) => find(i)?.cat, id), tab, wide: false, open: true, part: "", mk: "", pd: "90", unit: "" };
    if (!st.cat || !(await o.evaluate((i) => !!find(i), id))) continue;
    await go(o, st); await go(w, st);
    assert.deepEqual(await table(w, "daily"), await table(o, "daily")); assert.deepEqual(await table(w, "cmp"), await table(o, "cmp")); same++;
  }
  ok("상세·시장·등급·법인·크기·일별 비교표 동일 (산지 제외)");

  // 2. 산지: 비교표 = 상세 = 차트 = CSV, 원본 파일 합계와도 같은가
  const sum = (a, i) => a.reduce((s, r) => s + r[i], 0), near = (a, b, t) => assert(Math.abs(a - b) <= t, a + " ≠ " + b);
  let regions = 0; const lost = [];
  for (const [id, cat] of [["06-01", "fruit"], ["08-04", "fruit"], ["12-01", "veg"], ["06-14", "fruit"], ["10-01", "veg"], ["08-03", "veg"], ["17-03", "mushroom"]]) {
    if (!(await w.evaluate((i) => !!find(i), id))) continue;
    const st = { id, cat, tab: "p", part: "", mk: "", pd: "all", wide: false, open: true, unit: "" };
    await go(w, st); const cmp = await table(w, "cmp");
    let raw = 0; const total = sum(await table(w, "daily"), 5);
    near(sum(cmp, 3), total, 200);
    for (const r of cmp.slice(0, 12)) {
      await go(w, { ...st, part: "p" + r[0] });
      const d = await table(w, "daily"), chart = await w.evaluate(() => ["a", "q"].reduce((o, k) => ({ ...o, [k]: chart.pts.reduce((s, r) => s + r[k], 0) }), {}));
      near(sum(d, 5), r[3], 1); near(sum(d, 4), r[2], 0.5); near(chart.a, r[3], 1); near(chart.q, r[2], 0.5); regions++;
      if (id === "06-01" && r[0].startsWith("경상")) { await go(o, { ...st, part: "p" + r[0] }); lost.push(r[0] + " 수정 전 " + Math.round((100 * sum(await table(o, "daily"), 5)) / r[3]) + "%"); }
    }
  }
  ok("산지 비교표·상세·차트 합계 일치", regions + "개 산지. 사과 " + lost.join(", "));

  // 3. 실제로 내려받은 CSV = 화면 표
  await go(w, { id: "06-01", cat: "fruit", tab: "p", part: "p경상남도", pd: "all", open: true, wide: false });
  const save = async (k) => { await w.evaluate((k) => download(k), k); const [d] = await Promise.all([w.waitForEvent("download"), w.click('#dlg [data-act=file][data-x="' + k + '"]')]); await w.evaluate(() => document.querySelector("#dlg").close()); return fs.readFileSync(await d.path(), "utf8"); };
  const csv = await save("daily"), lines = csv.slice(1).split("\r\n").slice(1).map((l) => l.split(","));
  assert.equal(csv[0], "\ufeff"); near(lines.reduce((s, l) => s + +l[5], 0), sum(await table(w, "daily"), 5), 0.01);
  ok("CSV 파일 = 화면", lines.length + "일");

  // 4. 과거 제철 품목 검색
  for (const q of ["복숭아", "참외", "자두", "수박", "무화과", "옥수수", "두릅"]) {
    await w.evaluate(() => go({ query: "" })); await ready(w);
    await w.fill("#q", q); await w.press("#q", "Enter"); await ready(w);
    assert.match(await w.title(), new RegExp("^" + q)); assert((await table(w, "daily")).length > 0, q);
  }
  await go(w, { id: "06-08", cat: "fruit", part: "", mk: "", query: "", pd: "30", open: true, wide: false });
  const t = await w.innerText("#panel"); assert.match(t, /최근 거래 2026-12-16/);
  if (shots) await w.screenshot({ path: shots + "/자두_b.png" });
  ok("과거 품목 검색·상세", (await w.innerText("#cats")).match(/최근 2거래일.*검색 가능/)[0]);

  // 5. A·B·C 화면, 예전 공유 주소, 관심 품목 보존, 뒤로 가기, 시장·기간·차트
  const old = { fav: [{ id: "06-01", cat: "fruit", mk: "", part: "p경남", unit: "", pd: "30", open: true }, { id: "08-04", cat: "fruit", mk: "110001", part: "", unit: "", pd: "30", open: true }], saved: [], seen: ["08-04"], terms: ["딸기"], font: 18 };
  for (const v of "abc") {
    const p = await open(NEW + "?view=" + v + "&item=08-04" + hash({ id: "08-04", cat: "fruit", part: "p경남", tab: "p", pd: "90", open: true }), { store: { "nongsan.site.shared.3": JSON.stringify(old) } });
    assert.match(await p.title(), /딸기.*경상남도/); assert(await p.locator("#plot svg").count());
    assert.equal(await p.evaluate(() => mem.fav.length + ":" + mem.font), "2:18");
    const [d, c] = [await table(p, "daily"), await table(p, "cmp")]; near(sum(d, 5), c.find((r) => r[0] === "경상남도")[3], 1);
    await p.evaluate(() => go({ mk: "110001", part: "" })); await ready(p); assert.match(await p.title(), /서울가락/);
    await p.goBack(); await ready(p); assert.match(await p.title(), /경상남도/);
    await p.selectOption('[data-key="pd"]', "7"); await ready(p); assert((await table(p, "daily")).length <= 7);
    await p.evaluate(() => { mem.fav.unshift({ ...s }); save(); }); await p.reload(); await ready(p); assert.equal(await p.evaluate(() => mem.fav.length), 3);
    await p.click("[data-act=library]"); assert.match(await p.innerText("#dlg"), /사과 · 전국 · 산지별 경상남도/); await p.evaluate(() => document.querySelector("#dlg").close());
    if (shots) await p.screenshot({ path: shots + "/" + v + ".png" });
    await p.context().close(); ok(v.toUpperCase() + "안: 예전 주소·관심·글자 크기·차트·시장·기간·뒤로 가기");
  }

  // 6. 월별 상세 파일을 못 읽어도 기본 시세는 남는가
  const c = await b.newContext(), q = await c.newPage(); await q.route("**/data/detail/**", (r) => r.abort());
  await q.goto(NEW + "?view=b" + hash({ id: "08-04", cat: "fruit", tab: "p", open: true, pd: "30" })); await ready(q);
  assert.match(await q.innerText("#panel"), /일부 자료 누락/); assert((await table(q, "daily")).length > 0); ok("상세 파일 실패 시 기본 시세 유지");

  // 7. 폰 폭: 수정 전보다 가로로 더 넘치지 않는가
  for (const v of "abc") {
    const m = {}; for (const [k, u] of [["전", BASE], ["후", NEW]]) { const p = await open(u + "?view=" + v + "&item=08-04", { viewport: { width: 390, height: 730 }, isMobile: true, hasTouch: true }); m[k] = await p.evaluate(() => document.documentElement.scrollWidth); if (shots) await p.screenshot({ path: shots + "/폰_" + v + "_" + k + ".png" }); await p.context().close(); }
    assert(m["후"] <= m["전"], JSON.stringify(m)); ok("폰 390px " + v.toUpperCase() + "안 폭", JSON.stringify(m));
  }
  assert.deepEqual(errors, []); ok("화면 오류 0건");
  await b.close();
})().catch((e) => { console.error("실패", e); process.exit(1); });
