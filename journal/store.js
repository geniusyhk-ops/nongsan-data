// 출하일지 저장소. 이 브라우저의 IndexedDB에만 쓴다. 밖으로 보내는 코드가 없다.
// 화면은 아래 함수만 부른다. 나중에 서버와 맞추게 되면 같은 이름의 함수를 가진 다른 저장소로 바꿔 끼운다.
const Store = (() => {
  const NAME = "nongsan-journal", DBV = 2, UI = "nongsan.journal.ui", ALL = [...Journal.STORES, "meta"]; let db = null, name = NAME;
  const chan = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(NAME), now = () => new Date().toISOString();
  const why = (e) => Error(e?.name === "QuotaExceededError" ? "브라우저 저장공간이 부족하여 저장하지 못했습니다. 입력한 내용은 화면에 유지됩니다. 백업 파일을 먼저 다운로드해 주세요" : e?.message?.startsWith("다른 창") ? e.message : `저장하지 못했습니다(${e?.name || "오류"}). 입력한 내용은 화면에 유지됩니다`);
  const req = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  // 버전이 올라가면 없는 저장 칸만 더 만든다. 있던 기록은 건드리지 않는다
  function open(o = {}) {
    name = o.name || NAME; return new Promise((ok, no) => {
      let r; try { r = indexedDB.open(name, o.version || DBV); } catch (e) { return no(e); }
      r.onupgradeneeded = (e) => { for (const s of ALL) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, { keyPath: "id" }); const h = r.transaction.objectStore("history"); if (!h.indexNames.contains("ship")) h.createIndex("ship", "ship"); if (e.oldVersion === 1) { const c = r.transaction.objectStore("ships").openCursor(); c.onsuccess = () => { const k = c.result; if (k) { k.update(Journal.up2(k.value)); k.continue(); } }; } };      // 2판: 칸을 더한다. 중간에 실패하면 1판 그대로 남는다
      r.onsuccess = () => { db = r.result; db.onversionchange = () => { db.close(); db = null; }; ok(db); }; r.onerror = () => no(r.error); r.onblocked = () => no(Error("다른 창에서 출하일지를 닫은 뒤 다시 여세요"));
    });
  }
  // 한 묶음은 모두 저장되거나 하나도 저장되지 않는다. 디스크에 적힌 뒤에야 끝났다고 한다
  function tx(stores, work, count = 0) {
    return new Promise((ok, no) => {
      if (!db) return no(Error("저장소가 열려 있지 않습니다")); let out, bad, t; try { t = db.transaction([...new Set([...stores, "meta"])], "readwrite", { durability: "strict" }); } catch (e) { return no(why(e)); }
      t.oncomplete = () => { if (count) chan?.postMessage("changed"); ok(out); }; t.onabort = () => no(why(bad || t.error)); t.onerror = (e) => { bad ||= e.target.error; };
      (async () => { out = await work((s) => t.objectStore(s)); if (count) { const m = t.objectStore("meta"), v = (await req(m.get("state"))) || { id: "state", changes: 0 }; v.changes += count; v.edited = now(); m.put(v); } })().catch((e) => { bad = e; try { t.abort(); } catch {} });
    });
  }
  const all = (s) => req(db.transaction(s).objectStore(s).getAll()), get = (s, id) => req(db.transaction(s).objectStore(s).get(id));
  const keep = (id, v) => tx([], (o) => req(o("meta").put({ id, ...v })));       // 임시 입력·백업 시각처럼 기록 수에 넣지 않는 것
  // 출하 저장. base는 불러왔을 때의 수정 시각. 그 사이 다른 창에서 고쳤으면 덮어쓰지 않는다
  function saveShip(s, base = "", what = "") {
    const at = now(); return tx(["ships", "history"], async (o) => { const old = await req(o("ships").get(s.id)); if ((old?.updated || "") !== base) throw Error("다른 창에서 이 출하내역을 먼저 수정했습니다. 새로고침한 후 다시 수정해 주세요"); const x = { ...structuredClone(s), created: old?.created || at, updated: at }; o("ships").put(x); o("history").put({ id: Journal.uid(), ship: s.id, at, what: what || (old ? "고침" : "처음 저장"), before: old || null }); return x; }, 1);
  }
  // 여러 출하의 같은 칸을 한꺼번에 바꾼다. 하나라도 다른 창에서 먼저 바뀌었으면 모두 저장하지 않는다. 변경 전 모습은 건마다 이력에 남는다
  function patchMany(list, what) { const at = now(); return tx(["ships", "history"], async (o) => { for (const [s, change] of list) { const old = await req(o("ships").get(s.id)); if (!old || (old.updated || "") !== (s.updated || "")) throw Error("다른 창에서 이 출하내역을 먼저 수정했습니다. 새로고침한 후 다시 수정해 주세요"); o("ships").put({ ...old, ...change, updated: at }); o("history").put({ id: Journal.uid(), ship: s.id, at, what, before: old }); } }, list.length); }
  const put = (s, rows, count = rows.length) => tx([s], (o) => { for (const r of rows) o(s).put(r); }, count), del = (s, ids) => tx([s], (o) => { for (const i of ids) o(s).delete(i); }, ids.length);
  function saveBatch(ships, batch) { const at = now(), list = ships.map((s) => ({ ...s, batch: batch.id, created: at, updated: at })); return tx(["ships", "batches"], (o) => { for (const s of list) o("ships").put(s); o("batches").put({ ...batch, at, ids: list.map((s) => s.id) }); return list; }, list.length); }
  // 삭제는 휴지통으로. 되살리면 deleted만 비운다
  function trash(ids, on = true, batch = null) { const at = now(); return tx(["ships", "history", "batches"], async (o) => { for (const id of ids) { const s = await req(o("ships").get(id)); if (!s || !!s.deleted === on) continue; o("history").put({ id: Journal.uid(), ship: id, at, what: on ? "휴지통으로 옮김" : "되살림", before: null }); o("ships").put({ ...s, deleted: on ? at : "", updated: at }); } if (batch) o("batches").put({ ...batch, undone: on ? at : "" }); }, ids.length); }
  const purge = (ids) => tx(["ships", "history", "analyses"], async (o) => { for (const id of ids) { o("ships").delete(id); o("analyses").delete(id); for (const k of await req(o("history").index("ship").getAllKeys(id))) o("history").delete(k); } }, ids.length);
  const historyOf = (id) => req(db.transaction("history").objectStore("history").index("ship").getAll(id));
  async function dump() { const t = db.transaction(ALL), out = {}; await Promise.all(ALL.map(async (s) => { out[s] = await req(t.objectStore(s).getAll()); })); const settings = out.meta.find((x) => x.id === "settings") || {}; delete out.meta; return { data: out, settings }; }
  // 복원. 지우고 쓰는 일이 한 거래라서 중간에 실패하면 예전 자료가 그대로 남는다. 바로 앞의 자료는 'before'에 한 벌 둔다
  async function replace(data, settings, { snapshot = true } = {}) {
    const old = snapshot ? await dump() : null, at = now(); return tx(ALL, async (o) => { if (old) o("meta").put({ id: "before", at, ...old }); for (const s of Journal.STORES) { o(s).clear(); for (const r of data[s] || []) o(s).put(r); } if (settings) o("meta").put({ ...settings, id: "settings" }); o("meta").delete("draft"); for (const s of Journal.STORES) { const n = await req(o(s).count()); if (n !== (data[s] || []).length) throw Error("복원한 수가 다릅니다"); } }, (data.ships || []).length || 1);
  }
  const wipe = () => tx(ALL, (o) => { for (const s of ALL) o(s).clear(); }, 0);
  const backedUp = () => tx([], async (o) => { const v = (await req(o("meta").get("state"))) || { id: "state" }; o("meta").put({ ...v, changes: 0, backupAt: now() }); });
  const ui = () => { try { return JSON.parse(localStorage.getItem(UI)) || {}; } catch { return {}; } }, setUI = (x) => { try { localStorage.setItem(UI, JSON.stringify({ ...ui(), ...x })); } catch {} };
  return { NAME, DBV, UI, open, all, get, keep, put, del, saveShip, patchMany, saveBatch, trash, purge, historyOf, dump, replace, wipe, backedUp, ui, setUI, onChange: (f) => chan && (chan.onmessage = f), close: () => { db?.close(); db = null; } };
})();
