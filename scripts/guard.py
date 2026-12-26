"""받은 자료를 믿어도 되는지 가리는 규칙. 두 수집기(collect.py, collect_origin.py)가 함께 쓴다. API를 부르지 않는다.

자료 모양: corps = {"시장|법인": [금액, 물량 또는 행 수]}

1) 이미 정상본이 있는 날: risk()
   같음·소규모 정정(5% 이하)·일반 변경(절반 미만 감소) → 반영한다. 이전 내용은 이력에 남는다.
   중대(시장·법인 소실, 금액이나 물량 절반 이하, 빈 응답, 다른 날과 같은 응답) → 격리한다.
   중대한 응답은 몇 번을 반복해도 자동으로 받아들이지 않는다. 제공기관의 오류도 며칠씩 똑같이 이어질 수 있기 때문이다.
2) 처음 받는 날: assess()
   앞선 같은 요일(3일 이상 있을 때) 또는 최근 거래일(5일 이상)과 견줘 시장마다 상태를 매기고, 전국 상태는 따로 낸다.
   휴장·계절·실제 감소일 수 있으므로 자료를 버리지 않고 상태로만 알린다."""
import collections, datetime
import origin_store as st

TRUST = {"FAILED": "수집 실패", "MISSING": "일부 누락 의심", "REVIEW": "검증 필요", "PENDING": "정정 대기", "OK": "정상 확인"}      # 무거운 순서
MINOR, HALF = 0.05, 0.5

def by_market(corps):
    out = collections.defaultdict(lambda: [0, 0])
    for k, v in corps.items(): t = out[k.split("|")[0]]; t[0] += v[0]; t[1] += v[1]
    return dict(out)

def risk(old, new):
    """(등급, 이유 목록). 등급: same, minor, normal, major"""
    if old == new: return "same", []
    a, b, why, change = by_market(old), by_market(new), [], 0
    if old and not new: return "major", ["빈 응답"]
    name = lambda m: st.MARKETS.get(m, m)
    for m, (amt, qty) in a.items():
        if m not in b: why.append(f"시장 사라짐 {name(m)}"); continue
        why += [f"법인 사라짐 {name(m)} {k.split('|')[1]}" for k in old if k.split("|")[0] == m and k not in new]
        for label, x, y in (("금액", amt, b[m][0]), ("물량", qty, b[m][1])):
            if x > 0 and y <= x * HALF: why.append(f"{label} 절반 이하 {name(m)} {x:,.0f}→{y:,.0f}")
            if x > 0: change = max(change, abs(y / x - 1))
    if why: return "major", why
    return ("minor" if change <= MINOR and set(old) == set(new) else "normal"), [f"시장별 최대 변화 {change * 100:.1f}%"]

def baseline(day, past):
    """견줄 날들. 같은 요일이 3일 이상이면 그것만, 아니면 최근 10거래일(5일 이상일 때)"""
    days = sorted(d for d, c in past.items() if d < day and c); wd = datetime.date.fromisoformat(day).weekday()
    same = [d for d in days if datetime.date.fromisoformat(d).weekday() == wd][-8:]
    return (same, "같은 요일") if len(same) >= 3 else (days[-10:], "최근 거래일") if len(days) >= 5 else ([], "")

def assess(day, new, past, failed=(), checked_at=None):
    """처음 받은 날의 상태. past = {날짜: corps}. {"national": 코드, "text", "baseline", "markets": {시장: {"state", "reasons"}}}"""
    ref, kind = baseline(day, past); now, out, absent = by_market(new), {}, {}; hist = {d: by_market(past[d]) for d in ref}
    settled = checked_at and st.settled(day, checked_at); usual = collections.Counter(m for h in hist.values() for m in h)
    for m in st.MARKETS:
        opened = [d for d in ref if m in hist[d]]; why, state = [], None
        if m in failed: state = "FAILED"; why = ["받지 못함"]
        elif m not in now:
            if ref and usual[m] >= len(ref) * 0.8: state = "REVIEW"; why = [f"{kind} {len(ref)}일 중 {usual[m]}일 거래가 있던 시장인데 0건. 휴장인지 누락인지 모름"]
            else: continue                               # 원래 자주 쉬는 시장
        else:
            c = collections.Counter(k for d in opened for k in past[d] if k.split("|")[0] == m)
            gone = [k.split("|")[1] for k, n in sorted(c.items()) if len(opened) >= 3 and n >= len(opened) * 0.8 and k not in new]
            if gone: state = "MISSING"; absent[m] = gone; why.append("평소 있던 법인 없음: " + ", ".join(gone))
            for i, label in ((0, "금액"), (1, "물량")):
                if len(opened) >= 3 and (mid := sorted(hist[d][m][i] for d in opened)[len(opened) // 2]) > 0 and now[m][i] < mid * HALF:
                    state = state or "REVIEW"; why.append(f"{label}이 {kind} 중앙값의 {now[m][i] / mid * 100:.0f}%")
            if not state: state = "OK" if settled else "PENDING"
        out[m] = {"state": state, "reasons": why}
    states = {v["state"] for v in out.values()}
    national = "FAILED" if not new and failed else "MISSING" if states & {"FAILED", "MISSING"} else "REVIEW" if "REVIEW" in states or not ref else "PENDING" if "PENDING" in states else "OK"
    return {"national": national, "text": TRUST[national], "baseline": f"{kind} {len(ref)}일" if ref else "견줄 앞선 자료가 모자람", "baseline_days": len(ref), "absent": absent, "markets": out}
