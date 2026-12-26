// 성능: 가짜 기록 100·1,000·10,000건(50,000줄). 매번 새 임시 프로필이라 실제 기록과 섞이지 않는다. 실행: node tests/journal_perf.cjs [결과.json]
const { chromium } = require("playwright"), fs = require("fs"), os = require("os"), path = require("path"), fake = require("./journal_fake.cjs"), U = process.env.URL_ || "http://127.0.0.1:8765/";
(async () => {
  const out = [];
  for (const n of [100, 1000, 10000]) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jperf-")), c = await chromium.launchPersistentContext(dir, { headless: true, viewport: { width: 1366, height: 768 } }), p = c.pages()[0]; p.on("pageerror", (e) => { console.error("오류", e.message); process.exitCode = 1; });
    const ready = (v) => p.waitForFunction((v) => document.body.dataset.ready === v, v, { timeout: 120000 }), file = path.join(dir, "b.json"), F = fake(n); fs.writeFileSync(file, JSON.stringify(F)); const r = { 건수: n, 줄: F.data.ships.reduce((s, x) => s + x.rows.length, 0) }, T = async (k, f) => { const a = performance.now(); await f(); r[k] = Math.round(performance.now() - a); };
    await p.goto(U + "journal/#data"); await ready("data");
    await T("백업파일_확인", async () => { await p.setInputFiles("#rfile", file); await p.waitForSelector("[data-act=merge]", { timeout: 120000 }); });
    await T("복원_합치기", async () => { await p.click("[data-act=merge]"); await p.waitForFunction((n) => live.length === n, n, { timeout: 120000 }); });
    await p.waitForTimeout(n > 5000 ? 20000 : 5000);      // 뒤에서 도는 시장 비교가 끝나길 기다린다
    await T("첫화면_목록", async () => { await p.goto("about:blank"); await p.goto(U + "journal/#list"); await ready("list"); });
    await T("홈_내출하", async () => { await p.goto(U + "next/"); await p.waitForSelector("#myship table", { timeout: 60000 }); }); await p.goto(U + "journal/#list"); await ready("list");
    Object.assign(r, await p.evaluate(async () => { const o = {}, t = async (k, f) => { const a = performance.now(); await f(); document.body.offsetHeight; o[k] = Math.round((performance.now() - a) * 10) / 10; };
      await t("기간조회", () => { F.period = "custom"; F.from = "2026-11-01"; F.to = "2026-12-31"; return draw(); }); F = { ...F0 };
      await t("글자검색", () => { F.q = "중앙청과"; return draw(); }); F = { ...F0 }; const s = structuredClone(live[0]), seen = s.updated; s.memo = "성능"; await t("한건저장", () => Store.saveShip(s, seen)); await reload();
      location.hash = "stats"; await new Promise((r) => setTimeout(r, 1500)); F.period = "all"; F.auto = false; await t("성적_전체", () => draw()); F.period = "season"; await t("성적_이번작기", () => draw()); F = { ...F0, auto: false };
      await t("CSV만들기", () => { const rows = Journal.sheet("ships", live, { analyses: D.ana, seasons: D.seasons, houses: D.houses, today: today() }); o.CSV줄 = rows.length; return new Blob([rows.map((r) => r.join(",")).join("\n")]).size; });
      await t("백업만들기", async () => { const d = await Store.dump(); o.백업MB = Math.round(new Blob([JSON.stringify(Journal.pack(d.data, d.settings, ""))]).size / 1e5) / 10; });
      const e = await navigator.storage.estimate(); o.저장공간MB = Math.round(e.usage / 1e5) / 10; o.메모리MB = Math.round(performance.memory.usedJSHeapSize / 1e6); return o; }));
    out.push(r); console.log(JSON.stringify(r)); await c.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  } if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(out, null, 1));
})().catch((e) => { console.error(e); process.exit(1); });
