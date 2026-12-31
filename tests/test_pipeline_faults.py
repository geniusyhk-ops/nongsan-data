"""자료 처리의 고장 시험(8단계). 임시 저장소와 임시 공개 폴더에서 지어낸 거래로만 돌리고 API는 부르지 않는다.
원본 → build_public → home.json → ops.check_public 까지 이어서 본다. 수집기 자체의 재시도·격리·정정 이력은 test_origin.py가 본다."""
import json, sys, tempfile, unittest
from pathlib import Path
from unittest import mock
sys.path.insert(0, str(Path(__file__).resolve().parent))
from tmp_storage import TMP
import origin_store as st, normalize_origin as no, cancel_links as cl, build_public as bp, build_home as bh, collect_origin as co, ops, daily_origin
from test_origin import row, MK

DAYS = [f"2023-05-{d:02d}" for d in range(1, 11)]
CORPS = (("11000101", "서울청과㈜"), ("11000102", "중앙청과㈜"))

class Faults(unittest.TestCase):
    def put(self, d, rows, bad=(), closed=False):
        rows = [{**r, "trd_clcln_ymd": d} for r in rows]; at = d + "T23:00:00+09:00"; m = {"date": d, "source": "origin", "schema": 1, "markets": {c: {"state": "empty", "checked_at": at} for c in st.MARKETS}}
        if rows: b = st.encode(rows); st.write_bytes(st.raw_path("origin", d, MK), b); m["markets"][MK] = {"state": "ok", "rows": len(rows), "sha256": st.sha(b), "checked_at": at}
        else: st.raw_path("origin", d, MK).unlink(missing_ok=True)
        for c in bad: m["markets"][c] = {"state": "api_error", "checked_at": at}
        st.write_json(st.manifest_path("origin", d), m)
    def rows(self, price=40000, corps=CORPS, n=30): return [row(i, corp_cd=c, corp_nm=k, spm_no=f"{c[-1]}{i:03d}", scsbd_prc=str(price)) for c, k in corps for i in range(1, n + 1)]
    def setUp(self):
        t = tempfile.TemporaryDirectory(); self.addCleanup(t.cleanup); self.out = Path(t.name) / "공개"; old = sorted((st.ROOT / "metadata" / "origin").glob("*.json"))
        for p in old: p.unlink()
        for k, v in (("OUT", self.out), ("SINCE", DAYS[0]), ("ALSO", ())): m = mock.patch.object(bp, k, v); m.start(); self.addCleanup(m.stop)
        for d in DAYS:
            for p in (cl.path(d), no.norm_path(d), st.raw_path("origin", d, MK)): p.unlink(missing_ok=True)
        for i, d in enumerate(DAYS[:8]): self.put(d, self.rows(40000 + i * 1000))
    def tearDown(self):
        for p in (st.ROOT / "metadata" / "origin").glob("2023-05-*.json"): p.unlink()
    def make(self, *a): self.assertEqual(bp.main(list(a)), 0); return st.read_json(self.out / "index.json"), st.read_json(self.out / "home.json")
    def files(self): return {p.relative_to(self.out).as_posix(): p.read_bytes() for p in self.out.rglob("*.json")}

    def test_normal_run_and_new_statistics(self):
        ix, h = self.make(); self.assertEqual(ops.check_public(self.out), []); v = h["items"]["08-04"]; self.assertEqual((h["day"], h["prev"], v["price"]), (DAYS[7], DAYS[6], 23500)); self.assertAlmostEqual(v["same"], 100 / 46, 2)
        t = v["trend"]; self.assertEqual((t["run"], t["runopen"], t["peak"]["hit"], t["peak"]["days"], t["avg"]["n"]), (7, True, "high", 6, 7)); self.assertAlmostEqual(t["avg"]["pct"], 47 / 43 * 100 - 100, 2); self.assertEqual(t["volavg"]["pct"], 0)
        s = h["sum"]; self.assertEqual((s["amount"], s["trades"], s["markets"], s["up"], s["down"], s["none"], s["corps"]), (60 * 470000, 60, 1, 1, 0, 0, 2)); self.assertEqual(h["markets"][MK]["amount"], s["amount"])
    def test_timeout_becomes_a_retry_not_a_crash(self):
        with mock.patch.object(st.urllib.request, "urlopen", side_effect=TimeoutError()), self.assertRaises(st.ApiError) as e: st.http_page("origin", DAYS[0], MK, 1, 10)
        self.assertNotIn("TEST-KEY", str(e.exception))
    def test_failed_day_keeps_the_last_good_day_and_says_so(self):
        self.put(DAYS[8], [], bad=list(st.MARKETS)); ix, h = self.make(); self.assertEqual(h["day"], DAYS[7]); self.assertEqual(len(ix["days"][DAYS[8]]["missing"]), len(st.MARKETS)); self.assertNotIn(DAYS[8], ix["items"]["08-04"]["days"])
    def test_failed_work_never_rebuilds_public_files(self):
        self.make(); before = self.files()
        with mock.patch.object(co, "main", return_value=1), mock.patch.object(daily_origin.validate_origin, "main", return_value=0), mock.patch.object(daily_origin.compare_sources, "main"), mock.patch.object(daily_origin.backup, "folder", return_value=None), mock.patch.object(daily_origin.aggregate_origin, "build"): code, _ = daily_origin.work(["--days", "1"])
        self.assertEqual(code, 1); self.assertEqual(self.files(), before)
    def test_item_without_any_name_is_left_out(self):
        odd = lambda i, m, n: {**row(i, corp_cd="11000101", corp_nm="서울청과㈜", spm_no=f"9{i:03d}"), "gds_lclsf_cd": "28", "gds_mclsf_cd": m, "gds_mclsf_nm": n}
        self.put(DAYS[7], self.rows() + [odd(1, "03", ""), odd(2, "04", "새 품목")])
        for a in ((), ()): ix, h = self.make(*a); self.assertNotIn("28-03", ix["items"]); self.assertEqual(ix["items"]["28-04"]["name"], "새 품목"); self.assertNotIn("raw", ix["items"]["28-04"]); self.assertEqual(ops.check_public(self.out), [])
        self.assertFalse(list((self.out / "d" / "28-03").glob("*.json")))
    def test_missing_market_is_listed(self):
        self.put(DAYS[8], self.rows(), bad=["110008"]); ix, _ = self.make(); self.assertEqual(ix["days"][DAYS[8]]["missing"], ["110008"])
    def test_half_collected_day_waits(self):
        self.put(DAYS[8], self.rows()); m = st.manifest("origin", DAYS[8]); del m["markets"]["110008"]; st.write_json(st.manifest_path("origin", DAYS[8]), m); ix, h = self.make(); self.assertEqual((ix["waiting"], h["day"]), ([DAYS[8]], DAYS[7]))
    def test_missing_corp_is_listed_and_not_a_volume_drop(self):
        self.put(DAYS[8], self.rows(corps=CORPS[:1], n=60)); self.put(DAYS[7], self.rows(47000, n=60)); ix, h = self.make(); self.assertEqual(ix["days"][DAYS[8]]["absent"], {MK: ["중앙청과㈜"]}); v = h["items"]["08-04"]; self.assertEqual((v["vol"], v["both"]), (0, 1)); self.assertIn("한 곳 이하", v["skip"])
    def test_running_twice_changes_nothing(self): self.make(); a = self.files(); self.make(); self.assertEqual(self.files(), a); self.make("--all"); b = self.files(); self.assertEqual({k: v for k, v in b.items() if k.startswith("d/")}, {k: v for k, v in a.items() if k.startswith("d/")})
    def test_gap_day_stops_the_comparison(self):
        st.manifest_path("origin", DAYS[6]).unlink(); _, h = self.make(); x = h["items"]["08-04"]; self.assertTrue(x["price"] and x["amount"] and x["kg"] and x["trades"], "견줄 날이 없어도 오늘 값은 있다"); self.assertIsNone(x["same"]); self.assertEqual((h["day"], h["prev"], h["chain"]), (DAYS[7], None, [DAYS[7]])); v = h["items"]["08-04"]; self.assertEqual(v["skip"], "직전 거래일 자료 없음"); self.assertEqual((h["sum"]["up"], h["sum"]["none"], v["trend"]["run"]), (0, 1, 0)); self.assertNotIn("avg", v["trend"])
    def test_later_correction_changes_only_that_day(self):
        a, _ = self.make(); f = self.files(); self.put(DAYS[5], self.rows(50000)); b, h = self.make(); g = self.files(); self.assertEqual([k for k in f if k.startswith("d/") and f[k] != g[k]], [f"d/08-04/{DAYS[5]}.json"]); self.assertEqual([d for d in a["days"] if a["days"][d]["sig"] != b["days"][d]["sig"]], [DAYS[5]]); self.assertEqual(h["items"]["08-04"]["days"][-3], 25000)
    def test_cancelled_trade_is_not_counted_twice(self):
        self.put(DAYS[7], self.rows(47000) + [row(900, spm_no="1001", scsbd_prc="47000", qty="-10.000")]); _, h = self.make(); self.assertEqual((h["items"]["08-04"]["trades"], h["sum"]["amount"]), (59, 59 * 470000))
    def test_closed_day_is_not_zero_won(self):
        self.put(DAYS[8], []); ix, h = self.make(); self.assertEqual(len(ix["days"][DAYS[8]]["closed"]), len(st.MARKETS)); self.assertEqual((h["day"], h["prev"]), (DAYS[7], DAYS[6])); self.put(DAYS[9], self.rows(49000)); _, h = self.make(); self.assertEqual((h["day"], h["prev"]), (DAYS[9], DAYS[7]))
    def test_stop_while_building_is_detected_then_repaired(self):
        self.make(); self.put(DAYS[8], self.rows(48000)); at = st.now()
        with mock.patch.object(st, "now", lambda: at + bh.datetime.timedelta(minutes=5)):
            with mock.patch.object(bh, "build", side_effect=OSError("끊김")), self.assertRaises(OSError): bp.main([])
            self.assertIn("만든 때가 다름", ops.check_public(self.out)[0])
            _, h = self.make(); self.assertEqual((h["day"], ops.check_public(self.out)), (DAYS[8], []))
    def test_broken_old_file_is_found_and_rebuilt(self):
        self.make(); f = self.out / "d" / "08-04" / f"{DAYS[2]}.json"; good = f.read_bytes(); f.write_bytes(good[:50]); self.assertIn("깨진 파일", ops.check_public(self.out)[0]); self.make("--all"); self.assertEqual(f.read_bytes(), good)
    def test_backfilled_history_stays_out_of_public_files(self):
        with mock.patch.object(bp, "SINCE", DAYS[4]), mock.patch.object(bp, "ALSO", (DAYS[1],)): ix, _ = self.make()
        self.assertEqual(sorted(ix["days"]), [DAYS[1], *DAYS[4:8]])
if __name__ == "__main__": unittest.main()
