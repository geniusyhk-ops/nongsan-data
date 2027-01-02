"""컴퓨터 없이 도는 하루 작업(cloud.py)과 저장소 도구(r2.py)의 고장 시험. 이 컴퓨터 안의 가짜 저장소와 지어낸 거래만 쓰고 API는 부르지 않는다."""
import contextlib, datetime, io, json, os, shutil, sys, tempfile, unittest
from pathlib import Path
from unittest import mock
sys.path.insert(0, str(Path(__file__).resolve().parent))
from tmp_storage import TMP
import origin_store as st, build_public as bp, collect_origin as co, cloud, r2, daily_origin, build_site, build_sitemap, cancel_links as cl, normalize_origin as no
from fake_r2 import Fake
from test_origin import row, MK

NOW = datetime.datetime(2023, 5, 9, 3, 30, tzinfo=st.KST); DAYS = [f"2023-05-{d:02d}" for d in range(1, 9)]

class Signing(unittest.TestCase):
    """AWS 문서 'Signature Calculations for the Authorization Header'의 예제 값"""
    def sig(self, path, headers={}): e = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"; return r2.sign("GET", "https://examplebucket.s3.amazonaws.com/" + path, headers, e, "AKIAIOSFODNN7EXAMPLE", "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", "us-east-1", datetime.datetime(2013, 5, 24))["Authorization"].split("Signature=")[1]
    def test_published_examples(self):
        self.assertEqual(self.sig("test.txt", {"Range": "bytes=0-9"}), "f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41")
        self.assertEqual(self.sig("?lifecycle"), "fea454ca298b7da1c68078a5d1bdbfbbe0d65c699e0f91ac7a200a0136783543")
        self.assertEqual(self.sig("?max-keys=2&prefix=J"), "34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7")

class Cloud(unittest.TestCase):
    """실행마다 빈 폴더에서 시작한다. GitHub 실행기의 디스크가 끝나면 사라지는 것과 같다"""
    def setUp(self):
        self.f = Fake(page=7); self.addCleanup(self.f.close); self.src = {}; self.t = tempfile.TemporaryDirectory(); self.addCleanup(self.t.cleanup); self.now = NOW; self.bad = {}
        sale = Path(self.t.name) / "정산"; sale.mkdir(); (sale / "08-04.json").write_text('{"days":{}}', encoding="utf-8")
        def fetch(source, day, market, page, size, selectable=None):
            if e := self.bad.get((day, market)) or self.bad.get(market): raise e
            r = self.src.get(day, []) if market == MK else []; return len(r), [dict(x) for x in r]
        import retail; self.ask = mock.Mock(side_effect=st.ApiError("시험")); self.rows = {"rows": [{"id": "08-04-13"}] * 20}
        for x in (mock.patch.object(retail, "fetch", self.ask), mock.patch.object(retail, "build", lambda *a: (self.rows, {})), mock.patch.dict(os.environ, self.f.env()), mock.patch.object(st, "now", lambda: self.now), mock.patch.object(cloud, "SALE", sale), mock.patch.object(bp, "SINCE", DAYS[0]), mock.patch.object(bp, "ALSO", ()), mock.patch.object(r2.Bucket.__init__, "__defaults__", (None, None, None, 2, lambda s: None)),
                  mock.patch.object(co.run, "__defaults__", (fetch, lambda s: None)), mock.patch.object(co.shutil, "disk_usage", lambda p: mock.Mock(free=1e12)), mock.patch.object(daily_origin.compare_sources, "main"), mock.patch.object(daily_origin.backup, "folder", return_value=None)): x.start(); self.addCleanup(x.stop)
        for i, d in enumerate(DAYS): self.put(d, 40000 + 1000 * i)
        self.fresh(); self.day(["--from", DAYS[0], "--to", DAYS[-1]]); self.assertEqual(self.quiet(cloud.seed), 0)
        self.assertEqual(self.go(), 0); self.first = self.cur()
    def tearDown(self): st.FETCH = None; cl._seen.clear(); no.master.cache_clear()
    def quiet(self, f, *a):
        with contextlib.redirect_stdout(io.StringIO()) as o: r = f(*a)
        self.said = o.getvalue(); return r
    def put(self, d, price, n=30, **kw): self.src[d] = [row(i, corp_cd=c, corp_nm=k, spm_no=f"{c[-1]}{i:03d}", scsbd_prc=str(price), trd_clcln_ymd=d, **kw) for c, k in (("11000101", "서울청과㈜"), ("11000102", "중앙청과㈜")) for i in range(1, n + 1)]
    def fresh(self):
        cl._seen.clear(); no.master.cache_clear(); d = Path(tempfile.mkdtemp(dir=self.t.name)); (d / "저장소").mkdir(); self.out = d / "data"
        for m, k, v in ((st, "ROOT", d / "저장소"), (bp, "OUT", self.out)): p = mock.patch.object(m, k, v); p.start(); self.addCleanup(p.stop)
    def day(self, a): self.quiet(co.main, [*a, "--max-calls", "5000"])
    def go(self, *a): self.fresh(); return self.quiet(cloud.run, ["--days", "3", *a])
    def later(self, h=24): self.now += datetime.timedelta(hours=h)
    def obj(self, k): return json.loads(self.f.data[k])
    def cur(self): return self.obj("public/current.json")
    def home(self): return self.obj(f"public/releases/{self.cur()['release']}/home.json")
    def lock_free(self): self.assertNotIn("private/state/lock.json", self.f.data)

    def test_new_day_reaches_the_public_site_from_an_empty_disk(self):
        self.later(); self.put("2023-05-09", 50000); self.assertEqual(self.go(), 0); self.assertEqual((self.cur()["day"], self.cur()["prev"]), ("2023-05-09", self.first["release"])); self.assertEqual(self.home()["items"]["08-04"]["price"], 25000); self.assertEqual(cloud.health(self.f.url + "/public/"), ""); self.lock_free()
    def test_history_is_published_and_the_next_days_join_it(self):
        import build_history as bh; H = lambda: self.obj(f"public/releases/{self.cur()['release']}/index.json"); L = lambda ix: self.obj(f"public/h/08-04/2023.{ix['items']['08-04']['h']['2023']}.json")
        self.assertEqual(sorted(L(H())), [f"2023-05-{d:02d}" for d in range(1, 9)]); self.assertNotIn("old", H())
        self.fresh(); old = ["2022-05-08", "2022-05-09", "2022-05-10"]; [self.put(d, 30000 + 1000 * i) for i, d in enumerate(old)]; self.day(["--from", old[0], "--to", old[1]]); self.day(["--date", old[2], "--market", MK]); src = Path(self.t.name) / "지난"
        self.assertEqual(self.quiet(bh.main, src), 1, "다 받지 않은 날은 빼고 알린다"); self.assertIn(old[2], self.said); o = st.read_json(src / "o" / "days.json"); self.assertEqual((sorted(o["days"]), o["items"]["08-04"]["days"]), (old[:2], old[:2]))
        o["items"]["06-71"] = {"name": "플럼코트", "cat": "과실류", "days": [old[0]]}; st.write_json(src / "o" / "days.json", o); st.write_json(src / "h" / "06-71" / "2022.json", {old[0]: {MK: {"01": [10.0, 50000]}}})          # 요즘 거래가 없는 품목
        n = self.f.data[f"private/state/current.json"]; self.fresh(); self.assertEqual(self.quiet(cloud.history, src), 0, self.said); ix = H(); self.lock_free(); self.assertNotEqual(self.f.data["private/state/current.json"], n)
        x = self.obj(f"public/o/{ix['old']}/08-04/{old[1]}.json"); self.assertEqual((x["p"], sum(x["n"])), ([31000, 31000], 60)); self.assertNotIn(old[1], ix["days"], "날마다 받는 목록은 커지지 않는다"); self.assertEqual(self.obj(f"public/h/08-04/2022.{ix['items']['08-04']['h']['2022']}.json")[old[1]], {MK: {"13": [1200.0, 18600000]}}); self.assertEqual(len(L(ix)), 8)
        self.later(); self.put("2023-05-09", 50000); self.assertEqual(self.go(), 0); now = H(); self.assertEqual((now["old"], now["items"]["08-04"]["h"]["2022"]), (ix["old"], ix["items"]["08-04"]["h"]["2022"])); self.assertEqual(max(L(now)), "2023-05-09"); self.assertEqual(len(L(now)), 9)
        for x in (ix, now): self.assertEqual(list(x["past"]), ["06-71"]); self.assertEqual((x["past"]["06-71"]["name"], x["past"]["06-71"]["last"], "06-71" in x["items"]), ("플럼코트", old[0], False)); self.assertIn(f"public/h/06-71/2022.{x['past']['06-71']['h']['2022']}.json", self.f.data)
        for f in [k for k in self.f.data if k.startswith(("public/h/", "public/o/"))]: self.assertFalse([w for w in bp.FORBIDDEN if f'"{w}"' in self.f.data[f].decode()], f)
    def test_history_upload_failure_changes_nothing(self):
        import build_history as bh; self.fresh(); self.put("2022-05-08", 30000); self.day(["--date", "2022-05-08"]); src = Path(self.t.name) / "지난"; self.quiet(bh.main, src); self.f.fail = lambda m, k: 503 if m == "PUT" and k.startswith("public/o/") else None; self.fresh()
        with self.assertRaises(r2.StoreError): self.quiet(cloud.history, src)
        self.assertEqual(self.cur(), self.first); self.lock_free()
    def test_second_run_the_same_day_calls_nothing_and_publishes_nothing(self):
        n = len([k for k in self.f.data if k.startswith("public/")]); self.later(3)
        with mock.patch.object(co.run, "__defaults__", (mock.Mock(side_effect=AssertionError("부르면 안 됨")), None)): self.assertEqual(self.go(), 0)
        self.assertEqual(len([k for k in self.f.data if k.startswith("public/")]), n); self.assertEqual(self.cur()["release"], self.first["release"]); self.assertGreater(self.cur()["checked"], self.first["checked"])
    def test_correction_makes_a_new_version_and_keeps_the_old_one(self):
        self.later(); self.put(DAYS[6], 46500); self.put("2023-05-09", 50000); self.assertEqual(self.go(), 0); old = [k for k in self.f.data if f"/d/08-04/{DAYS[6]}." in k]; raw = [k for k in self.f.data if k.startswith(f"private/raw/origin/2023/05/07/{MK}.")]; self.assertEqual((len(old), len(raw)), (2, 2)); self.assertEqual(len([k for k in self.f.data if k.startswith("private/history/")]), 1); self.assertEqual(self.home()["items"]["08-04"]["days"][-3], 23250)
    def test_wrong_correction_is_quarantined_and_the_good_value_stays(self):
        self.later(); self.put(DAYS[7], 47000, n=3); self.put("2023-05-09", 50000); self.assertEqual(self.go(), 1); self.assertTrue([k for k in self.f.data if k.startswith("private/quarantine/")]); h = self.home(); self.assertEqual((h["day"], h["prev"], h["items"]["08-04"]["trades_before"]), ("2023-05-09", DAYS[7], 60))
    def test_api_down_keeps_the_last_good_version(self):
        self.later(); self.bad = {m: st.ApiError("HTTP 500") for m in st.MARKETS}
        with mock.patch.object(co, "call_page", side_effect=st.ApiError("HTTP 500")): self.assertNotEqual(self.go(), 0)
        self.assertEqual(self.cur(), self.first); self.lock_free(); self.bad = {}; self.put("2023-05-09", 50000); self.later(3); self.assertEqual(self.go(), 0); self.assertEqual(self.cur()["day"], "2023-05-09")
    def test_unreachable_source_gives_up_early_so_the_next_run_can_try(self):
        self.later(); self.put("2023-05-09", 50000); n = []
        def dead(source, day, market, *a): n.append(market); raise st.ApiError("URLError")
        with mock.patch.object(co.run, "__defaults__", (dead, lambda s: None)): self.assertEqual(self.go(), 3)
        self.assertEqual((len(set(n)), len(n)), (3, 12)); self.assertEqual(self.cur(), self.first); self.lock_free(); self.later(2); self.assertEqual(self.go(), 0); self.assertEqual(self.cur()["day"], "2023-05-09")
    def test_daily_limit_stops_and_the_next_run_continues(self):
        self.later(); self.put("2023-05-09", 50000); self.bad = {"310101": st.RateLimited("HTTP 429")}; self.assertEqual(self.go(), 3); self.assertEqual(self.cur()["release"], self.first["release"]); self.bad = {}; self.later(3); self.assertEqual(self.go(), 0); self.assertEqual(self.cur()["day"], "2023-05-09")
    def test_a_few_missing_markets_are_published_and_marked(self):
        self.later(); self.put("2023-05-09", 50000); self.bad = {"310101": st.ApiError("HTTP 500")}; self.assertEqual(self.go(), 1); ix = self.obj(f"public/releases/{self.cur()['release']}/index.json"); self.assertEqual((self.cur()["day"], ix["days"]["2023-05-09"]["missing"]), ("2023-05-09", ["310101"]))
        self.later(); self.put("2023-05-10", 51000); self.bad = {m: st.ApiError("HTTP 500") for m in list(st.MARKETS)[5:12]}; self.assertEqual(self.go(), 1); self.assertEqual(self.cur()["day"], "2023-05-09")
    def test_missed_days_are_filled_after_a_long_stop(self):
        for d in range(9, 21): self.put(f"2023-05-{d:02d}", 50000 + d)
        self.now = datetime.datetime(2023, 5, 21, 3, 30, tzinfo=st.KST); self.fresh(); self.assertEqual(self.quiet(cloud.run, []), 0); ix = self.obj(f"public/releases/{self.cur()['release']}/index.json"); self.assertEqual([d for d in (f"2023-05-{d:02d}" for d in range(9, 21)) if d not in ix["days"]], [])
    def test_public_upload_failure_leaves_the_pointer(self):
        self.later(); self.put("2023-05-09", 50000); n = []; self.f.fail = lambda m, k: 503 if m == "PUT" and k.startswith("public/d/") and (n.append(k) or len(n) > 0) else None; self.assertNotEqual(self.go(), 0); self.assertEqual(self.cur(), self.first); self.assertIn("공개", self.said + "공개"); self.f.fail = lambda m, k: None; self.later(3); self.assertEqual(self.go(), 0); self.assertEqual(self.cur()["day"], "2023-05-09")
    def test_state_upload_failure_keeps_the_old_state_and_recovers(self):
        old = self.obj("private/state/current.json"); self.later(); self.put("2023-05-09", 50000); self.put(DAYS[7], 47100); self.f.fail = lambda m, k: 503 if m == "PUT" and k.endswith(".tar.gz") else None; self.assertNotEqual(self.go(), 0); self.assertEqual(self.obj("private/state/current.json"), old); self.assertEqual(self.cur(), self.first)
        self.f.fail = lambda m, k: None; self.later(3); self.assertEqual(self.go(), 0); self.assertEqual(self.home()["items"]["08-04"]["days"][-2], 23550)
    def test_storage_down_fails_without_touching_anything(self):
        before = dict(self.f.data); self.f.fail = lambda m, k: 503
        with self.assertRaises(r2.StoreError): self.go()
        self.f.fail = lambda m, k: None; self.assertEqual(self.f.data, before)
    def test_storage_full_or_denied_is_not_retried_forever(self):
        self.f.fail = lambda m, k: 403; self.f.log.clear()
        with self.assertRaises(r2.StoreError) as e: self.go()
        self.assertEqual(len(self.f.log), 1); self.assertNotIn("TESTSECRET", str(e.exception)); self.assertNotIn("127.0.0.1", str(e.exception))
    def test_two_runs_at_once(self):
        self.later(); b = cloud.private(); me = cloud.lock(b); self.assertTrue(me); self.f.log.clear(); self.assertEqual(self.go(), 0); self.assertIn("진행 중", self.said); self.assertEqual(self.cur(), self.first); self.assertIn("private/state/lock.json", self.f.data); self.later(4); self.put("2023-05-09", 50000); self.assertEqual(self.go(), 0); self.lock_free()
    def test_broken_state_stops_instead_of_starting_empty(self):
        k = "private/" + self.obj("private/state/current.json")["key"]; self.f.data[k] = self.f.data[k][:-9]; self.later(); self.assertNotEqual(self.go(), 0); self.assertIn("깨짐", self.said); self.assertEqual(self.cur(), self.first); self.lock_free()
    def test_missing_raw_is_an_error_not_an_empty_day(self):
        for k in [k for k in self.f.data if k.startswith("private/raw/origin/2023/05/07/")]: del self.f.data[k]
        self.later(); self.put("2023-05-09", 50000); self.assertNotEqual(self.go(), 0); self.assertIn("원본이 없거나 깨짐", self.said); self.assertEqual(self.cur(), self.first)
    def test_unreadable_public_address_blocks_the_switch(self):
        self.later(); self.put("2023-05-09", 50000); real = self.f.fail; self.f.fail = lambda m, k: 404 if m == "GET" and k.startswith("public/releases/") and k.endswith("home.json") else real(m, k); self.assertNotEqual(self.go(), 0); self.assertIn("새 판을 공개하지 않음", self.said); self.assertEqual(self.cur(), self.first)
    def test_older_data_never_replaces_newer(self):
        self.f.data["public/current.json"] = json.dumps({**self.first, "release": "x", "day": "2023-06-01"}).encode(); self.later(); self.assertNotEqual(self.go(), 0); self.assertIn("오래된 자료", self.said); self.assertEqual(self.cur()["day"], "2023-06-01")
    def test_retail_prices_are_published_and_kept_when_the_source_fails(self):
        K = lambda: f"public/releases/{self.cur()['release']}/retail.json"; self.assertNotIn(K(), self.f.data, "처음부터 못 받으면 파일 없이 공개한다")
        self.later(); self.put("2023-05-09", 50000); self.ask.side_effect = None; self.assertEqual(self.go(), 0); self.assertEqual(self.obj(K()), self.rows)
        self.later(); self.put("2023-05-10", 51000); self.ask.side_effect = st.ApiError("시험"); self.assertEqual(self.go(), 0); self.assertEqual(self.cur()["day"], "2023-05-10"); self.assertEqual(self.obj(K()), self.rows); self.assertIn("앞선 값 유지", self.said)
    def test_rollback_and_releases(self):
        self.later(); self.put("2023-05-09", 50000); self.go(); new = self.cur()["release"]; b = cloud.public(); self.assertEqual(cloud.rollback(b), self.first["release"]); self.assertEqual((self.cur()["day"], self.cur()["rolled_back_from"]), (DAYS[7], new)); self.assertEqual(cloud.rollback(b, new), new); self.assertRaises(ValueError, cloud.rollback, b, "없는판")
    def test_old_versions_are_pruned_only_when_unused(self):
        with mock.patch.object(cloud, "KEEP_RELEASES", 2):
            for i in range(9, 13): self.later(); self.put(f"2023-05-{i:02d}", 50000 + i); self.put(DAYS[7], 47000 + i) if i < 11 else None; self.assertEqual(self.go(), 0)
        self.assertEqual(len(cloud.releases(cloud.public())), 2); ix = self.obj(f"public/releases/{self.cur()['release']}/index.json")
        for i, v in ix["items"].items():
            for d in v["days"]: self.assertIn(f"public/d/{i}/{d}.{ix['days'][d]['v']}.json", self.f.data)
        self.assertEqual(len([k for k in self.f.data if f"/d/08-04/{DAYS[7]}." in k]), 1); self.assertGreater(len([k for k in self.f.data if k.startswith(f"private/raw/origin/2023/05/08/{MK}.")]), 1)     # 비공개 원본은 지우지 않는다
    def test_replaced_history_is_deleted_only_when_no_release_needs_it(self):
        src = Path(self.t.name) / "지난"; O = lambda: {k.split("/")[2] for k in self.f.data if k.startswith("public/o/")}
        def history(price): st.write_json(src / "o" / "08-04" / "2022-05-08.json", {"p": [price]}); st.write_json(src / "o" / "days.json", {"items": {"08-04": {"name": "딸기", "cat": "과일과채류", "days": ["2022-05-08"]}}}); self.later(); self.fresh(); self.assertEqual(self.quiet(cloud.history, src), 0, self.said)
        with mock.patch.object(cloud, "KEEP_RELEASES", 2):
            history(1); a = O(); history(2); self.assertEqual(len(O()), 2, "앞 판으로 되돌릴 수 있는 동안은 두 벌"); self.put("2023-05-11", 50000)
            self.f.fail = lambda m, k: 503 if m == "DELETE" and k.startswith("public/o/") else None; self.go(); self.assertEqual(len(O()), 2)
            self.f.fail = lambda m, k: None; self.later(); self.put("2023-05-12", 50000); self.assertEqual(self.go(), 0)
        b = O(); self.assertEqual(len(b), 1); self.assertTrue(b.isdisjoint(a)); self.assertEqual(b, {self.obj(f"public/releases/{self.cur()['release']}/index.json")["old"]})
    def test_states_keep_the_last_of_each_day_and_the_first_of_each_month(self):
        with mock.patch.object(cloud, "KEEP_STATES", 2):
            for _ in range(7): self.later(12); self.go()
        L = sorted(k.split("/")[-1][:8] for k in self.f.data if k.startswith("private/state/") and k.endswith(".tar.gz")); self.assertEqual(L, ["20230509", "20230511", "20230512"]); self.assertIn("private/" + self.obj("private/state/current.json")["key"], self.f.data)
    def test_restore_brings_back_everything(self):
        d = Path(self.t.name) / "복구"; self.assertEqual(self.quiet(cloud.restore, d), 0); self.assertEqual(len(list((d / "raw").rglob("*.gz"))), len(DAYS)); self.assertEqual(json.loads((d / "화면자료/home.json").read_text(encoding="utf-8"))["day"], DAYS[7]); self.assertEqual(self.quiet(cloud.restore, d), 1)
        k = next(k for k in self.f.data if k.startswith("private/raw/")); self.f.data[k] = b"x"; self.assertRaises(r2.StoreError, self.quiet, cloud.restore, Path(self.t.name) / "복구2")
    def test_seed_never_overwrites_and_run_never_touches_a_working_folder(self):
        self.assertEqual(self.quiet(cloud.seed), 1); self.fresh(); st.write_json(st.ROOT / "metadata" / "origin" / "2023-05-01.json", {"markets": {}}); self.assertEqual(self.quiet(cloud.run, []), 2); self.assertIn("빈 폴더", self.said)
    def test_add_brings_only_missing_days(self):
        old = "2023-04-20"; src = Path(self.t.name) / "이 컴퓨터"; self.put(old, 39000); self.put(DAYS[0], 1)          # 이미 있는 날은 값이 달라도 바꾸지 않는다
        self.fresh(); self.day(["--from", old, "--to", old]); self.day(["--from", DAYS[0], "--to", DAYS[0]]); shutil.copytree(st.ROOT, src)
        before = {k for k in self.f.data if k.startswith("private/raw/")}; self.fresh(); self.assertEqual(self.quiet(cloud.add, src), 0); new = {k for k in self.f.data if k.startswith("private/raw/")} - before
        self.assertEqual([k.split("/")[3:6] for k in new], [old.split("-")]); self.lock_free(); self.assertEqual(self.go(), 0)
        d = Path(self.t.name) / "되살림"; self.assertEqual(self.quiet(cloud.restore, d), 0); self.assertEqual(len(list((d / "raw").rglob("*.gz"))), len(DAYS) + 1)
        self.fresh(); self.assertEqual(self.quiet(cloud.add, src), 0); self.assertIn("더할 날짜가 없습니다", self.said)
    def test_health_notices_a_stopped_service(self):
        u = self.f.url + "/public/"; self.assertEqual(cloud.health(u), ""); self.later(31); self.assertIn("갱신이 없음", cloud.health(u)); self.assertIn("읽지 못함", cloud.health("http://127.0.0.1:9/"))
    def test_nothing_private_in_the_public_bucket(self):
        text = b"".join(v for k, v in self.f.data.items() if k.startswith("public/")).decode(); [self.assertNotIn(f'"{k}"', text) for k in bp.FORBIDDEN]; self.assertFalse([k for k in self.f.data if k.startswith("public/") and not k.split("/")[1] in ("d", "s", "h", "releases", "current.json")])
        with self.assertRaises(Exception): __import__("urllib.request").request.urlopen(self.f.url + "/private/state/current.json")

class Site(unittest.TestCase):
    def test_build(self):
        with tempfile.TemporaryDirectory() as t:
            o = build_site.build("https://data.example.com/", "https://example.com/", Path(t) / "d"); page = (o / "index.html").read_text(encoding="utf-8"); self.assertNotIn("../", page); self.assertIn('const BASE = "https://data.example.com/"', (o / "precise/source.js").read_text(encoding="utf-8")); self.assertIn("connect-src 'self' https://data.example.com;", (o / "_headers").read_text(encoding="utf-8"))
            for r in __import__("re").findall(r'(?:src|href)="([\w/.-]+\.(?:js|css))"', page): self.assertTrue((o / r).is_file(), r)
            self.assertFalse([p for p in o.rglob("*") if "Pretendard" in p.name or p.suffix in (".py", ".cjs", ".json")]); self.assertRaises(ValueError, build_site.build, "http://data.example.com/", "x", t)
    def test_sitemap_skips_items_missing_from_the_list(self):
        v = {"trades": 600, "name": "딸기"}; lost = []; L = list(build_sitemap.urls("https://e.com/", {"items": {"08-04": {"vars": {"a": "설향"}}}}, {"corps": {}, "by": [], "items": {"08-04": v, "06-07": {**v, "name": "없는품목"}}}, lost)); self.assertEqual(lost, ["06-07 없는품목"]); self.assertTrue(any("08-04" in u for u in L)); self.assertFalse(any("06-07" in u for u in L))

if __name__ == "__main__": unittest.main()
