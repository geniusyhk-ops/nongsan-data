"""조회 결과의 자료 상태를 항목별로 따로 평가한다. 종합점수나 정확도 %는 만들지 않는다.

상태는 하나만 고르지 않고 해당하는 것을 모두 flags에 담고, 가장 무거운 것을 status로 내세운다.
기준값(정책): 표본 30건·100건은 비율의 오차가 약 ±18%p·±10%p가 되는 지점, 정정 대기는 정산일부터 8일(origin_store.SETTLE_DAYS),
REVIEW_SHIFT는 취소 해석에 따라 평균이 이만큼 넘게 움직이면 사람이 봐야 한다고 정한 값이다. 통계적 근거가 있는 경계는 아니다.
가격 편차(dispersion)는 시장의 성질이지 오류가 아니므로 상태를 바꾸지 않는다."""
import collections
from decimal import Decimal
import origin_store as st, cancel_links as cl

STATUS = {"NOT_COMPARABLE": "비교 불가", "INCOMPLETE": "자료 불완전", "REVIEW": "검증 필요", "PENDING": "정정 대기", "REFERENCE": "참고용", "COMPARABLE": "비교 가능"}   # 무거운 순서
REVIEW_SHIFT = Decimal("0.01")
SPEC = {"variety": "품종", "grade": "등급", "size": "크기", "pack": "포장"}     # 섞이면 같은 물건끼리의 비교가 아니다
SCOPE = {"date": "거래일", "market": "시장", "corp": "법인", "origin": "산지", "trade_type": "거래방식"}

def valid(rows):
    """가격 비교에 쓰는 유효 거래: 수량>0, 단가>0, 취소된 것으로 추정하지 않은 행"""
    return [x for x in rows if (x["qty"] or 0) > 0 and (x["price"] or 0) > 0 and not x["presumed"]]

def avg(pairs):
    q = sum((b for _, b in pairs), Decimal(0)); return sum((a for a, _ in pairs), Decimal(0)) / q if q > 0 else None

def cancel_shift(rows):
    """취소 해석을 바꿨을 때 유효 거래 평균(원/kg, 안 되면 원/상자)이 움직이는 최대 비율.
    가: 추정 취소를 하나도 빼지 않음  나: 추정 취소를 빼고, 연결하지 못한 음수도 전부 이 안의 거래를 취소한 것으로 봄"""
    w = "weight_kg" if all(x["weight_kg"] is not None for x in rows) else "qty"
    base = avg([(x["amount"], x[w]) for x in valid(rows)])
    if not base: return None
    a = avg([(x["amount"], x[w]) for x in rows if (x["qty"] or 0) > 0 and (x["price"] or 0) > 0])
    b = avg([(x["amount"], x[w]) for x in valid(rows) + [x for x in rows if x["cancel"] in cl.UNRESOLVED]])
    return max(abs(v / base - 1) for v in (a, b) if v is not None)

def evaluate(rows, ctx=None, cond=None, today=None):
    """rows: 조건으로 고른 행(음수 포함). ctx: aggregate_origin.load_range가 준 수집 상태. cond: 사용자가 지정한 조건 이름들."""
    p, today, cond = valid(rows), today or st.now().date().isoformat(), set(cond or ())
    dims, hits = {}, []
    def put(dim, code, text, status=None, **value):
        dims.setdefault(dim, []).append({"code": code, "text": text, **value})
        if status: hits.append(status)
    n = len(p)
    if not n: put("sample", "SAMPLE_NONE", "유효 거래 없음", "NOT_COMPARABLE", trades=0)
    else: put("sample", *(("SAMPLE_SMALL", f"표본 작음 {n}건", "REFERENCE") if n < 30 else ("SAMPLE_MID", f"표본 보통 {n}건") if n < 100 else ("SAMPLE_LARGE", f"표본 많음 {n:,}건")), trades=n)
    if n:
        q = sum(x["qty"] for x in p); top = max(x["qty"] for x in p) / q; kg = sum(x["weight_kg"] or 0 for x in p)
        put("volume", *(("VOLUME_CONCENTRATED", f"거래 한 건이 물량의 {top * 100:.0f}%") if top > Decimal("0.5") else ("VOLUME_SPREAD", f"{q:,.0f}상자")), boxes=q, weight_kg=kg, top_trade_share=top)

    # 수집 완전성과 법인 누락: 조건에 시장이 있으면 그 시장만 본다
    if ctx is None: put("completeness", "COLLECT_UNKNOWN", "수집 상태를 확인하지 않음", "REVIEW")
    else:
        mk = {x["market"] for x in rows} if "market" in cond else set(st.MARKETS)
        bad = {d: {m: v for m, v in ms.items() if m in mk and v not in ("ok", "empty", "closed")} for d, ms in ctx["markets"].items()}
        bad = {d: v for d, v in bad.items() if v}
        if bad: put("completeness", "COLLECT_PARTIAL", "받지 못한 시장: " + ", ".join(f"{d} {st.MARKETS[m]}" for d, v in bad.items() for m in list(v)[:5]), "INCOMPLETE", missing=bad)
        else: put("completeness", "COLLECT_OK", "대상 시장을 모두 확인함")
        gone = [f"{d} {st.MARKETS[m]} {name}" for d, ms in ctx["absent"].items() for m, names in ms.items() if m in mk for name in names] if "corp" not in cond else []
        if gone: put("coverage", "CORP_ABSENT", "평소 있던 법인이 없음(휴업인지 누락인지 모름): " + ", ".join(gone[:5]) + (f" 외 {len(gone) - 5}곳" if len(gone) > 5 else ""), "REVIEW", corps=gone)
        else: put("coverage", "CORP_OK", "평소 있던 법인이 모두 있음" if ctx["baseline_days"] >= 3 else f"비교할 앞선 자료가 {ctx['baseline_days']}일뿐이라 법인 누락을 판단하지 못함", None if ctx["baseline_days"] >= 3 else "REFERENCE")

    c = collections.Counter(x["cancel"] for x in rows if (x["qty"] or 0) < 0); un = sum(c[k] for k in cl.UNRESOLVED); gone = sum(x["presumed"] for x in rows); shift = cancel_shift(rows) if n else None
    if not c and not gone: put("cancellation", "CANCEL_NONE", "취소·정정 흔적 없음")
    else:
        text = f"음수 {sum(c.values())}건, 취소로 추정해 뺀 거래 {gone}건" + (f", 연결하지 못한 음수 {un}건" if un else "") + (f". 해석에 따라 평균이 최대 {shift * 100:.2f}% 움직임" if shift is not None else "")
        put("cancellation", "CANCEL_UNRESOLVED" if un else "CANCEL_PRESUMED", text, "REVIEW" if shift is not None and shift > REVIEW_SHIFT else None, by_state=dict(c), removed=gone, avg_shift=shift)

    mixed = [k for k in (*SPEC, *SCOPE) if len({x[k] for x in p}) > 1]; spec = [k for k in mixed if k in SPEC]
    if spec: put("conditions", "COND_MIXED", "섞인 규격: " + ", ".join(SPEC[k] for k in spec), "REFERENCE", mixed=mixed)
    else: put("conditions", "COND_SAME", "품종·등급·크기·포장이 모두 같음" + (". 합친 범위: " + ", ".join(SCOPE[k] for k in mixed) if mixed else ""), mixed=mixed)

    days = sorted({x["date"] for x in rows})
    if days:
        wait = [d for d in days if not st.settled(d, today)]
        if wait: put("freshness", "PENDING", f"{wait[0]}부터 정정될 수 있는 기간(8일)이 지나지 않음", "PENDING", latest=days[-1])
        else: put("freshness", "SETTLED", f"마지막 거래일 {days[-1]}", latest=days[-1])

    packs = {(x["unit"], x["unit_qty"]) for x in p}; nokg = sum(x["pack_kg"] is None for x in p)
    if nokg == n and n and len(packs) > 1: put("unit", "UNIT_MIXED", "단위가 섞였고 kg으로 바꿀 수 없음", "NOT_COMPARABLE")
    elif nokg: put("unit", "UNIT_NO_KG", f"kg으로 바꿀 수 없는 거래 {nokg}건", "REFERENCE" if nokg < n else None)
    elif n: put("unit", "UNIT_OK" if len(packs) == 1 else "UNIT_KG_ONLY", "상자 무게가 모두 같음" if len(packs) == 1 else f"상자 무게 {len(packs)}종이라 kg당 값만 비교 가능")
    if n and len(packs) == 1:
        pr = sorted(x["price"] for x in p); put("dispersion", "SPREAD", f"최저 {pr[0]:,.0f}원 ~ 최고 {pr[-1]:,.0f}원. 가격 편차이며 오류가 아님")
    wrong = [f"{k} {v}건" for k, v in collections.Counter(f for x in rows for f in x["flags"]).items() if k in ("금액불일치", "총물량불일치")]
    if wrong: put("values", "VALUE_MISMATCH", ", ".join(wrong), "REVIEW" if any(f in x["flags"] for x in p for f in ("금액불일치", "총물량불일치")) else None)
    odd = sum(x["cancel"] == "UNKNOWN" for x in rows)
    if odd: put("values", "ZERO_ROWS", f"수량 0 또는 단가 0인 행 {odd}건(의미 미확인)을 가격 비교에서 뺌")
    flags = [k for k in STATUS if k in hits] or ["COMPARABLE"]
    return {"status": flags[0], "status_text": STATUS[flags[0]], "flags": flags, "dims": dims,
            "reasons": [v["text"] for d in ("completeness", "coverage", "values", "cancellation", "freshness", "sample", "conditions", "unit") for v in dims.get(d, [])
                        if v["code"] not in ("COLLECT_OK", "CORP_OK", "CANCEL_NONE", "SETTLED", "SAMPLE_LARGE", "SAMPLE_MID", "COND_SAME", "UNIT_OK")]}
