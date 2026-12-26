"""대조용 원천 꺼내기와 실시간 시험 수집. 실제 저장소도 통신도 쓰지 않는다. 값은 모두 지어낸 것이다."""
import gzip, http.client, json, os, sys, tempfile, threading, unittest
from pathlib import Path
from unittest import mock
sys.path.insert(0, str(Path(__file__).resolve().parent))
import tmp_storage
import origin_store as st, collect_realtime as rt, match_source as ms, serve

DAY, MK, CORP, ITEM = "2026-12-11", "110001", "11000102", "08-04"
def row(spm, seq, qty, price, **o):
    return {"trd_clcln_ymd": DAY, "whsl_mrkt_cd": MK, "corp_cd": CORP, "spm_no": spm, "auctn_seq": seq, "auctn_seq2": "1", "gds_lclsf_cd": "08", "gds_mclsf_cd": "04", "gds_sclsf_nm": "설향", "grd_nm": "특", "grd_cd": "11", "sz_nm": ".", "sz_cd": "100", "pkg_nm": "상자", "unit_nm": "kg", "unit_qty": "2.000", "qty": f"{qty}.000", "scsbd_prc": f"{price}.000", "trd_se": "경매", "plor_nm": "가도 나군", "spmt_se": "계통출하", **o}

class Local(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(); self.p = mock.patch.object(st, "ROOT", Path(self.tmp.name)); self.p.start(); ms._load.cache_clear()
    def tearDown(self): self.p.stop(); self.tmp.cleanup()
    def put(self, rows): st.write_bytes(st.raw_path("origin", DAY, MK), st.encode(rows))
    def test_no_raw_numbers(self):
        self.put([row("12345", "10", 8, 30000), row("12345", "20", 1, 20000), row("9", "10", 5, 100, corp_cd="11000101"), row("9", "20", 5, 100, gds_mclsf_cd="05"), row("9", "30", -2, 100)])
        r = ms.trades(DAY, MK, CORP, ITEM); self.assertEqual([r["state"], len(r["trades"]), r["first"]], ["ok", 2, False]); a, b = r["trades"]
        self.assertEqual(a["sheet"], b["sheet"]); self.assertNotEqual(a["id"], b["id"]); self.assertNotIn("12345", json.dumps(r)); self.assertEqual([a["wt"], a["qty"], a["price"], a["size"], a["first"]], [2, 8, 30000, "", None])
        self.assertEqual(ms.trades(DAY, MK, CORP, ITEM)["trades"][0]["id"], a["id"]); self.assertEqual(ms.trades("2026-12-12", MK, CORP, ITEM)["state"], "none"); self.assertEqual(ms.trades(DAY, MK, "11000103", ITEM)["state"], "partial")
    def test_same_key_twice_kept(self):
        self.put([row("1", "10", 8, 30000), row("1", "10", 8, 30000)]); t = ms.trades(DAY, MK, CORP, ITEM)["trades"]; self.assertEqual(len({x["id"] for x in t}), 2)
        rt.save(DAY, MK, CORP, ITEM, [row("1", "10", 8, 28000)], "20261211T040000"); self.assertEqual([x["first"] for x in ms.trades(DAY, MK, CORP, ITEM)["trades"]], [None, None], "어느 줄의 처음 값인지 모르면 붙이지 않는다")
    def test_first_price_survives_revision(self):
        self.put([row("1", "10", 8, 30000)]); a = [row("1", "10", 8, 28000)]
        self.assertTrue(rt.save(DAY, MK, CORP, ITEM, a, "20261211T040000")); self.assertFalse(rt.save(DAY, MK, CORP, ITEM, a, "20261211T050000")); self.assertTrue(rt.save(DAY, MK, CORP, ITEM, [row("1", "10", 8, 30000)], "20261212T040000"))
        self.assertEqual(len(rt.snapshots(DAY, MK, CORP, ITEM)), 2); self.assertEqual([ms.trades(DAY, MK, CORP, ITEM)["trades"][0][k] for k in ("first", "price")], [28000, 30000])
    def test_collect_budget_limit_and_partial(self):
        A = [row("1", str(i), 1, 100) for i in range(3)]
        self.assertEqual(rt.collect(DAY, MK, CORP, ITEM, lambda *a: (3, A)), (A, 1)); self.assertEqual(st.read_json(st.ROOT / "checkpoints/budget.json")[st.now().strftime("%Y-%m-%d")], {"realtime": 1})
        with self.assertRaises(st.Stop): rt.collect(DAY, MK, CORP, ITEM, lambda *a: (99, A), budget=2)
        with self.assertRaises(st.ApiError): rt.collect(DAY, MK, CORP, ITEM, lambda d, m, c, i, n: (5, A if n == 1 else []))
        with mock.patch.object(rt, "page", side_effect=st.RateLimited("HTTP 429")) as p, mock.patch.object(rt.collect, "__defaults__", (p, 20)): self.assertEqual(rt.main(["--day", DAY, "--day", "2026-12-12", "--corp", CORP, "--item", ITEM]), 1); self.assertEqual(p.call_count, 1, "429 뒤에는 다음 날짜도 부르지 않는다")
        with self.assertRaises(SystemExit): rt.main([x for i in range(15) for x in ("--day", DAY)] + ["--corp", CORP, "--item", ITEM])
    def test_server_only_for_this_page(self):
        self.put([row("1", "10", 8, 30000)]); s = serve.http.server.ThreadingHTTPServer(("127.0.0.1", 0), serve.H); threading.Thread(target=s.serve_forever, daemon=True).start()
        def get(path, **h):
            c = http.client.HTTPConnection("127.0.0.1", s.server_port); c.request("GET", path, headers={k.replace("_", "-"): v for k, v in h.items()}); r = c.getresponse(); b = r.read(); c.close(); return r.status, b
        try:
            q = f"/local/trades?day={DAY}&market={MK}&corp={CORP}&item={ITEM}"; code, b = get(q); self.assertEqual([code, len(json.loads(gzip.decompress(b))["trades"])], [200, 1])
            self.assertEqual(get(q, Host="evil.example")[0], 403); self.assertEqual(get(q, Sec_Fetch_Site="cross-site")[0], 403); self.assertEqual(get("/local/trades?day=../..&market=1&corp=2&item=3")[0], 400); self.assertEqual(get("/.git/config")[0], 404)
        finally: s.shutdown(); s.server_close()

class SharedBudget(unittest.TestCase):
    def test_other_collector_count_survives(self):
        import collect_origin as co, origin_store as st
        b = co.Budget("origin", 9, 99, 0); b.spend(); st.count_call("realtime"); b.spend(); d = st.read_json(b.path)[st.now().strftime("%Y-%m-%d")]
        self.assertEqual(d["realtime"], 1); self.assertGreaterEqual(d["origin"], 2)


if __name__ == "__main__": unittest.main()
