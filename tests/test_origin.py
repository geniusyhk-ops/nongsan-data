"""모의 응답으로 하는 자동 시험. 실제 API를 부르지 않는다.  실행: python -X utf8 -m unittest discover -s tests"""
import json, os, shutil, sys, tempfile, unittest
from decimal import Decimal as D
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
from tmp_storage import TMP
ROOT = Path(__file__).resolve().parent.parent
import origin_store as st, collect_origin as co, normalize_origin as no, aggregate_origin as ag, price_position as pp
import cancel_links as cl, quality as ql
import csv
import collect, build_catalog as bc, reconcile_sources as rs, guard, backup, build_public as bp, daily_origin, build_home as bh, ops, subprocess, datetime

DAY, MK = "2020-01-02", "110001"
def row(i=1, **k):
    r = {"trd_clcln_ymd": DAY, "whsl_mrkt_cd": MK, "whsl_mrkt_nm": "서울가락", "corp_cd": "11000101", "corp_nm": "서울청과㈜", "spm_no": "0007", "auctn_seq": str(i),
         "auctn_seq2": "-", "gds_lclsf_cd": "08", "gds_mclsf_cd": "04", "gds_sclsf_cd": "13", "gds_mclsf_nm": "딸기", "gds_sclsf_nm": "설향",
         "corp_gds_cd": None, "corp_gds_item_nm": None, "corp_gds_vrty_nm": '설향 "특", 큰것\n둘째줄', "plor_cd": "517000", "plor_nm": "전남광주통합특별시 담양군    ",
         "grd_cd": "11", "grd_nm": "특", "sz_cd": "100", "sz_nm": ".", "pkg_cd": "101", "pkg_nm": "상자", "unit_cd": "12", "unit_nm": "kg", "unit_qty": "2.000",
         "qty": "10.000", "scsbd_prc": "40000.000", "totprc": "400000.000", "unit_tot_qty": "20.000", "trd_se": "경매", "spmt_se": "개별", "scsbd_dt": None, "mdfcn_dt": "2020-01-03 01:00:00"}
    r.update(k)
    if "totprc" not in k: r["totprc"] = str(D(r["qty"]) * D(r["scsbd_prc"]))
    if "unit_tot_qty" not in k: r["unit_tot_qty"] = str(D(r["qty"]) * D(r["unit_qty"]))
    return r

for kind, codes in {"goods": {"08|04|13": ["과일과채류", "딸기", "설향"], "08|04|14": ["과일과채류", "딸기", "설"], "61|31|00": ["활", "멸치", "멸치"], "71|31|00": ["신선", "멸치", "멸치"]},
                    "corps": {"11000101": ["서울청과㈜"], "11000102": ["중앙청과㈜"]}, "wholesaleMarkets": {MK: ["서울가락"]},
                    "grades": {"11": ["특"], "7A": ["특"], "12": ["특대"]}, "sizes": {}, "packagings": {}, "units": {},
                    "placeOrigins": {"517000": ["전남광주통합특별시 담양군"], "219800": ["강원특별자치도 고성군"], "638000": ["경상남도 고성군"], "464000": ["경기도 광주시"]}}.items():
    st.write_json(no.master_path(kind), {"codes": {k: {"n": v} for k, v in codes.items()}})

def pages(*replies):
    """차례대로 돌려주는 가짜 API. 예외를 넣으면 그 예외를 낸다"""
    it = iter(replies); calls = []
    def fetch(source, day, market, page, size):
        calls.append((day, market, page)); r = next(it)
        if isinstance(r, Exception): raise r
        return r
    fetch.calls = calls
    return fetch
def budget(calls=99): return co.Budget("origin", calls, 60, 0)
def go(fetch, tasks=((DAY, MK),), b=None): return co.run(list(tasks), "origin", b or budget(), fetch=fetch, sleep=lambda s: None)
def rec(day=DAY, mk=MK): return st.manifest("origin", day)["markets"].get(mk, {})


class Collector(unittest.TestCase):
    def setUp(self):
        for p in (st.manifest_path("origin", DAY), st.raw_path("origin", DAY, MK), st.ROOT / "checkpoints" / "budget.json"): p.unlink(missing_ok=True)

    def test_all_pages_and_lossless(self):
        rows = [row(1), row(2, spm_no="0008"), row(3)]
        self.assertEqual(go(pages((3, rows[:2]), (3, rows[2:]))), 0)
        self.assertEqual(st.read_raw("origin", DAY, MK), rows)             # 앞자리 0, 따옴표, 줄바꿈, null, 뒤 공백까지 그대로
        self.assertEqual((rec()["state"], rec()["rows"]), ("ok", 3))

    def test_new_timestamp_or_order_is_not_a_correction(self):
        go(pages((2, [row(1), row(2)]))); p = st.raw_path("origin", DAY, MK); rows = [row(2, mdfcn_dt="2020-01-09 01:00:00"), row(1)]
        p.write_bytes(st.gzip.compress(st.gzip.decompress(p.read_bytes()), 1, mtime=0)); m = st.manifest("origin", DAY); m["markets"][MK]["sha256"] = st.sha(p.read_bytes()); st.write_json(st.manifest_path("origin", DAY), m)          # 다른 컴퓨터가 압축한 파일
        was, v = p.read_bytes(), rec(); go(pages((2, rows))); self.assertEqual((p.read_bytes(), rec()["sha256"], rec()["attempts"]), (was, v["sha256"], 2)); self.assertNotIn("changes", rec())
        go(pages((2, [rows[0], row(1, qty="9.000")]))); self.assertEqual(len(rec()["changes"]), 1); self.assertNotEqual(p.read_bytes(), was)          # 거래가 하나라도 바뀌면 저장한다
    def test_rerun_does_not_grow(self):
        for _ in range(3): go(pages((2, [row(1), row(2)])))
        self.assertEqual(len(st.read_raw("origin", DAY, MK)), 2); self.assertNotIn("changes", rec())

    def test_total_changes_midway_restarts(self):
        f = pages((3, [row(1), row(2)]), (4, [row(3)]), (2, [row(1), row(2)]))
        self.assertEqual(go(f), 0); self.assertEqual(rec()["rows"], 2)

    def test_short_or_overlapping_pages_never_replace_good_file(self):
        go(pages((2, [row(1), row(2)]))); before = st.raw_path("origin", DAY, MK).read_bytes()
        self.assertEqual(go(pages((3, [row(1)]), (3, []), (3, [row(1)]), (3, []))), 1)          # 행 부족
        self.assertEqual(rec()["state"], "api_error")
        self.assertEqual(go(pages((4, [row(1), row(2)]), (4, [row(2), row(3)]), (4, [row(1), row(2)]), (4, []))), 1)   # 쪽 겹침
        self.assertEqual(st.raw_path("origin", DAY, MK).read_bytes(), before)

    def test_empty_or_shrunk_reply_keeps_old(self):
        go(pages((3, [row(1), row(2), row(3)])))
        for reply in ((0, []), (1, [row(1)])):
            self.assertEqual(go(pages(reply)), 1); self.assertEqual(rec()["state"], "suspect"); self.assertEqual(len(st.read_raw("origin", DAY, MK)), 3)

    def test_correction_keeps_old_version(self):
        go(pages((2, [row(1), row(2)]))); go(pages((2, [row(1), row(2, qty="9.000")])))
        self.assertEqual((rec()["changes"][0]["removed"], rec()["changes"][0]["added"]), (1, 1))
        f = next((st.ROOT / "history" / "origin" / DAY).glob("*.gz"))
        import gzip
        diff = [json.loads(x) for x in gzip.open(f, "rt", encoding="utf-8")]
        self.assertEqual([(d["op"], d["row"]["qty"]) for d in diff], [("-", "10.000"), ("+", "9.000")])

    def test_empty_market_is_not_called_holiday(self):
        go(pages((0, []))); self.assertEqual(rec()["state"], "empty"); self.assertIn("미확인", st.STATES["empty"])

    def test_retry_is_limited(self):
        f = pages(*[st.ApiError("x")] * 9); self.assertEqual(go(f), 1); self.assertEqual(len(f.calls), 4)

    def test_rate_limit_stops_at_once_then_resumes(self):
        tasks = [(DAY, MK), (DAY, "110008"), (DAY, "210001")]
        f = pages((1, [row(1)]), st.RateLimited("한도"))
        self.assertEqual(go(f, tasks), 3); self.assertEqual(len(f.calls), 2)
        left = st.read_json(st.ROOT / "checkpoints" / "origin_last_run.json"); self.assertEqual(left["remaining"], 2)
        a = mock.Mock(retry_failed=False, recent=None, start=None, date=[DAY], market=[t[1] for t in tasks], force=False, recheck=False, source="origin")
        self.assertEqual(co.plan(a), tasks[1:])                       # 받은 시장은 건너뛴다

    def test_call_budget(self):
        self.assertEqual(go(pages((1, [row(1)]), (0, [])), [(DAY, MK), (DAY, "110008")], budget(1)), 3)

    def test_unsettled_day_is_fetched_again(self):
        self.assertFalse(st.settled("2026-12-23", "2026-12-25T01:00:00")); self.assertTrue(st.settled("2026-12-10", "2026-12-25T01:00:00"))

    def test_error_bodies(self):
        x = "<OpenAPI_ServiceResponse><cmmMsgHeader><returnReasonCode>%s</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>"
        for text, err in ((x % 22, st.RateLimited), (x % 23, st.ApiError), (x % 30, st.Fatal), ("<html>", st.ApiError), ("{잘린", st.ApiError), ("", st.ApiError),
                          ('{"response":{"header":{"resultCode":"00"},"body":{}}}', st.ApiError)):
            with self.assertRaises(err): st.parse_body(text)
        ok = '{"response":{"header":{"resultCode":"0"},"body":{"totalCount":1,"items":{"item":{"a":1.10}}}}}'
        self.assertEqual(st.parse_body(ok), (1, [{"a": "1.10"}]))      # 숫자로 와도 소수 자리를 지킨다

    def test_key_never_in_messages(self):
        import urllib.error, io
        e = urllib.error.HTTPError("http://x?serviceKey=TEST-KEY", 500, "m", {}, io.BytesIO(b"TEST-KEY"))
        with mock.patch("urllib.request.urlopen", side_effect=e), self.assertRaises(st.ApiError) as c: st.http_page("origin", DAY, MK, 1, 1)
        self.assertNotIn("TEST-KEY", str(c.exception)); self.assertIsNone(c.exception.__cause__)


def raw(rows): return [no.normalize(r) for r in rows]
def linked(today, *past, cut=""):
    """오늘 행에 취소 추정을 붙인다. past = 가까운 날부터 [행, ...]"""
    p = [(f"2020-01-0{9 - n}", list(enumerate(d))) for n, d in enumerate(past)]; L = cl.match(today, lambda m, c: (p, cut))
    for x in [*today, *(x for d in past for x in d)]: x.update(cancel="TRADE" if x["qty"] and x["price"] else "UNKNOWN", presumed=False)
    for k in L:
        today[k["i"]]["cancel"] = k["state"]
        if k["day"] is not None: (today if k["day"] == 0 else dict(p)[k["day"]] and past[int("9") - int(k["day"][-1])])[k["j"]].update(presumed=True, cancel=k["state"])
    return today, L
def N(*rows): return linked(raw(rows))[0]

class Analysis(unittest.TestCase):
    def test_exact_match_only(self):
        R = N(row(1), row(2, unit_qty="12.000"), row(3, grd_cd="12", grd_nm="특대"), row(4, gds_sclsf_cd="14", gds_sclsf_nm="설"), row(5, unit_cd="11", unit_nm="g", unit_tot_qty="0.020"))
        c = ag.conditions(item="딸기", variety="설향", grade="특", pack_kg="2", corp="서울청과")
        self.assertEqual([x["seq"] for x in ag.select(R, c)], ["1"])   # 12kg, 특대, 설, 2g 모두 제외

    def test_names_must_be_unique_and_whole(self):
        for k in ({"item": "멸치"}, {"item": "딸"}, {"sigungu": "고성군"}, {"sigungu": "담양"}, {"corp": "청과"}):
            with self.assertRaises(ag.Ambiguous): ag.conditions(**k)
        self.assertEqual(ag.conditions(sigungu="경남 고성군")["sigungu"], {("경상남도", "고성군")})

    def test_places(self):
        self.assertEqual(no.place("464000", "경기도 광주시"), ("경기도", "광주시", "국내"))
        self.assertEqual(no.place("500000", "전남광주통합특별시 광주 북구   ")[:2], ("전남광주통합특별시", "북구"))
        self.assertEqual(no.place("800CN ", "중국"), ("중국", "", "수입")); self.assertEqual(no.place("561300", None)[2], "미상")

    def test_unit_conversion(self):
        g = no.normalize(row(1, unit_cd="11", unit_nm="g", unit_qty="300.000", qty="125.000", unit_tot_qty="37.500"))
        self.assertEqual((g["pack_kg"], g["weight_kg"], g["flags"]), (D("0.3"), D("37.5"), []))
        self.assertIsNone(no.normalize(row(1, unit_cd="15", unit_nm="L"))["pack_kg"])

    def test_cancelled_trade_leaves_distribution_but_not_sum(self):
        R = N(row(1, scsbd_prc="90000"), row(2, scsbd_prc="90000", qty="-10.000"), row(3)); s = ag.stats(R)
        self.assertEqual((s["trades"], s["pack"]["max"], s["amount"]), (1, D(40000), D(400000)))

    def test_unpaired_negative_is_flagged(self):
        s = ag.stats(N(row(1), row(2, qty="-3.000"))); self.assertIn("REVIEW", s["quality"]["flags"]); self.assertEqual(s["qty"], 7)

    def test_mixed_packs_give_no_pack_price(self):
        s = ag.stats(N(row(1), row(2, unit_qty="1.000"))); self.assertIsNone(s["avg_per_pack"]); self.assertIsNone(s["valid"]["avg_per_pack"]); self.assertIn("pack_note", s); self.assertIn("kg", s)

    def test_position_ties_and_weights(self):
        R = N(row(1, scsbd_prc="30000", qty="1"), row(2, scsbd_prc="45000", qty="2"), row(3, scsbd_prc="45000", qty="3"), row(4, scsbd_prc="60000", qty="4"))
        r = pp.position(R, 45000)
        self.assertEqual([float(r["by_trades"][k]) for k in ("below", "same", "above")], [25, 50, 25])
        self.assertEqual([float(r["by_boxes"][k]) for k in ("below", "same", "above")], [10, 50, 40]); self.assertIn("REFERENCE", r["quality"]["flags"])
        self.assertEqual(pp.position([], 45000)["quality"]["status"], "NOT_COMPARABLE")
        with self.assertRaises(ValueError): pp.position(N(row(1), row(2, unit_qty="1.000")), 45000)
        with self.assertRaises(ag.Ambiguous): pp.lookup(45000, DAY, item="딸기")          # 상자 무게 없이 비교하지 않는다

    def test_normalized_roundtrip(self):
        go(pages((2, [row(1), row(2)]))); no.norm_path(DAY).unlink(missing_ok=True); cl.path(DAY).unlink(missing_ok=True)
        x = no.load(DAY)[0]; self.assertEqual((x["doc"], x["corp_variety_name"], x["qty"]), ("0007", '설향 "특", 큰것\n둘째줄', D(10)))
        one = ag.build(DAY); p = st.ROOT / "aggregates/origin/cross/2020" / f"{DAY}.csv.gz"; b = p.read_bytes(); ag.build(DAY); self.assertEqual((one, p.read_bytes()), (1, b))


class TwoPopulations(unittest.TestCase):
    """순액과 유효 거래를 섞지 않는다"""
    def test_average_distribution_and_position_share_one_population(self):
        R = N(row(1, scsbd_prc="90000"), row(2, scsbd_prc="90000", qty="-10.000", spm_no="9"), row(3, scsbd_prc="40000"), row(4, scsbd_prc="50000", qty="30.000"), row(5, scsbd_prc="0"), row(6, qty="0.000"))
        r = pp.position(R, 45000); s = r["stats"]
        self.assertEqual((s["valid"]["rows"], r["trades"], s["valid"]["avg_per_pack"]), (2, 2, D(47500)))          # (40000×10 + 50000×30) ÷ 40
        self.assertEqual((s["pack"]["min"], s["pack"]["max"], s["pack"]["median"]), (40000, 50000, 45000)); self.assertEqual(r["diff"], -2500); self.assertEqual(r["diff_median"], 0)
        self.assertEqual(s["net"]["avg_per_pack"], D(1900000) / 50); self.assertEqual(s["avg_per_pack"], s["net"]["avg_per_pack"])   # 0원 10상자가 순액 평균을 낮춘다
        self.assertEqual(r["by_boxes"], {"below": 25, "same": 0, "above": 75})

    def test_cancel_of_earlier_day_only_moves_net(self):
        s = ag.stats(N(row(1), row(2, scsbd_prc="90000", qty="-5.000")))     # 이 날엔 원거래가 없다
        self.assertEqual((s["valid"]["avg_per_pack"], s["net"]["avg_per_pack"]), (40000, D(-10000))); self.assertIn("REVIEW", s["quality"]["flags"])

    def test_no_average_when_net_quantity_is_not_positive(self):
        for q in ("-10.000", "-12.000"):
            s = ag.stats(N(row(1), row(2, qty=q, scsbd_prc="41000"))); self.assertIsNone(s["net"]["avg_per_pack"]); self.assertIsNone(s["net"]["avg_per_kg"]); self.assertEqual(s["valid"]["avg_per_pack"], 40000)
        s = ag.stats(N(row(1, qty="0.000"))); self.assertIsNone(s["valid"]["avg_per_pack"]); self.assertEqual(s["quality"]["status"], "NOT_COMPARABLE")

    def test_all_same_price(self):
        r = pp.position(N(*(row(i, scsbd_prc="45000") for i in range(5))), 45000); self.assertEqual((r["by_trades"]["same"], r["diff"], r["stats"]["pack"]["cv"]), (100, 0, 0))


class Cancels(unittest.TestCase):
    neg = lambda s, i, **k: row(i, **{"spm_no": "C", "qty": "-10.000", **k})
    def states(self, L): return [k["state"] for k in L]

    def test_whole_document_beats_a_chance_match(self):
        """취소 원표 두 줄은 전날 원표 하나와 맞고, 그중 한 줄은 오늘의 남의 거래와도 우연히 같다"""
        a = raw([row(1, spm_no="A"), row(2, spm_no="A", scsbd_prc="41000")]); t = raw([self.neg(1), self.neg(2, scsbd_prc="41000"), row(3, spm_no="남")])
        _, L = linked(t, a); self.assertEqual(self.states(L), ["PREV_DAY"] * 2); self.assertFalse(t[2]["presumed"]); self.assertTrue(all(x["presumed"] for x in a))

    def test_two_days_that_fit_equally_remove_nothing(self):
        a = raw([row(1, spm_no="A")]); t = raw([self.neg(1), row(2, spm_no="B")]); _, L = linked(t, a)
        self.assertEqual(self.states(L), ["MULTI_BOTH"]); self.assertFalse(any(x["presumed"] for x in (*a, *t)))

    def test_several_candidates_in_one_day_are_reported(self):
        t = raw([self.neg(1), row(2, spm_no="B"), row(3, spm_no="D")]); _, L = linked(t)
        self.assertEqual((self.states(L), L[0]["rivals"], sum(x["presumed"] for x in t)), (["MULTI_SAME_DAY"], 1, 1))

    def test_one_trade_is_cancelled_once(self):
        t, L = linked(raw([row(1, spm_no="A"), self.neg(2), self.neg(3, spm_no="E")])); self.assertEqual(sorted(self.states(L)), ["NO_MATCH", "SAME_DAY"])

    def test_older_day_needs_two_lines(self):
        old = lambda: raw([row(1, spm_no="A"), row(2, spm_no="A", scsbd_prc="41000")])
        self.assertEqual(self.states(linked(raw([self.neg(1)]), [], old())[1]), ["NO_MATCH"])
        self.assertEqual(self.states(linked(raw([self.neg(1), self.neg(2, scsbd_prc="41000")]), [], old())[1]), ["OLDER_DAY"] * 2)

    def test_partial_cancel_is_not_guessed(self):
        t, L = linked(raw([row(1, spm_no="A"), self.neg(2, qty="-3.000")])); self.assertEqual(self.states(L), ["NO_MATCH"]); self.assertFalse(t[0]["presumed"])

    def test_correction_and_reentry(self):
        t, L = linked(raw([row(1, spm_no="C"), self.neg(2), row(3, spm_no="C", scsbd_prc="38000")])); s = ag.stats(t)
        self.assertEqual((self.states(L), s["trades"], s["valid"]["avg_per_pack"], s["net"]["avg_per_pack"]), (["SAME_DOC"], 1, 38000, 38000))

    def test_previous_trading_day_per_market(self):
        """월요일 취소: A시장은 토요일에 쉬었으므로 금요일, B시장은 토요일. 받지 못한 날은 건너뛰지 않는다"""
        fri, sat, sun, mon = "2021-01-08", "2021-01-09", "2021-01-10", "2021-01-11"; B = "110008"
        def day(d, a, b):
            m = {"date": d, "source": "origin", "schema": 1, "markets": {c: {"state": "empty"} for c in st.MARKETS}}
            for c, rows in ((MK, a), (B, b)):
                if rows == "실패": m["markets"][c] = {"state": "api_error"}
                elif rows: rows = [{**r, "trd_clcln_ymd": d, "whsl_mrkt_cd": c} for r in rows]; st.write_bytes(st.raw_path("origin", d, c), st.encode(rows)); m["markets"][c] = {"state": "ok", "rows": len(rows), "sha256": st.sha(st.encode(rows))}
            st.write_json(st.manifest_path("origin", d), m); no.norm_path(d).unlink(missing_ok=True)
        day(fri, [row(1)], [row(1)]); day(sat, [], [row(1)]); day(sun, [], []); day(mon, [self.neg(1)], [self.neg(1)])
        before = st.raw_path("origin", fri, MK).read_bytes()
        self.assertEqual([(k["state"], k["day"]) for k in cl.links(mon)], [("PREV_DAY", fri), ("PREV_DAY", sat)])
        self.assertEqual([x["presumed"] for x in no.load(fri)], [True, False]); self.assertEqual(st.raw_path("origin", fri, MK).read_bytes(), before)
        day(sat, "실패", [row(1)]); self.assertEqual([k["state"] for k in cl.links(mon)], ["NO_PREV_DATA", "PREV_DAY"])      # 휴장과 자료 누락을 가른다


class Quality(unittest.TestCase):
    def ctx(self, **bad): return {"markets": {DAY: {**{m: "ok" for m in st.MARKETS}, **bad}}, "absent": {DAY: {}}, "baseline_days": 9}
    full = {k: 1 for k in ("item", "market", "corp", "variety", "grade", "size", "pack", "pack_kg")}
    def ev(self, rows, ctx=None, cond=None, today="2020-03-01"): return ql.evaluate(rows, ctx or self.ctx(), cond or self.full, today)
    many = lambda s, n, **k: N(*(row(i, spm_no=str(i), scsbd_prc=str(40000 + i), **k) for i in range(n)))

    def test_statuses(self):
        self.assertEqual(self.ev(self.many(40))["status"], "COMPARABLE"); self.assertEqual(self.ev(self.many(5))["status"], "REFERENCE")
        self.assertEqual(self.ev(self.many(40), today="2020-01-05")["status"], "PENDING"); self.assertEqual(self.ev(self.many(40), self.ctx(**{MK: "api_error"}))["status"], "INCOMPLETE")
        self.assertEqual(self.ev(self.many(40), self.ctx(**{"380401": "api_error"}))["status"], "COMPARABLE")                       # 묻지 않은 시장의 실패는 상관없다
        self.assertEqual(self.ev(self.many(40), self.ctx(**{"380401": "api_error"}), {"item": 1})["status"], "INCOMPLETE")          # 전국을 물으면 불완전하다

    def test_large_sample_alone_is_not_enough(self):
        q = self.ev(self.many(150) + self.many(20, grd_cd="12", grd_nm="특대")); self.assertEqual(q["status"], "REFERENCE"); self.assertEqual(q["dims"]["conditions"][0]["code"], "COND_MIXED")
        self.assertNotIn("신뢰", json.dumps(q, ensure_ascii=False, default=str))

    def test_missing_corp_needs_review(self):
        c = self.ctx(); c["absent"] = {DAY: {MK: ["중앙청과"]}}; cond = {k: 1 for k in self.full if k != "corp"}
        self.assertEqual(self.ev(self.many(40), c, cond)["status"], "REVIEW"); self.assertEqual(self.ev(self.many(40), c)["status"], "COMPARABLE")

    def test_price_spread_is_not_an_error(self):
        self.assertEqual(self.ev(N(*(row(i, spm_no=str(i), scsbd_prc=str(1000 * (i + 1))) for i in range(60))))["status"], "COMPARABLE")


class Safety(unittest.TestCase):
    """저장 도중 끊김, 디스크 부족, 동시 실행"""
    def setUp(self): self.t = tempfile.TemporaryDirectory(); self.b = Path(self.t.name); self.addCleanup(self.t.cleanup); st.commit_files(self.b, {"a": b"1", "d/b": b"1", "c": b"1"})
    def all(self): return {str(p.relative_to(self.b)).replace(os.sep, "/"): p.read_bytes() for p in self.b.rglob("*") if p.is_file()}

    def test_disk_full_changes_nothing(self):
        real, n = st.write_bytes, []
        def full(p, d):
            n.append(p)
            if len(n) == 2: raise OSError(28, "No space left on device")
            real(p, d)
        with mock.patch.object(st, "write_bytes", full), self.assertRaises(OSError): st.commit_files(self.b, {"a": b"2", "d/b": b"2"})
        self.assertEqual(self.all(), {"a": b"1", "d/b": b"1", "c": b"1"})

    def test_killed_process_is_rolled_forward_or_dropped(self):
        """실제 프로세스를 저장 도중 강제 종료한다"""
        code = "import sys,os;sys.path.insert(0,sys.argv[1]);import origin_store as st;real=os.replace;n=[0]\ndef rep(a,b):\n n[0]+=1\n if n[0]==int(sys.argv[3]): os._exit(9)\n real(a,b)\nos.replace=rep\nst.commit_files(sys.argv[2],{'a':b'2','d/b':b'2','c':None})"
        for at, want, word in ((2, {"a": b"1", "d/b": b"1", "c": b"1"}, "버림"), (3, {"a": b"1", "d/b": b"1", "c": b"1"}, "버림"), (5, {"a": b"2", "d/b": b"2"}, "완료")):
            with self.subTest(at):
                self.assertEqual(subprocess.run([sys.executable, "-c", code, str(ROOT / "scripts"), str(self.b), str(at)]).returncode, 9)
                self.assertEqual(st.recover(self.b), word); self.assertEqual(self.all(), want); self.assertEqual(st.recover(self.b), "")

    def test_lock(self):
        p = self.b / "x.lock"; a = st.lock(p); self.assertIsNone(st.lock(p)); a.close(); b = st.lock(p); self.assertIsNotNone(b); b.close()
        code = f"import sys,os;sys.path.insert(0,sys.argv[1]);import origin_store as st;from pathlib import Path;f=st.lock(Path(sys.argv[2]));os._exit(9 if f else 1)"
        self.assertEqual(subprocess.run([sys.executable, "-c", code, str(ROOT / "scripts"), str(p)]).returncode, 9); c = st.lock(p); self.assertIsNotNone(c); c.close()    # 강제 종료돼도 풀린다


class History(unittest.TestCase):
    def setUp(self): Collector.setUp(self)
    def at(self, when, fetch):
        with mock.patch.object(st, "now", lambda: datetime.datetime.fromisoformat(when)): return go(fetch)
    def test_as_of(self):
        a, b, c = [row(1), row(2)], [row(1), row(2, qty="9.000")], [row(1), row(2, qty="8.000"), row(3)]
        for d, r in (("2020-01-03T06:00:00+09:00", a), ("2020-01-05T06:00:00+09:00", b), ("2020-01-06T06:00:00+09:00", b), ("2020-01-07T06:00:00+09:00", c)): self.assertEqual(self.at(d, pages((len(r), r))), 0)
        see = lambda w: (x := st.as_of("origin", DAY, MK, w)) and sorted(x, key=lambda r: r["auctn_seq"])
        self.assertIsNone(see("2020-01-03T05:00:00+09:00")); self.assertEqual(see("2020-01-04T00:00:00+09:00"), a); self.assertEqual(see("2020-01-06T23:00:00+09:00"), b); self.assertEqual(see("2020-02-01T00:00:00+09:00"), c)
        v = rec(); self.assertEqual((v["attempts"], len(v["changes"]), v["first_at"][:10], v["changed_at"][:10], v["last_at"][:10]), (4, 2, "2020-01-03", "2020-01-07", "2020-01-07")); self.assertTrue(v["changes"][0]["previous_sha256"])

    def test_major_loss_is_never_accepted_by_repetition(self):
        a, b = [row(1), row(2), row(3, corp_cd="11000102", corp_nm="중앙청과㈜")], [row(1), row(2)]
        go(pages((3, a))); before = st.raw_path("origin", DAY, MK).read_bytes()
        for n in range(3, 9): self.at(f"2020-01-0{n}T06:00:00+09:00", pages((2, b)))
        q = rec()["quarantine"]; self.assertEqual((st.raw_path("origin", DAY, MK).read_bytes(), rec()["state"], len(q["seen"])), (before, "suspect", 6))
        self.assertEqual(len(co.quarantined("origin")), 1); self.assertTrue(co.quarantine_path("origin", DAY, MK, q["sha256"]).exists())
        ok = lambda *r, why="법인 휴업을 전화로 확인": co.approve("origin", DAY, MK, why, budget(), pages(*r), lambda s: None)
        self.assertIn("이유", ok(why=" ")); self.assertIn("다릅니다", ok((1, [row(1)]))); self.assertEqual(st.raw_path("origin", DAY, MK).read_bytes(), before)
        self.assertEqual(ok((2, b)), ""); self.assertEqual((rec()["state"], rec()["rows"], rec()["changes"][0]["removed"], rec()["approved"][0]["reason"]), ("ok", 2, 1, "법인 휴업을 전화로 확인"))
        self.assertNotIn("quarantine", rec()); self.assertIn("없습니다", ok((2, b)))

    def test_reply_copied_from_another_day(self):
        nxt = "2020-01-03"; rows = [row(i) for i in range(1, 9)]; copy = [{**r, "trd_clcln_ymd": nxt} for r in rows]
        st.manifest_path("origin", nxt).unlink(missing_ok=True); go(pages((8, rows))); go(pages((8, copy)), ((nxt, MK),))
        self.assertEqual(rec(nxt)["state"], "suspect"); self.assertIn("내용이 같음", rec(nxt)["note"]); self.assertFalse(st.raw_path("origin", nxt, MK).exists()); st.manifest_path("origin", nxt).unlink()


class Guard(unittest.TestCase):
    A = {"110001|가": [100, 10], "110001|나": [50, 5], "110008|다": [100, 10]}
    def test_risk_levels(self):
        f = lambda **k: guard.risk(self.A, {**self.A, **k})[0]; less = lambda k: {x: v for x, v in self.A.items() if x != k}
        self.assertEqual((f(), f(**{"110001|가": [103, 10]}), f(**{"110001|가": [70, 7]}), f(**{"110008|다": [40, 10]}), f(**{"110008|다": [90, 4]})), ("same", "minor", "normal", "major", "major"))
        self.assertEqual((guard.risk(self.A, less("110008|다")), guard.risk(self.A, less("110001|나"))[0], guard.risk(self.A, {})[0]), (("major", ["시장 사라짐 서울강서"]), "major", "major"))

    def test_first_day_is_checked_without_an_old_copy(self):
        past = {f"2020-01-{d:02d}": self.A for d in (6, 7, 8, 9, 10)}; a = lambda new, **k: guard.assess("2020-01-13", new, past, **k)
        self.assertEqual(a(self.A, checked_at="2020-02-01")["national"], "OK"); self.assertEqual(a(self.A, checked_at="2020-01-14")["national"], "PENDING")
        x = a({k: v for k, v in self.A.items() if "나" not in k}); self.assertEqual((x["national"], x["markets"]["110001"]["state"], x["markets"]["110008"]["state"]), ("MISSING", "MISSING", "PENDING"))   # 전국과 시장을 따로
        x = a({k: v for k, v in self.A.items() if "110001" in k}); self.assertEqual(x["markets"]["110008"]["state"], "REVIEW"); self.assertIn("휴장인지 누락인지 모름", x["markets"]["110008"]["reasons"][0])
        self.assertEqual(a({**self.A, "110008|다": [30, 9]})["markets"]["110008"]["state"], "REVIEW"); self.assertEqual(a(self.A, failed=["210001"])["national"], "MISSING"); self.assertEqual(a({}, failed=list(st.MARKETS))["national"], "FAILED")
        self.assertEqual(guard.assess("2020-01-13", self.A, {})["national"], "REVIEW")            # 견줄 자료가 없으면 정상이라 하지 않는다

    def test_same_weekday_is_preferred(self):
        sat = {"110008|다": [100, 10]}; past = {f"2020-01-{d:02d}": sat if d in (4, 11, 18) else self.A for d in range(2, 25)}
        x = guard.assess("2020-01-25", sat, past); self.assertIn("같은 요일", x["baseline"]); self.assertNotIn("110001", x["markets"])                 # 토요일마다 쉬는 시장은 문제 삼지 않는다


class Recompute(unittest.TestCase):
    """오래된 원본이 바뀌면 영향을 받는 날만 다시 계산한다"""
    D = [f"2022-03-{d:02d}" for d in range(1, 13)]
    def put(self, d, rows, state="ok"):
        rows = [{**r, "trd_clcln_ymd": d} for r in rows]; m = {"date": d, "source": "origin", "schema": 1, "markets": {c: {"state": "empty"} for c in st.MARKETS}}
        if state != "ok": m["markets"][MK] = {"state": state}
        elif rows: st.write_bytes(st.raw_path("origin", d, MK), st.encode(rows)); m["markets"][MK] = {"state": "ok", "rows": len(rows), "sha256": st.sha(st.encode(rows))}
        st.write_json(st.manifest_path("origin", d), m)
    def neg(self, i, **k): return row(i, **{"spm_no": "C", "qty": "-10.000", **k})
    pair = lambda s: [row(1, spm_no="A"), row(2, spm_no="A", scsbd_prc="41000")]
    def setUp(self):
        for d in self.D:
            for p in (st.manifest_path("origin", d), cl.path(d), no.norm_path(d), st.raw_path("origin", d, MK)): p.unlink(missing_ok=True)
        for d in self.D: self.put(d, [row(9, spm_no="Z", scsbd_prc="99000")])
    def state(self, d): return [k["state"] for k in cl.links(d)]
    def counted(self, days):
        done = []; real = cl._compute
        with mock.patch.object(cl, "_compute", lambda d: (done.append(d), real(d))[1]): sig = {d: cl.signature(d) for d in days}
        return sorted(set(done)), sig

    def test_correction_three_days_back(self):
        t = self.D[8]; self.put(t, [self.neg(1), self.neg(2, scsbd_prc="41000")]); self.assertEqual(self.state(t), ["NO_MATCH"] * 2)
        self.put(self.D[5], self.pair()); self.assertEqual(self.state(t), ["OLDER_DAY"] * 2); self.assertEqual([x["presumed"] for x in no.load(self.D[5])], [True, True])

    def test_seven_days_back_across_closed_days(self):
        t = self.D[8]; self.put(t, [self.neg(1)])
        for d in self.D[2:8]: self.put(d, [])                       # 엿새 휴장
        self.put(self.D[1], [row(1, spm_no="A", scsbd_prc="42000")]); self.assertEqual(self.state(t), ["NO_MATCH"])
        self.put(self.D[1], [row(1, spm_no="A")]); self.assertEqual(self.state(t), ["PREV_DAY"])                                                       # 캐시가 있는 채로 원본만 바뀜

    def test_change_travels_through_a_chain(self):
        """9일 전 정정 → 7일 전의 취소가 다른 거래를 고름 → 그 거래를 오늘의 취소가 쓸 수 있게 됨"""
        a, b, c = self.D[0], self.D[2], self.D[4]
        for d in (self.D[1], self.D[3]): self.put(d, [])
        self.put(b, [row(5, spm_no="B"), self.neg(1), self.neg(2, scsbd_prc="41000")]); self.put(c, [self.neg(1)])
        self.assertEqual((self.state(b), self.state(c)), (["SAME_DAY", "NO_MATCH"], ["NO_MATCH"]))
        self.put(a, self.pair()); self.assertEqual((self.state(b), self.state(c)), (["PREV_DAY"] * 2, ["PREV_DAY"]))

    def test_only_affected_days_are_recomputed(self):
        done, before = self.counted(self.D); self.assertEqual(self.counted(self.D)[0], [])
        self.put(self.D[3], [row(9, spm_no="Z", scsbd_prc="98000")]); done, after = self.counted(self.D)
        self.assertTrue(set(done) <= set(self.D[3:8]), done); self.assertEqual([d for d in self.D if before[d] != after[d]], [self.D[3]])               # 연결이 그대로면 그날만 다시 집계

    def test_adding_a_missing_old_day(self):
        t = self.D[8]; self.put(t, [self.neg(1)]); self.put(self.D[7], [], "api_error"); self.assertEqual(self.state(t), ["NO_PREV_DATA"])
        self.put(self.D[7], [row(1, spm_no="A")]); self.assertEqual(self.state(t), ["PREV_DAY"])

    def test_document_number_change(self):
        t = self.D[8]; self.put(t, [row(1, spm_no="C"), self.neg(2)]); self.assertEqual(self.state(t), ["SAME_DOC"])
        self.put(t, [row(1, spm_no="Q"), self.neg(2)]); self.assertEqual(self.state(t), ["SAME_DAY"])


class Backup(unittest.TestCase):
    def setUp(self):
        self.t = Path(tempfile.mkdtemp()); self.root, self.dst = self.t / "저장소 원본", self.t / "외장 백업"; data = st.encode([row(1), row(2)])
        self.raw = self.root / f"raw/origin/2020/01/02/{MK}.jsonl.gz"; st.write_bytes(self.raw, data)
        self.meta = lambda b: st.write_json(self.root / "metadata/origin/2020-01-02.json", {"markets": {MK: {"rows": 2, "sha256": st.sha(b)}}}); self.meta(data)
    def tearDown(self): shutil.rmtree(self.t)

    def test_save_restore_and_versions(self):
        a = backup.save(self.dst, self.root); self.assertEqual((a["files"], a["new_files"]), (2, 2)); old = self.raw.read_bytes(); new = st.encode([row(1)])
        st.write_bytes(self.raw, new); self.meta(new)
        with mock.patch.object(st, "now", lambda: datetime.datetime(2030, 1, 1, tzinfo=st.KST)): b = backup.save(self.dst, self.root)
        self.assertEqual((b["new_files"], backup.verify(self.dst)[1]), (2, []))
        for name, want in ((a["snapshot"], old), (None, new)):                       # 예전 시점도 그대로 되살아난다
            d = self.t / f"되살림{name}"; self.assertEqual(backup.restore(self.dst, d, name), 2); self.assertEqual((d / self.raw.relative_to(self.root)).read_bytes(), want)
        with self.assertRaises(ValueError): backup.restore(self.dst, self.root)      # 자료가 있는 폴더에는 쓰지 않는다

    def test_damage_is_found_on_both_sides(self):
        backup.save(self.dst, self.root); h = st.sha(self.raw.read_bytes()); backup.obj(self.dst, h).write_bytes(b"x"); self.assertIn("손상", backup.verify(self.dst)[1][0])
        with self.assertRaises(ValueError): backup.restore(self.dst, self.t / "d")
        self.raw.write_bytes(b"broken")
        with self.assertRaises(ValueError): backup.save(self.t / "b2", self.root)     # 망가진 원본을 정상 시점으로 남기지 않는다
        self.assertEqual(backup.snaps(self.t / "b2"), []); self.raw.unlink()
        with self.assertRaises(ValueError): backup.save(self.t / "b3", self.root)
        with self.assertRaises(ValueError): backup.save(self.root / "안쪽", self.root)


class Varieties(unittest.TestCase):
    """법인이 적은 품종 이름과 표준코드가 다를 때"""
    N = {"00": "딸기(일반)", "06": "장희", "09": "산딸기", "13": "설향", "23": "싼타", "24": "죽향", "31": "금실", "33": "메리퀸", "58": "설화", "81": "캔디", "99": "기타"}
    def to(self, code, text, item="08-04"): return no.sort_variety(item, code, self.N[code], text, self.N)
    def test_name_wins_over_a_wrong_code(self):
        for code, text, want in (("06", "설향(대야딸기)", "13"), ("00", "금실(대야딸기)", "31"), ("99", "죽향", "24"), ("13", "딸기죽향", "24"), ("99", "산타", "23"), ("99", "딸기[금실]", "31"), ("13", "육장(설향)", "13")): self.assertEqual(self.to(code, text), (want, self.N[want]), text)
    def test_varieties_without_a_code_keep_their_own_name(self): self.assertEqual([self.to("99", t)[1] for t in ("골드베리(딸기)", "딸기(백설)", "핑크캔디", "설화향")], ["골드베리", "백설", "핑크캔디", "설화향"])
    def test_unknown_is_not_guessed(self):
        for t in ("딸기", "딸기(기타)", "", None, "고설", "？멸린", "홍길동", "냉동딸기"): self.assertEqual((self.to("99", t), self.to("00", t)), (no.UNSORTED, no.UNSORTED), t)
    def test_code_stays_when_the_name_says_nothing_or_two_things(self):
        for code, t in (("06", "딸기"), ("13", ""), ("33", "메리퀸(설향)"), ("09", "흑산딸기"), ("31", "딸기(기타)")): self.assertEqual(self.to(code, t), (code, self.N[code]), t)
    def test_other_items_are_untouched(self): self.assertEqual(self.to("99", "설향", "06-01"), ("99", "기타"))
    def test_raw_view_keeps_the_sent_code(self):
        rows = [no.normalize(row(1, gds_sclsf_cd="14", gds_sclsf_nm="설", corp_gds_vrty_nm="설향"))]; self.assertEqual(rows[0]["s"], "14"); no.sort_rows(rows); self.assertEqual((rows[0]["s"], rows[0]["variety"], rows[0]["variety_name"], rows[0]["moved"]), ("13", "08|04|13", "설향", True))


class PublicFiles(unittest.TestCase):
    def rows(self):
        out = [no.normalize(r) for r in (row(1), row(2), row(3, qty="3.000", scsbd_prc="50000"), row(4, qty="-10.000"))]
        for x in out: x.update(cancel="TRADE" if x["qty"] > 0 else "NO_MATCH", presumed=False)
        return out
    def test_no_document_or_person_fields(self):
        text = bp.dump(bp.pack(self.rows())).decode()
        for k in bp.FORBIDDEN: self.assertNotIn(f'"{k}"', text)
        self.assertNotIn(row(1)["spm_no"], text); self.assertNotIn(row(1).get("scsbd_dt") or "없는시각", text)
    def test_same_condition_is_merged_and_totals_are_kept(self):
        r = self.rows(); p = bp.pack(r); self.assertEqual(sum(p["n"]), 4); self.assertEqual(len(p["n"]), 3)
        self.assertEqual(sum(p["a"].get(str(i), (p["p"][i] or 0) * p["q"][i]) for i in range(3)), float(sum(x["amount"] for x in r))); self.assertEqual(sorted(p["k"]), [bp.VALID, bp.VALID, bp.UNRESOLVED])


class CatchUp(unittest.TestCase):
    def test_days_missed_while_the_computer_was_off(self):
        whole = {"markets": {c: {"state": "ok"} for c in st.MARKETS}}; f = lambda last, today="2026-01-15": daily_origin.span(datetime.date.fromisoformat(today))
        with mock.patch.object(st, "manifest", lambda s, d: whole if d <= "2026-01-14" else {"markets": {}}): self.assertEqual(f(0), 7)
        with mock.patch.object(st, "manifest", lambda s, d: whole if d <= "2025-12-26" else {"markets": {}}): self.assertEqual(f(0), 20)
        with mock.patch.object(st, "manifest", lambda s, d: whole): self.assertEqual(f(0, "2026-01-18"), 30)     # 일요일


class Home(unittest.TestCase):
    """첫 화면 순위: 같은 규격끼리의 등락과 제외 기준"""
    K = lambda self, size, corp="c1": ("m", corp, "v", 2, "kg", "특", size, "p")
    def test_mix_change_is_not_a_price_change(self):
        a = {self.K("대"): [10, 200, 1], self.K("소"): [90, 900, 1]}; b = {self.K("대"): [90, 1800, 1], self.K("소"): [10, 100, 1]}; r = bh.compare(a, b)
        self.assertAlmostEqual(r["same"], 0); self.assertGreater(r["raw"], 50); self.assertEqual(r["cover"], 1)
    def test_volume_uses_corps_open_on_both_days(self):
        a = {self.K("대"): [10, 100, 1], self.K("대", "c2"): [90, 900, 1]}; r = bh.compare(a, {self.K("대"): [12, 120, 1]}); self.assertEqual((r["vol"], r["both"]), (20.0, 1))
    def test_exclusion_reasons(self):
        ok = {"trades": 60, "trades_before": 60, "amount": 3e7, "amount_before": 3e7, "both": 2, "cover": .6}; self.assertIsNone(bh.why_not(ok))
        for k, v, word in (("trades_before", 49, "거래가 적음"), ("amount", 1, "금액"), ("both", 1, "법인"), ("cover", .4, "짝지은")): self.assertIn(word, bh.why_not({**ok, k: v}))
    def test_flow(self):
        import build_history as bhi
        with tempfile.TemporaryDirectory() as t:
            r = Path(t); put = lambda i, y, o: ((r / "h" / i).mkdir(parents=True, exist_ok=True), (r / "h" / i / f"{y}.json").write_text(json.dumps(o)))
            put("08-04", 2025, {"2025-12-31": {"110001": {"13": [100, 5000], "06": [50.26, 3000]}, "220001": {"13": [10, 700]}}}); put("08-04", 2026, {"2026-01-02": {"110001": {"13": [1.26, 90]}}}); put("12-01", 2026, {"2026-01-02": {"110001": {"01": [7, 70]}}}); put("99-99", 2026, {"2026-01-02": {"1": {"1": [1, 1]}}})
            ix = {"items": {"08-04": {}}, "past": {"12-01": {}}}; f = bhi.flow(r, ix); self.assertEqual(f["days"], ["2025-12-31", "2026-01-02"]); self.assertEqual(f["items"], {"08-04": {"g": "fruit", "k": [160, 1.3], "a": [8700, 90]}, "12-01": {"g": "veg", "k": [0, 7], "a": [0, 70]}})
            self.assertEqual(bhi.flow(r, ix, 1)["days"], ["2026-01-02"])
    def test_index(self):
        """시세밭 지수는 그날 무엇이 많이 나왔는지가 아니라 가격만 따라간다"""
        import build_history as bhi
        day = [(datetime.date(2025, 7, 1) + datetime.timedelta(i)).isoformat() for i in range(400)]; G = {"06-01": "fruit", "10-05": "veg", "61-31": "sea"}; by = {"06-01": {d: [100, 1000] for d in day}, "10-05": {d: [10, 1000] for d in day}, "61-31": {d: [1, 9e9] for d in day}}
        x = bhi.index(by, G); self.assertEqual({v for g in ("all", "fruit", "veg") for v in x["v"][g]}, {100.0}); self.assertEqual(set(x["v"]["mush"]), {None}); self.assertEqual(x["days"], day)
        by["06-01"][day[-1]] = [20, 200]; by["10-05"][day[-1]] = [90, 9000]; self.assertEqual(bhi.index(by, G)["v"]["all"][-1], 100.0, "비싼 품목이 많이 나와도 그대로")
        by["10-05"][day[-1]] = [10, 2000]; x = bhi.index(by, G)["v"]; self.assertEqual((x["all"][-1], x["veg"][-1], x["fruit"][-1]), (150.0, 200.0, 100.0))
        by["06-01"][day[-1]] = [1, 90]; by["10-05"][day[-1]] = [1, 500]; self.assertIsNone(bhi.index(by, G)["v"]["all"][-1], "거래가 적은 날"); self.assertIsNone(bhi.index({i: {d: v for d, v in x.items() if d > "2025-09"} for i, x in by.items()}, G), "기준 기간이 모자람")
    def test_retail(self):
        import retail; R = lambda se, nm, vr, sz, u, p, d="20261231", g="상품": {"se_nm": se, "item_nm": nm, "vrty_nm": vr, "grd_nm": g, "unit_sz": sz, "unit": u, "exmn_dd_prc": p, "exmn_ymd": d}
        rows = [{**R("소매", "딸기", "설향", "500", "g", "13145"), "mm1_bfr_prc": "14953", "yy1_bfr_prc": None}, R("중도매", "딸기", "설향", "2", "kg", "44060"), R("중도매", "딸기", "설향", "2", "kg", "30000", g="중품"), R("소매", "배추", "월동", "1", "포기", "3325"), R("소매", "배추", "가을", "1", "포기", "9", "20261229"), R("중도매", "배추", "월동", "10", "kg(그물망 3포기)", "6350"), R("소매", "무", "봄", "1", "개", "2175", "20260804"), R("소매", "양파", "양파", "1", "kg", "")]
        with tempfile.TemporaryDirectory() as t:
            r = Path(t); [st.write_json(r / "h" / i / "2026.json", {"2026-12-30": {"1": v}, "2026-12-31": {"1": v}}) for i, v in (("08-04", {"13": [10, 170000], "31": [10, 1]}), ("10-01", {"04": [100, 40000], "08": [1, 9999]}), ("11-01", {"01": [1, 1]}), ("12-01", {"01": [1, 1]}))]
            o, days = retail.build(rows, r, datetime.date(2027, 1, 1), {"08-04-13": {"ret": {"u": "kg", "v": {"2026-12-14": 30000, "2026-12-15": 31000, "2026-12-31": 1}}, "who": {"u": "포기", "v": {"2026-12-14": 9}}}}); o = {x["id"]: x for x in o["rows"]}
            self.assertEqual(days["08-04-13"], {"ret": {"u": "kg", "v": {"2026-12-14": 30000, "2026-12-15": 31000, "2026-12-31": 26290.0}}, "who": {"u": "kg", "v": {"2026-12-31": 22030.0}}}, "같은 날은 새 값, 단위가 바뀌면 앞선 것은 버린다")
            self.assertEqual(o["08-04-13"]["t"], {"from": "2026-12-14", "a": [None, None, 17000], "w": [None, None, 22030], "r": [30500, None, 26290], "u": {"w": "kg", "r": "kg"}})
            self.assertEqual(sorted(o), ["08-04-13", "10-01-00"]); a, b = o["08-04-13"], o["10-01-00"]
            self.assertEqual((a["ret"]["p"], a["ret"]["u"], a["who"]["p"], a["box"], a["auc"]["p"], a["auc"]["n"]), (26290.0, "kg", 22030.0, 2.0, 17000.0, 2)); self.assertEqual((a["ret"]["m"], "y" in a["ret"]), (29906.0, False)); self.assertEqual((b["ret"], b["who"]["p"], b["who"]["u"], b["auc"]["p"]), ({"p": 3325.0, "u": "포기", "d": "2026-12-31", "g": "상품"}, 635.0, "kg", 400.0))
            (r / "retail.json").write_text("앞선 값", encoding="utf-8")
            for bad in (mock.Mock(side_effect=st.ApiError("x")), mock.Mock(return_value=rows)):
                with mock.patch.object(retail, "fetch", bad): self.assertIn("앞선 값 유지", retail.update(r)); self.assertEqual((r / "retail.json").read_text(encoding="utf-8"), "앞선 값")
    def test_nothing_to_compare(self): self.assertIsNone(bh.compare({}, {self.K("대"): [1, 1, 1]})["same"])


class Board(unittest.TestCase):
    """첫 화면의 전국 현황판"""
    X = lambda self, amount, kg, n=10, nokg=0, m="110001": [amount, kg, n, nokg, m]
    def test_missing_corp_is_not_a_decline(self):
        now = {"08-04": {"A": self.X(110, 10)}, "12-01": {"A": self.X(50, 5)}}; before = {"08-04": {"A": self.X(100, 10), "B": self.X(900, 90)}, "71-01": {"B": self.X(30, 3)}}
        b = bh.board({"08-04": {"skip": None, "same": 3.0}, "12-01": {"skip": "직전 거래일에 경매 없음", "same": None}}, now, before)
        self.assertEqual((b["amount"], b["kg"], b["items"], b["both"], b["corps_before"]), (160, 15, 2, 1, 2)); self.assertEqual(b["chg"], {"amount": 60.0, "kg": 50.0, "trades": 100.0, "items": 1})
        self.assertEqual((b["up"], b["down"], b["flat"], b["none"]), (1, 0, 0, 1)); g = {x["key"]: x for x in b["groups"]}; self.assertEqual(g["fruit"]["chg"]["amount"], 10.0); self.assertIsNone(g["sea"]["chg"]["amount"])
        for k in ("amount", "kg", "trades", "items", "nokg", "none"): self.assertEqual(sum(x[k] for x in b["groups"]), b[k], k)
    def test_no_previous_day(self): self.assertIsNone(bh.board({"08-04": {"skip": "직전 거래일에 경매 없음", "same": None}}, {"08-04": {"A": self.X(1, 1)}}, {})["chg"])
    def test_groups(self): self.assertEqual([bh.group_of(i) for i in ("06-01", "12-01", "71-01", "76-02", "17-01", "05-01", "19-01", "16-01", "26-01", "93-01")], ["fruit", "veg", "sea", "sea", "mush", "grain", "herb", "etc", "etc", "sea"])

class Explain(unittest.TestCase):
    def r(self, name, b, c, dim="법인"): return {"구분": dim, "이름": name, "B_금액": b, "C_금액": c, "B_행": int(b > 0), "C_행": int(c > 0)}
    def test_difference_splits_into_five_parts_with_zero_residual(self):
        # 2026-12-23 실제 값: 정산에 없는 여섯 곳, 원천에 없는 한 곳, 금액이 다른 광주원협 한 곳
        gone = [263544139, 261742023, 251170436, 98019000, 12889500, 6243130]; rows = [self.r(f"가{i}", 0, x) for i, x in enumerate(gone)] + [self.r("대전중앙청과", 631493670, 0), self.r("광주원협", 882953850, 881044450), self.r("같은곳", 500, 500)]
        e = rs.explain([self.r("전국", sum(x["B_금액"] for x in rows), sum(x["C_금액"] for x in rows), "전국")] + rows)
        self.assertEqual((e["차이"]["원천에만"], e["차이"]["정산에만"], e["차이"]["금액이 다름"], e["전체 차이"], e["잔여"]), (893608228, -631493670, -1909400, 260205158, 0)); self.assertEqual(len(e["법인"]["금액이 같음"]), 1)
    def test_unexplained_rest_is_not_hidden(self): self.assertEqual(rs.explain([self.r("전국", 100, 170, "전국"), self.r("가", 100, 150)])["잔여"], 20)
    def test_real_tables_have_no_residual(self):
        got = list((Path(__file__).resolve().parent.parent / "research/phase4-development/data").glob("reconcile_2026-12-*.csv"))
        if not got: self.skipTest("비교표 없음")
        num = lambda v: int(float(v or 0))
        for p in got:
            with open(p, encoding="utf-8-sig", newline="") as o: t = [{**x, **{k: num(x[k]) for k in ("B_금액", "C_금액", "B_행", "C_행")}} for x in csv.DictReader(o)]
            self.assertEqual(rs.explain(t)["잔여"], 0, p.name)

class CallBook(unittest.TestCase):
    def test_both_collectors_share_one_book(self):
        with tempfile.TemporaryDirectory() as t, mock.patch.object(st, "ROOT", Path(t)), mock.patch.object(st, "http_page", lambda *a: (0, [])), mock.patch.object(collect.time, "sleep", lambda s: None):
            co.Budget("origin", 9, 99, 0).spend(); n = collect.CALLS; collect.call_retry(DAY, MK, 1); self.assertEqual(collect.CALLS, n + 1); self.assertEqual(list(st.read_json(Path(t) / "checkpoints/budget.json").values()), [{"origin": 1, "sale": 1}])
    def test_no_storage_no_book(self):
        with mock.patch.object(st, "ROOT", Path("없는/폴더")): st.count_call("sale"); self.assertFalse(Path("없는").exists())

class Operations(unittest.TestCase):
    def setUp(self):
        t = tempfile.TemporaryDirectory(); self.addCleanup(t.cleanup); self.t = Path(t.name)
        p = mock.patch.object(st, "ROOT", self.t / "저장소"); p.start(); self.addCleanup(p.stop)
    def test_limit_reply_is_recorded_without_the_key(self):
        with mock.patch.object(st, "key", lambda: "비밀+키="): st.note_limit("sale", 429, {"Retry-After": "60", "X": "비밀+키=", "Set-Cookie": "a"}, "초과 비밀+키= %EB%B9%84%EB%B0%80%2B%ED%82%A4%3D")
        s = (st.ROOT / "logs" / "limits.jsonl").read_text(encoding="utf-8"); self.assertIn("Retry-After", s); self.assertIn("초과", s)
        for x in ("비밀", "%EB%B9%84", "Set-Cookie"): self.assertNotIn(x, s)
    def test_failed_run_is_recorded(self):
        with mock.patch.object(daily_origin, "work", side_effect=OSError("디스크")), self.assertRaises(OSError): daily_origin.main([])
        self.assertEqual(st.read_json(st.ROOT / "checkpoints" / "daily_last.json")["exit"], 9); self.assertIn("디스크", (st.ROOT / "logs" / "daily_runs.jsonl").read_text(encoding="utf-8"))
        with mock.patch.object(daily_origin, "work", return_value=(0, {"days": {}})): self.assertEqual(daily_origin.main([]), 0)
        with mock.patch.object(ops, "task_state", lambda: {"registered": False}): self.assertIn("성공", ops.status(datetime.date(2026, 1, 10))["원천정보(이 컴퓨터가 받음)"]["마지막 하루 작업"])
    def test_status_separates_whole_partial_and_missing_days(self):
        for d, m in (("2026-01-08", {c: {"state": "ok"} for c in st.MARKETS}), ("2026-01-09", {MK: {"state": "ok"}})): st.write_json(st.manifest_path("origin", d), {"markets": m})
        with mock.patch.object(ops, "task_state", lambda: {"registered": False}): s = ops.status(datetime.date(2026, 1, 11))["원천정보(이 컴퓨터가 받음)"]
        self.assertEqual((s["마지막으로 온전히 받은 날"], s["일부 시장만 받은 날"]), ("2026-01-08", ["2026-01-09"])); self.assertIn("2026-01-10", s["최근 14일 중 안 받은 날"]); self.assertNotIn("2026-01-09", s["최근 14일 중 안 받은 날"])
    def test_public_files_are_checked(self):
        out = self.t / "화면"; self.assertTrue(ops.check_public(out)); f = out / "d" / "a" / "2026-01-08.json"
        st.write_json(out / "index.json", {"days": {"2026-01-08": {}}, "items": {"a": {"days": {"2026-01-08": []}}}}); st.write_json(out / "home.json", {"day": "2026-01-08"}); self.assertIn("파일 없음", ops.check_public(out)[0])
        st.write_json(f, {"p": []}); self.assertEqual(ops.check_public(out), []); st.write_json(f, {list(bp.FORBIDDEN)[0]: 1}); self.assertIn("공개하면 안 되는", ops.check_public(out)[0])
    def test_backup_folder_and_restored_answers(self):
        with mock.patch.dict(os.environ, {"NONGSAN_BACKUP": ""}):
            self.assertIsNone(backup.folder()); st.write_json(st.ROOT / "settings.json", {"backup": "D:/x"}); self.assertEqual(backup.folder(), "D:/x")
        data = st.encode([row(1), row(2)]); st.write_bytes(st.raw_path("origin", DAY, MK), data); st.write_json(st.manifest_path("origin", DAY), {"markets": {MK: {"rows": 2, "sha256": st.sha(data), "state": "ok"}}}); b = self.t / "백업"
        backup.save(b); self.assertEqual(ops.check_backup(b)[0], []); st.write_bytes(st.raw_path("origin", DAY, MK), st.encode([row(1)])); self.assertIn("다른 날", ops.check_backup(b)[0][0])


class Reconcile(unittest.TestCase):
    def test_verdicts(self):
        v = lambda a, bg, b, c, d, hb=True: rs.verdict(a, bg, b, c, d, hb, True)
        self.assertEqual(v(1000, 1000, 1000, 1000, 1000), "일치"); self.assertIn("미확인", v(0, 0, 0, 1000, 1000, False)); self.assertIn("정산 API에 지금도 없음", v(0, 0, 0, 1000, 1000))
        self.assertIn("저장본이 옛 자료", v(0, 1000, 1000, 1000, 1000)); self.assertIn("원천이 수집 뒤 정정됨", v(1000, 1000, 1000, 500, 1000))

    def test_fetch_resumes_after_limit(self):
        n = []
        def f(source, day, mk, page, size):
            n.append((source, mk))
            if source == "sale" and len(n) == 3: raise st.RateLimited("한도")
            return 1, [row(1, whsl_mrkt_cd=mk)]
        self.assertEqual(rs.fetch([DAY], "t", 99, f, lambda s: None), 3); self.assertIsNone(rs.snapshot("sale", DAY, "t")[0]); self.assertEqual(len(rs.snapshot("origin", DAY, "t")[0]), 33)
        n.clear(); n.extend([0] * 9); self.assertEqual(rs.fetch([DAY], "t", 99, f, lambda s: None), 0); self.assertEqual(len(n) - 9, 31)       # 받은 두 시장은 건너뛴다


class SaleCollector(unittest.TestCase):
    """기존 정산정보 수집: 임시 폴더에서만 시험한다"""
    def setUp(self):
        self.t = tempfile.TemporaryDirectory(); d = Path(self.t.name); self.d = d
        for p in (mock.patch.object(collect, "DATA", d), mock.patch.object(bc, "OUT", d), mock.patch.object(bc, "MARKETS", ["110001", "110008"]),
                  mock.patch.object(collect, "MIN_ROWS", 2), mock.patch.object(collect.time, "sleep", lambda s: None)): p.start(); self.addCleanup(p.stop)
        self.addCleanup(self.t.cleanup)
    def run_day(self, *replies, **k):
        f = pages(*replies)
        with mock.patch.object(st, "http_page", lambda s, d, c, p, n, sel=None: f(s, d, c, p, n)): return collect.run_day(DAY, **k)
    def sale(self, i=1, **k): return {**row(i, **k), "hgprc": "40000", "lwprc": "40000"}
    def read(self, p): return json.loads((self.d / p).read_text(encoding="utf-8"))

    def test_partial_failure_keeps_old_and_corrections_remove_items(self):
        a, b, c = self.sale(1), self.sale(2), self.sale(3, gds_mclsf_cd="05")
        self.assertTrue(self.run_day((2, [a, b]), (1, [c]))); old = (self.d / f"daily/{DAY}.json").read_bytes()
        self.assertFalse(self.run_day((2, [a, b]), *[st.ApiError("끊김")] * 6))
        self.assertEqual((self.d / f"daily/{DAY}.json").read_bytes(), old); self.assertEqual(self.read("collect_status.json")[DAY]["state"], "partial")
        self.assertFalse(self.run_day((2, [a, b]), (0, []))); self.assertEqual(self.read("collect_status.json")[DAY]["state"], "suspect")
        self.assertTrue(self.run_day((2, [a, b]), (1, [self.sale(3)])))                         # 05 품목이 정정으로 사라짐
        self.assertEqual(self.read("items/08-05.json")["days"], {}); self.assertIn("changed_at", self.read("collect_status.json")[DAY])
        self.assertEqual(bc.write()["items"], 1)

    def test_vanished_corp_keeps_old_copy(self):
        a, b = self.sale(1), self.sale(2, corp_nm="중앙청과㈜"); other = (2, [self.sale(3, whsl_mrkt_cd="110008"), self.sale(4, whsl_mrkt_cd="110008")])
        self.assertTrue(self.run_day((2, [a, b]), other)); old = (self.d / f"daily/{DAY}.json").read_bytes()
        self.assertFalse(self.run_day((1, [a]), other)); s = self.read("collect_status.json")[DAY]
        self.assertEqual((self.d / f"daily/{DAY}.json").read_bytes(), old); self.assertEqual(s["state"], "suspect"); self.assertIn("법인 사라짐", s["why"][0])

    def test_partial_day_is_stored_apart(self):
        self.assertFalse(self.run_day((2, [self.sale(1), self.sale(2)]), *[st.ApiError("끊김")] * 6))
        self.assertFalse((self.d / "daily").exists()); self.assertEqual(self.read(f"partial/{DAY}.json")["missing_markets"], ["110008"])
        self.assertTrue(self.run_day((2, [self.sale(1), self.sale(2)]), (1, [self.sale(3, whsl_mrkt_cd="110008")]))); self.assertFalse((self.d / f"partial/{DAY}.json").exists())

    def test_repeated_loss_needs_approval(self):
        a, b = self.sale(1), self.sale(2, corp_nm="중앙청과㈜"); other = (2, [self.sale(3, whsl_mrkt_cd="110008"), self.sale(4, whsl_mrkt_cd="110008")]); go1 = lambda **k: self.run_day((1, [a]), other, **k)
        self.run_day((2, [a, b]), other); old = (self.d / f"daily/{DAY}.json").read_bytes()
        for n in range(6): self.assertFalse(go1())
        self.assertEqual((self.d / f"daily/{DAY}.json").read_bytes(), old); self.assertIn("법인 사라짐", self.read(f"quarantine/{DAY}.json")["reasons"][0])
        self.assertTrue(go1(approve="확인함")); self.assertNotEqual((self.d / f"daily/{DAY}.json").read_bytes(), old); self.assertFalse((self.d / f"quarantine/{DAY}.json").exists()); self.assertEqual(self.read("collect_status.json")[DAY]["approved"][0]["reason"], "확인함")

    def test_first_day_missing_corp_is_published_with_a_warning(self):
        cover = {f"2019-12-{n}": {"110001|서울청과㈜": [4e5, 20], "110001|중앙청과㈜": [4e5, 20], "110008|서울청과㈜": [4e5, 20]} for n in range(20, 28)}
        for d in cover: collect.st.write_json(self.d / f"daily/{d}.json", {})
        collect.st.write_json(self.d / "coverage/2019-12.json", cover); self.assertTrue(self.run_day((2, [self.sale(1), self.sale(2)]), (1, [self.sale(3, whsl_mrkt_cd="110008")])))
        t = self.read("collect_status.json")[DAY]["trust"]; self.assertEqual((t["national"], list(t["markets"])), ("MISSING", ["110001"]))

    def test_same_page_twice_is_an_error(self):
        p = (4, [self.sale(1), self.sale(2)]); self.assertFalse(self.run_day(p, p, (0, []))); self.assertEqual(self.read("collect_status.json")[DAY]["state"], "partial")

    def test_rerun_changes_no_data_file(self):
        r = ((2, [self.sale(1), self.sale(2)]), (1, [self.sale(3, whsl_mrkt_cd="110008")])); self.run_day(*r)
        snap = lambda: {p: p.read_bytes() for p in self.d.rglob("*.json") if "status" not in p.name}; a = snap(); self.run_day(*r); self.assertEqual(snap(), a)

    def test_rate_limit_is_not_retried(self):
        f = pages(st.RateLimited("한도"))
        with mock.patch.object(st, "http_page", lambda s, d, c, p, n, sel=None: f(s, d, c, p, n)), self.assertRaises(st.RateLimited): collect.run_day(DAY)
        self.assertEqual(len(f.calls), 1)

    def test_few_rows_not_called_holiday(self):
        self.assertTrue(self.run_day((1, [self.sale(1)]), (0, []))); self.assertEqual(self.read("collect_status.json")[DAY]["state"], "sparse"); self.assertFalse((self.d / "daily").exists())

    def test_gram_rows_become_kg(self):
        g = self.sale(1, unit_nm="g", unit_cd="11", unit_qty="500.000", qty="4", scsbd_prc="5000", unit_tot_qty="2.000", hgprc="5000"); g.update(hgprc="5000", lwprc="5000")
        v = collect.aggregate([g])["08-04"]; self.assertEqual((v["u"], v["q"], v["a"], v["hi"]), ("kg", 2.0, 20000, 10000))


class Catalog(unittest.TestCase):
    def test_unknown_and_retired_codes_stay(self):
        old = {"bundles": [{"groups": [{"code": "06", "name": "과실류", "items": [{"id": "06-99", "name": "옛과일", "subs": []}]}]}]}
        c = bc.build({"06|01|00": {"n": ["과실류", "사과", "사과"]}}, {"06-01": ["2026-01-01"], "06-99": ["2020-01-01"], "ZZ-01": ["2026-01-02"]}, old)
        names = {i["id"]: i["name"] for b in c["bundles"] for g in b["groups"] for i in g["items"]}
        self.assertEqual((names["06-99"], c["items"], c["unclassified"]), ("옛과일", 3, ["06-99", "ZZ-01"])); self.assertIn("ZZ-01", names)

    def test_master_history(self):
        m = bc.merge_master({"a": {"n": ["옛"], "since": "1"}, "b": {"n": ["그대로"], "since": "1"}}, {"a": ["새"]}, "2")
        self.assertEqual((m["a"]["was"], m["b"]["gone"]), ([["2", ["옛"]]], "2"))

    def test_every_traded_item_is_listed(self):
        c = json.loads((ROOT / "data/catalog.json").read_text(encoding="utf-8")); ids = {i["id"] for b in c["bundles"] for g in b["groups"] for i in g["items"]}
        for p in (ROOT / "data/daily").glob("*.json"): self.assertEqual(set(json.loads(p.read_text(encoding="utf-8"))) - ids, set(), p.stem)
        self.assertEqual({p.stem for p in (ROOT / "data/items").glob("*.json")} - ids, set())

if __name__ == "__main__":
    unittest.main()
