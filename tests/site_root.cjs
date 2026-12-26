// 기존 시세판(저장소 맨 위) 회귀 시험. 고치기 전에 실패하는 것을 먼저 확인하려고 만들었다.
//   $env:NODE_PATH="$env:USERPROFILE\stock-metaverse\node_modules"; $env:URL="http://127.0.0.1:8765/"; node tests/site_root.cjs [캡처 폴더]
const { chromium } = require("playwright"), assert = require("node:assert/strict");
const URL0 = process.env.URL || "http://127.0.0.1:8765/", shots = process.argv[2];
const out = [];
const check = async (name, fn) => {
  try { await fn(); out.push("통과 " + name); }
  catch (e) { out.push("실패 " + name + " :: " + String(e.message).split("\n")[0]); }
};
const ready = (p) => p.waitForFunction(() => document.querySelector("#board,#panel .graphs") && !document.querySelector("#panel[aria-busy=true]"));
(async () => {
  const b = await chromium.launch(), errors = [];
  const open = async (path, o = {}) => {
    const c = await b.newContext({ viewport: { width: 1366, height: 768 }, ...o }), p = await c.newPage();
    p.setDefaultTimeout(15000);
    p.on("pageerror", (e) => errors.push(e.message));
    if (o.store) await p.addInitScript((s) => { for (const k in s) if (!localStorage.getItem(k)) localStorage.setItem(k, s[k]); }, o.store);
    await p.goto(path); await ready(p);
    return p;
  };

  // 공통 머리: 상위 메뉴 4개와 현재 위치 표시 (요청 4·5번)
  const p = await open(URL0 + "?view=a");
  await check("전체 메뉴(gnav) 4개: 농산물 시세·내 출하일지·농장 관리·설정", async () => {
    const t = await p.locator('nav.gnav[aria-label="전체 메뉴"] a').allInnerTexts();
    assert.deepEqual(t, ["농산물 시세", "내 출하일지", "농장 관리", "설정"]);
  });
  await check("gnav 출하일지 링크는 journal/#list", async () => {
    const h = await p.locator('nav.gnav a', { hasText: "내 출하일지" }).getAttribute("href");
    assert.equal(h, "journal/#list");
  });
  await check("현재 상위 메뉴 aria-current=page", async () => {
    assert.equal(await p.locator('nav.gnav a[aria-current="page"]').innerText(), "농산물 시세");
  });
  await check("세부 메뉴 안의 화면 설정 단추는 view.js 창을 연다", async () => {
    await p.click('[data-view-open]');
    assert.ok(await p.locator("dialog.viewdlg[open]").count());
    await p.click("[data-view-close]");
  });
  await check("시세 화면이 조회 자리를 남긴다(View.remember)", async () => {
    assert.ok(await p.evaluate(() => sessionStorage.getItem("nongsan.back")));
  });

  // 검색 (P0-08)
  await check("검색 '설향': 딸기 > 설향 으로 품종 결과 표시", async () => {
    await p.fill("#q", "설향"); await p.waitForFunction(() => !document.querySelector("#suggest").hidden);
    const first = await p.locator("#suggest [data-act=hit]").first().innerText();
    assert.match(first, /딸기 > 설향/);
  });
  await check("검색 '설향 딸기'(순서 바꿔도) 일치", async () => {
    await p.fill("#q", "설향 딸기");
    assert.match(await p.locator("#suggest").innerText(), /딸기 > 설향/);
  });
  await check("품종 선택 시 '딸기 전체 평균가격 [모든 품종 포함]' 제목과 안내 문장", async () => {
    await p.fill("#q", "설향"); await p.locator("#suggest [data-act=hit]").first().click(); await ready(p);
    const t = await p.innerText("#panel");
    assert.match(t, /딸기 전체 평균가격 \[모든 품종 포함\]/);
    assert.match(t, /설향 단독 시세를 제공할 수 없어 딸기 전체 품종의 평균가격을 표시합니다/);
  });

  await check("품종 안내에서 next 정밀 시세(설향)로 이동하는 링크", async () => {
    const href = await p.locator("#panel a", { hasText: "설향 정밀 시세 보기" }).getAttribute("href");
    assert.equal(href, "next/?item=08-04&variety=13");
  });

  // 표기 (16번)
  await check("증감률에 ▲/▼ 와 +/− 가 겹치지 않음", async () => {
    const t = await p.innerText("body");
    assert.equal(/[▲▼]\s*[+−]/.test(t), false);
  });

  // 글자 크기 · 화면 설정 (7번)
  await check("글자 크기 '크게'가 실제 화면 글자에 적용(html 16px→18px)", async () => {
    const q = await open(URL0 + "?view=b", { store: { "nongsan.view": JSON.stringify({ size: "lg", density: "base", contrast: "base" }) } });
    assert.equal(await q.evaluate(() => getComputedStyle(document.documentElement).fontSize), "18px");
    await q.context().close();
  });
  await check("예전 글자 18px 설정을 공통 '크게'로 이어받음", async () => {
    const q = await open(URL0 + "?view=a", { store: { "nongsan.site.shared.3": JSON.stringify({ fav: [], seen: [], terms: [], saved: [], font: 18 }) } });
    assert.equal(await q.evaluate(() => document.documentElement.dataset.size), "lg");
    await q.context().close();
  });

  // 짧은 공유 주소 (15번)
  await check("공유 주소 200자 이하, 기본값·내부 상태 없음", async () => {
    await p.evaluate(() => go({ id: "08-04", cat: "fruit", tab: "p", pd: "30", open: true }));
    await ready(p);
    const href = await p.evaluate(() => location.href);
    assert.ok(href.length < 200, "길이 " + href.length);
    assert.equal(/page|wide|expanded|checked|size/.test(decodeURIComponent(href.split("#")[1] || "")), false);
  });
  await check("예전 긴 # 주소(JSON)도 같은 화면으로 연다", async () => {
    const q = await open(URL0 + "?view=b#" + encodeURIComponent(JSON.stringify({ id: "08-04", cat: "fruit", tab: "p", pd: "30", open: true })));
    assert.match(await q.innerText("#panel"), /딸기/);
    await q.context().close();
  });

  // 저장 정리 (13번): 전체 기록 삭제는 확인을 거친다
  await check("'기록 삭제'는 확인 창을 거친다", async () => {
    await p.evaluate(() => { mem.terms = ["테스트검색어"]; save(); });
    let asked = false;
    p.once("dialog", (d) => { asked = true; d.dismiss(); });
    await p.fill("#q", ""); await p.locator("#q").focus(); await ready(p);
    await p.click('#suggest [data-act=forget]').catch(() => {});
    assert.ok(asked, "확인 창이 뜨지 않음");
    assert.deepEqual(await p.evaluate(() => mem.terms), ["테스트검색어"]);
  });

  assert.deepEqual(errors, [], "화면 오류: " + errors.join(" | "));
  out.push("통과 화면 오류 0건");
  if (shots) await p.screenshot({ path: shots + "/root_1366.png" });
  await b.close();
  console.log(out.join("\n"));
  const fail = out.filter((l) => l.startsWith("실패")).length;
  console.log("합계: 통과 " + (out.length - fail) + " / 실패 " + fail);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error("시험 중단", e); process.exit(2); });
