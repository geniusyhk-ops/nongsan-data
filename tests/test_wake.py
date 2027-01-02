"""깨우는 서버(ops/wake_server.py) 시험. API와 저장소는 부르지 않는다."""
import datetime, http.server, os, sys, threading, unittest, urllib.request
from pathlib import Path
from unittest import mock
sys.path.insert(0, str(Path(__file__).resolve().parent))
import tmp_storage
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "ops"))
import origin_store as st, wake_server as w

at = lambda s: datetime.datetime.fromisoformat(s).replace(tzinfo=st.KST)
class Wake(unittest.TestCase):
    def test_when_to_collect(self):
        T = "2026-12-29T"          # 화요일
        for now, pub, tried, want in ((T + "06:34", None, None, False), (T + "06:35", None, None, True), (T + "11:41", None, None, False), (T + "14:10", None, None, True), ("2026-12-27T08:00", None, None, False),
                                      (T + "08:00", T + "07:40", None, False), (T + "08:00", T + "07:32", None, True), (T + "08:00", None, T + "07:55", False), (T + "08:00", None, T + "07:50", True), (T + "06:40", "2026-12-28T11:00", None, True)):
            self.assertEqual(w.due(at(now), pub and at(pub), tried and at(tried)), want, (now, pub, tried))
    def go(self, now, pub, code=0, **k):
        w.tried, w.looked, w.last = None, None, ""
        with mock.patch.object(st, "now", lambda: at(now)), mock.patch.object(w.live, "read", return_value=pub and {"at": pub}, **k) as r, mock.patch.object(w.subprocess, "run") as run, mock.patch.dict(os.environ, DATA_URL="https://x/"): run.return_value.returncode = code; w.work(); return r.call_count, run.call_count
    def test_runs_once_and_rests_when_someone_else_just_published(self):
        self.assertEqual(self.go("2026-12-29T08:00", "2026-12-29T07:00"), (1, 1)); self.assertIn("코드 0", w.last); self.assertEqual(self.go("2026-12-29T08:00", "2026-12-29T07:50"), (1, 0)); self.assertEqual(self.go("2026-12-29T03:00", None), (0, 0))
        with w.busy: self.assertEqual(self.go("2026-12-29T08:00", None), (0, 0))
    def test_error_text_has_no_address(self):
        self.go("2026-12-29T08:00", None, side_effect=OSError("https://secret")); self.assertIn("OSError", w.last); self.assertNotIn("secret", w.last); self.assertFalse(w.busy.locked())
    def test_only_wake_starts_work(self):
        s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), w.Page); threading.Thread(target=s.serve_forever, daemon=True).start(); done = threading.Event()
        with mock.patch.object(w, "work", done.set):
            get = lambda p: urllib.request.urlopen(f"http://127.0.0.1:{s.server_port}{p}").status
            self.assertEqual(get("/"), 200); self.assertFalse(done.wait(.3)); self.assertEqual(get("/wake"), 200); self.assertTrue(done.wait(3))
        s.shutdown(); s.server_close()
    def test_cannot_be_used_to_hammer_storage_or_hold_connections(self):
        self.go("2026-12-29T08:00", "2026-12-29T07:50")
        with mock.patch.object(st, "now", lambda: at("2026-12-29T08:00:30")), mock.patch.object(w.live, "read") as r: w.work(); self.assertEqual(r.call_count, 0)
        self.assertLessEqual(w.Page.timeout, 15); self.assertNotIn("Python", w.Page.sys_version)
    def test_codes_that_look_like_paths_are_refused(self):
        body = lambda cd: '{"response":{"header":{"resultCode":"0"},"body":{"totalCount":1,"items":{"item":[{"gds_mclsf_cd":"%s","corp_nm":"a/b"}]}}}}' % cd
        self.assertEqual(st.parse_body(body("04"))[0], 1)
        for bad in ("../../x", "a/b", "a\\\\b"): self.assertRaises(st.ApiError, st.parse_body, body(bad))

if __name__ == "__main__": unittest.main()
