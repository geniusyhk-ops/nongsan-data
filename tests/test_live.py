"""당일 경매(live.py) 시험. 지어낸 거래만 쓰고 API와 저장소는 부르지 않는다."""
import datetime, sys, unittest
from pathlib import Path
from unittest import mock
sys.path.insert(0, str(Path(__file__).resolve().parent))
import tmp_storage
import origin_store as st, live

D = "2026-12-26"
def row(seq=1, price=20000, m="110001", **k): return {"whsl_mrkt_cd": m, "corp_cd": "11000101", "spm_no": "1", "auctn_seq": str(seq), "gds_lclsf_cd": "08", "gds_mclsf_cd": "04", "gds_sclsf_cd": "13", "gds_lclsf_nm": "과일과채류", "gds_mclsf_nm": "딸기", "gds_sclsf_nm": "설향", "unit_qty": "2.000", "unit_nm": "kg", "pkg_cd": "101", "qty": "10.000", "scsbd_prc": str(price), "trd_se": "경매", "scsbd_dt": f"{D} 02:00:00", "mdfcn_dt": f"{D} 02:20:00", **k}
KEY = ("110001", "11000101", "13", 2.0, "101")

class Live(unittest.TestCase):
    def test_resent_price_replaces_the_first_one(self):
        c, _, last = live.cells([row(price=220000), row(price=23000, mdfcn_dt=f"{D} 05:09:04", scsbd_dt=f"{D} 04:53:39")]); self.assertEqual(c["08-04"][KEY], [1, 10.0, 20.0, 230000.0]); self.assertEqual(last, {"110001": f"{D} 04:53"})
    def test_same_number_with_another_quantity_is_another_trade(self): self.assertEqual(live.cells([row(), row(qty="4.000")])[0]["08-04"][KEY][0], 2)
    def test_only_farm_auctions_with_weight(self): self.assertFalse(live.cells([row(trd_se="정가수의"), row(2, 0), row(3, unit_nm="개"), row(4, gds_lclsf_cd="61"), row(5, qty="0")])[0])
    def test_change_uses_matching_trades_only(self):
        got = {"110001": [row(1, 22000), row(2, 90000, gds_sclsf_cd="31", gds_sclsf_nm="금실")]}; r = live.make(D, got, "2026-12-25", {"08-04": {KEY: [20.0, 200000.0]}})["items"]["08-04"]["rows"]
        a, b = r; self.assertEqual(a[:7], ["110001", "13", 2, 1, 10, 20, 220000]); self.assertAlmostEqual(a[7] / a[8], 1.1); self.assertEqual((a[9], b[7:]), (20, [0, 0, 0]))
    def test_missing_or_shrunk_market_keeps_the_published_value(self):
        old = live.make(D, {"110001": [row(i) for i in range(10)], "210001": [row(1, m="210001")]}, "2026-12-25", {}); new = live.make(D, {"110001": [row(i, 30000) for i in range(3)]}, "2026-12-25", {}, old)
        self.assertEqual((new["kept"], new["markets"]), (["110001", "210001"], old["markets"])); self.assertEqual(new["items"], old["items"]); self.assertEqual(live.make("2026-12-27", {}, "2026-12-26", {}, old)["markets"], {})
    def test_nothing_private_is_published(self):
        t = str(live.make(D, {"110001": [row(77, spm_no="98765")]}, "2026-12-25", {})); [self.assertNotIn(x, t) for x in ("98765", "spm_no", "auctn", "11000101")]
    def test_yesterday_stays_until_it_is_confirmed(self):
        at = lambda h: datetime.datetime(2026, 12, 29, h, 7, tzinfo=st.KST); old = {"day": "2026-12-28"}; self.assertTrue(live.wait(at(3), old, "2026-12-26")); self.assertFalse(live.wait(at(3), old, "2026-12-28")); self.assertFalse(live.wait(at(6), old, "2026-12-26")); self.assertFalse(live.wait(at(3), None, "2026-12-28"))
    def test_extra_digits_are_dropped_and_counted(self):
        rows = [row(i, 11000 + i) for i in range(40)] + [row(90, 8008500), row(91, 60000)]; o = live.make(D, {"110001": rows, "210001": [row(1, 440000, m="210001"), row(2, 440000, m="210001", gds_sclsf_cd="77", unit_qty="1.000")]}, "2026-12-25", {}); self.assertEqual((o["dropped"], o["markets"]["110001"][0], o["markets"]["210001"][0]), (2, 41, 1))
    def test_variety_follows_the_same_rule_as_the_confirmed_data(self):
        c, n, _ = live.cells([row(1, gds_sclsf_cd="06", gds_sclsf_nm="장희", corp_gds_vrty_nm="설향(대야딸기)"), row(2, gds_sclsf_cd="99", gds_sclsf_nm="기타", corp_gds_vrty_nm="골드베리(딸기)")], {"08-04": {"13": "설향", "06": "장희"}})
        self.assertEqual(sorted(k[2] for k in c["08-04"]), ["13", "x1"]); self.assertEqual(n["08-04"][2], {"13": "설향", "x1": "골드베리"})
    def test_small_box_is_dear_not_wrong(self): self.assertEqual(live.typos({"1": [row(i, 1000, unit_qty="10.000") for i in range(40)] + [row(99, 1800, unit_qty="1.000")]})[1], 0)
    def test_daily_limit_stops_calling(self):
        n = []
        def fetch(d, m, p): n.append(m); raise st.RateLimited("HTTP 429")
        got, miss, calls = live.collect(D, fetch); self.assertEqual((got, len(miss), calls, len(n)), ({}, len(st.MARKETS), 1, 1))
    def test_pages_are_joined_and_a_bad_market_is_named(self):
        def fetch(d, m, p):
            if m == "210001": raise st.ApiError("HTTP 500")
            return (3, [row(p * 10 + i, m=m) for i in range(2 if p == 1 else 1)]) if m == "110001" else (0, [])
        got, miss, _ = live.collect(D, fetch, lambda s: None); self.assertEqual((len(got["110001"]), miss), (3, ["210001"]))
    def test_each_page_gets_its_own_retries(self):
        bad, waits = {(p, t) for p in (1, 2, 3) for t in range(3)}, []; seen = {}
        def fetch(d, m, p):
            if m != "110001": return 0, []
            t = seen[p] = seen.get(p, -1) + 1
            if (p, t) in bad: raise st.ApiError("TimeoutError")
            return 3, [row(p)]
        got, miss, calls = live.collect(D, fetch, waits.append); self.assertEqual((len(got["110001"]), miss, waits), (3, [], [5, 10, 20] * 3))
    def test_time_limit_keeps_what_was_received(self):
        t = iter([0] + [i * 600 for i in range(99)]); got, miss, calls = live.collect(D, lambda d, m, p: (1, [row(m=m)]), clock=lambda: next(t)); self.assertEqual((len(got), calls, len(miss)), (2, 2, len(st.MARKETS) - 2))
    def test_all_down_publishes_nothing(self):
        def fetch(d, m, p): raise st.ApiError("HTTP 500")
        with mock.patch.dict("os.environ", {"DATA_URL": "x"}), mock.patch.object(live, "read", lambda b, k: {"day": "2026-12-25", "release": "r"} if k == "current.json" else None), mock.patch.object(st, "now", lambda: datetime.datetime(2026, 12, 26, 7, tzinfo=st.KST)): self.assertEqual(live.run(None, fetch, lambda s: None), 1)

if __name__ == "__main__": unittest.main()
