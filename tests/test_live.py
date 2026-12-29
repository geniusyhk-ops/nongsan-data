"""당일 경매(live.py) 시험. 지어낸 거래만 쓰고 API와 저장소는 부르지 않는다."""
import datetime, io, json, sys, unittest, urllib.error
from pathlib import Path
from unittest import mock
sys.path.insert(0, str(Path(__file__).resolve().parent))
import tmp_storage
import origin_store as st, build_public as bp, live

D = "2026-12-26"
def row(seq=1, price=20000, m="110001", **k): return {"whsl_mrkt_cd": m, "corp_cd": "11000101", "spm_no": "1", "auctn_seq": str(seq), "gds_lclsf_cd": "08", "gds_mclsf_cd": "04", "gds_sclsf_cd": "13", "gds_lclsf_nm": "과일과채류", "gds_mclsf_nm": "딸기", "gds_sclsf_nm": "설향", "unit_qty": "2.000", "unit_nm": "kg", "pkg_cd": "101", "qty": "10.000", "scsbd_prc": str(price), "trd_se": "경매", "scsbd_dt": f"{D} 02:00:00", "mdfcn_dt": f"{D} 02:20:00", **k}
def make(rows, old=None, old_file=None, vars_={}):
    got = {}; [got.setdefault(r["whsl_mrkt_cd"], []).append(r) for r in rows]; return live.make(D, got, old, old_file, vars_)
at = lambda o, k, i=0, j=0: o["c"][k][j][o["c"][k][2][i] if o["c"][k][2] else 0]

class Live(unittest.TestCase):
    def test_resent_price_replaces_the_first_one(self):
        f, items, markets, _, _ = make([row(price=220000), row(price=23000, mdfcn_dt=f"{D} 05:09:04", scsbd_dt=f"{D} 04:53:39")]); o = f["08-04"]
        self.assertEqual((o["p"], o["n"], o["q"], items["08-04"][2]), ([23000], [1], [10], [230000, 1, 20.0, 11500.0])); self.assertEqual(markets, {"110001": [1, f"{D} 04:53"]})
    def test_same_number_with_another_quantity_is_another_trade(self): self.assertEqual(make([row(), row(qty="4.000")])[0]["08-04"]["n"], [2])
    def test_only_farm_auctions(self): self.assertEqual(make([row(trd_se="정가수의"), row(2, 0), row(4, gds_lclsf_cd="61"), row(5, qty="0")])[:3], ({}, {}, {}))
    def test_day_file_has_the_confirmed_format_without_grade_and_size(self):
        o = make([row(plor_cd="1", plor_nm="경상남도 진주시", pkg_nm="상자", corp_nm="서울청과")])[0]["08-04"]; self.assertEqual(sorted(o["c"]), sorted(bp.COLS)); self.assertEqual([at(o, k) for k in ("market", "corp", "variety", "grade", "size", "uq", "sido", "gu", "trade")], ["110001", "11000101", "13", "", "", 2, "경상남도", "진주시", "경매"]); self.assertEqual(at(o, "corp", 0, 1), "서울청과")
    def test_missing_or_shrunk_market_keeps_the_published_value(self):
        f, items, markets, *_ = make([row(i, 20000 + i % 3, qty="3.000") for i in range(10)] + [row(1, m="210001")]); old = {"day": D, "markets": markets, "items": items}
        g, items2, markets2, kept, _ = make([row(i, 30000) for i in range(3)], old, f.get); self.assertEqual((kept, markets2, g, items2), (["110001", "210001"], markets, f, items))
        g, _, markets2, kept, _ = make([row(i, 30000) for i in range(9)], old, f.get); self.assertEqual((kept, sorted(g["08-04"]["p"]), markets2["110001"][0]), (["210001"], [20000, 30000], 9)); self.assertEqual(make([], {**old, "day": "2026-12-25"}, f.get)[2], {})
    def test_nothing_private_is_published(self):
        t = json.dumps(make([row(77, spm_no="98765", corp_gds_vrty_nm="홍길동농장")])[:3], ensure_ascii=False); [self.assertNotIn(x, t) for x in ("98765", "홍길동", *bp.FORBIDDEN)]
    def test_extra_digits_are_dropped_and_counted(self):
        r = make([row(i, 11000 + i) for i in range(40)] + [row(90, 8008500), row(91, 60000)] + [row(1, 440000, m="210001"), row(2, 440000, m="210001", gds_sclsf_cd="77", unit_qty="1.000")]); self.assertEqual((r[4], r[2]["110001"][0], r[2]["210001"][0]), (2, 41, 1))
    def test_variety_follows_the_same_rule_as_the_confirmed_data(self):
        f, items, *_ = make([row(1, gds_sclsf_cd="06", gds_sclsf_nm="장희", corp_gds_vrty_nm="설향(대야딸기)"), row(2, gds_sclsf_cd="99", gds_sclsf_nm="기타", corp_gds_vrty_nm="골드베리(딸기)")], vars_={"08-04": {"13": "설향", "06": "장희"}}); self.assertEqual(items["08-04"][3], {"13": "설향", "x1": "골드베리"})
    def home(self, early):
        """확정된 앞 날(특·하 등급이 섞임)과 오늘: 같은 상자끼리 10% 오르고 물량은 절반"""
        P = "2026-12-25"; x = [{**live.normal(row(i, 20000, corp_cd=c, m=c[:6]), {}), "grade": g, "grade_name": g} for c in ("11000101", "21000101") for i in range(60) for g in ("특", "하")]; base = bp.dump(bp.pack(x)); got = []
        files, items, *_ = make([row(i, 22000, corp_cd=c, m=c[:6]) for c in ("11000101", "21000101") for i in range(60)])
        ix = {"built": "b", "days": {P: {"v": "ab"}}, "items": {"08-04": {"name": "딸기", "cat": "과일과채류", "days": {P: []}}, "61-01": {"name": "광어", "cat": "활 해면어류", "days": {P: []}}}}
        was = {"day": P, "items": {"08-04": {}, "61-01": {"name": "광어", "group": "sea", "amount": 5}}, "corps": {"11000101": ["옛 이름", "110001", P]}, "areas": [], "board": {"trades": 240, "groups": [{"key": "sea", "amount": 5, "chg": {"amount": 1.0}}]}}
        return live.home(D, D + "T09:00", files, items, ix, was, lambda k: got.append(k) or base, early), got
    def test_home_is_todays_and_compares_without_grade(self):
        h, got = self.home(False); v = h["items"]["08-04"]; self.assertEqual((h["day"], h["prev"], got), (D, "2026-12-25", ["d/08-04/2026-12-25.ab.json"])); self.assertEqual((v["same"], v["cover"], v["skip"], v["vol"]), (10.0, 1.0, None, -50.0))
        self.assertEqual((h["board"]["trades"], h["board"]["items"], h["board"]["up"], h["board"]["chg"]["kg"]), (120, 1, 1, -50.0))
        self.assertEqual((h["items"]["61-01"]["day"], bool(h["items"]["61-01"]["skip"])), ("2026-12-25", True)); self.assertEqual(next(g for g in h["board"]["groups"] if g["key"] == "sea")["day"], "2026-12-25"); self.assertNotIn("11000101", h["corps"])
    def test_volume_change_waits_until_the_day_is_nearly_complete(self):
        h, _ = self.home(True); self.assertEqual((h["board"]["chg"]["amount"], h["items"]["08-04"]["vol"], h["items"]["08-04"]["amt"], h["sum"]["vol"]), (None,) * 4); self.assertEqual((h["items"]["08-04"]["same"], h["board"]["up"]), (10.0, 1)); self.assertEqual(next(g for g in h["board"]["groups"] if g["key"] == "sea")["chg"], {"amount": 1.0})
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
    def go(self, hour, minute, rows, cur="2026-12-25", old=None):
        """run을 돌려 (끝난 코드, 받은 횟수, 만든 파일). API와 저장소는 흉내 낸다"""
        import tempfile
        files = {"current.json": {"day": cur, "release": "r"}, "releases/r/index.json": {"built": "b", "days": {"2026-12-25": {"baseline_days": 10}}, "items": {}}, "releases/r/home.json": {"day": "2026-12-25", "items": {}, "corps": {}, "areas": [], "board": {"trades": 300, "groups": [{"key": "sea"}]}}}; n, puts = [], {}
        class Bucket:
            def __init__(self, name): pass
            def put(self, k, v, *a): puts[k] = json.loads(v)
        def fetch(d, m, p): n.append(m); return (len(rows), rows) if m == "110001" else (0, [])
        import r2
        with mock.patch.dict("os.environ", {"DATA_URL": "x", "R2_PUBLIC_BUCKET": "b"}), mock.patch.object(r2, "Bucket", Bucket), mock.patch.object(live, "read", lambda b, k: old if k.startswith("live/now") else files[k]), mock.patch.object(st, "now", lambda: datetime.datetime(2026, 12, 26, hour, minute, tzinfo=st.KST)): return live.run(None, fetch, lambda s: None), len(n), puts
    def test_today_replaces_yesterday_only_when_enough_has_arrived(self):
        many = [row(i) for i in range(120)]; self.assertEqual(self.go(5, 7, many), (0, 0, {}), "새벽에는 온전한 앞 거래일을 둔다"); self.assertEqual(self.go(9, 7, many, cur=D), (0, 0, {}), "확정됐으면 부르지 않는다"); self.assertEqual(self.go(7, 7, many[:50])[2], {}, "직전 거래일의 3분의 1이 안 되면 바꾸지 않는다"); self.assertEqual(self.go(7, 7, [])[2], {})
        code, _, puts = self.go(7, 7, many); self.assertEqual((code, list(puts)), (0, ["live/d/08-04.json", "live/now.json"]), "품목 파일을 먼저 올린다"); o = puts["live/now.json"]; self.assertEqual((o["day"], o["state"]["live"]["early"], o["home"]["day"], o["home"]["board"]["trades"]), (D, True, D, 120)); self.assertFalse(self.go(11, 7, many)[2]["live/now.json"]["state"]["live"]["early"])
    def test_all_down_publishes_nothing(self):
        def fetch(d, m, p): raise st.ApiError("HTTP 500")
        with mock.patch.dict("os.environ", {"DATA_URL": "x"}), mock.patch.object(live, "read", lambda b, k: {"day": "2026-12-25", "release": "r"} if k == "current.json" else None), mock.patch.object(st, "now", lambda: datetime.datetime(2026, 12, 26, 7, tzinfo=st.KST)): self.assertEqual(live.run(None, fetch, lambda s: None), 1)

    def test_refusal_says_why_without_the_key(self):
        def deny(*a, **k): raise urllib.error.HTTPError("http://x?serviceKey=TEST-KEY", 403, "m", {}, io.BytesIO(b'{"errMsg": "SERVICE_KEY_IS_NOT_REGISTERED_ERROR", "k": "TEST-KEY"}'))
        with mock.patch.object(live.urllib.request, "urlopen", deny), self.assertRaises(st.Fatal) as c: live.page(D, "110001", 1)
        self.assertEqual(str(c.exception), "HTTP 403 SERVICE_KEY_IS_NOT_REGISTERED_ERROR")
        with mock.patch.dict("os.environ", {"DATAGO_KEY": " TEST-KEY\n"}): self.assertEqual(st.key(), "TEST-KEY")

    def test_pasted_line_breaks_are_dropped(self):
        import r2
        with mock.patch.dict("os.environ", {"R2_ENDPOINT": "https://x.example.com/\n", "R2_ACCESS_KEY_ID": "id\r\n", "R2_SECRET_ACCESS_KEY": " sec\n"}): b = r2.Bucket("n")
        self.assertEqual((b.endpoint, b.key, b.secret), ("https://x.example.com", "id", "sec"))

if __name__ == "__main__": unittest.main()
