"""출하일지 가져오기 시험용 파일을 만들고(지어낸 값), 화면이 내보낸 엑셀을 따로 열어 합을 확인한다.
사용: python -X utf8 tests/journal_xlsx.py make | sum <파일.xlsx>   (openpyxl 필요)"""
import csv, datetime, json, random, sys
from pathlib import Path
import openpyxl
FX = Path(__file__).resolve().parent / "fixtures"

def rows():
    r = random.Random(5); day = datetime.date(2025, 11, 20); out = []
    while day <= datetime.date(2026, 5, 29):
        if day.weekday() != 6 and r.random() < 0.55:
            corp = r.choice(["㈜중앙청과", "㈜중앙청과", "농협가락(공)", "서울청과㈜"]); base = r.randint(26, 46) * 1000
            for wt, g, k in ((2, "특", 1), (2, "상", .84), (2, "중", .66), (1, "특", .52), (1, "등외", .3)):
                if r.random() < 0.8: out.append((day, corp, wt, g, r.randint(2, 30), round(base * k / 500) * 500))
        day += datetime.timedelta(1)
    return out

def make():
    FX.mkdir(exist_ok=True); data = rows(); wb = openpyxl.Workbook(); ws = wb.active; ws.title = "출하장부"; ws.append(["우리 농장 출하 장부(지어낸 값)"]); ws.append([]); ws.append(["경락일자", "도매시장", "법인명", "품목", "품종", "무게", "등급", "수량", "낙찰가", "판매금액", "비고"])
    for i, (d, c, w, g, n, p) in enumerate(data): ws.append([d, "서울가락", c, "딸기", "설향", f"{w}kg", g, n, f"{p:,}" if i % 3 == 0 else p, n * p, ""])
    ws.append([datetime.date(2026, 5, 30), "서울가락", "㈜중앙청과", "딸기", "설향", "2kg", "특", "많이", 30000, None, "상자 수가 글자"]); ws.append([None, "서울가락", "㈜중앙청과", "딸기", "설향", "2kg", "특", 3, 30000, 90000, "날짜 없음"]); ws.append(["합계", None, None, None, None, None, None, sum(x[4] for x in data), None, sum(x[4] * x[5] for x in data)])
    wb.create_sheet("메모").append(["빈 시트"]); wb.save(FX / "출하기록_1년.xlsx")
    with open(FX / "출하기록_CP949.csv", "w", encoding="cp949", newline="") as o:
        w = csv.writer(o); w.writerow(["거래일", "시장", "법인", "품목", "품종", "중량", "등급", "상자", "단가"])
        for d, c, k, g, n, p in data[:40]: w.writerow([d.strftime("%Y.%m.%d"), "서울가락", c, "딸기", "설향", k, g, n, f"{p:,}원"])
    wb = openpyxl.Workbook(); ws = wb.active; ws.append(["경매일", "품목", "등급", "중량", "상자 수", "단가", "메모"]); ws.append(["2026-12-20", "딸기", "특", 2, 3, 1000, "x"]); c = ws["G2"]; c.value = '=HYPERLINK("http://example.invalid","x")'; c.data_type = "s"; wb.save(FX / "수식.xlsx")
    (FX / "깨진파일.xlsx").write_bytes(b"PK\x03\x04" + bytes(range(256)) * 4); (FX / "그림.csv").write_bytes(b"\x89PNG\r\n\x1a\n" + bytes(range(256))); (FX / "매크로.xlsm").write_bytes(b"PK\x03\x04")
    ships = {(d, c) for d, c, *_ in data}
    (FX / "ships_expected.json").write_text(json.dumps({"lines": len(data) + 3, "bad": 3, "ships": len(ships), "boxes": sum(x[4] for x in data), "amount": sum(x[4] * x[5] for x in data), "csv": 40}), encoding="utf-8")

if __name__ == "__main__":
    if sys.argv[1] == "make": make()
    else:
        ws = openpyxl.load_workbook(sys.argv[2]).active; h = [c.value for c in ws[1]]; i = h.index("금액"); assert not any(isinstance(c, str) and c.startswith("=") and ws.cell(1, 1).data_type == "f" for r in ws.iter_rows(values_only=True) for c in r); print(round(sum(r[i] or 0 for r in ws.iter_rows(min_row=2, values_only=True))))
