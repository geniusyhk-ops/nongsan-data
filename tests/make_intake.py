"""거래자료 가져오기 시험 파일(엑셀·CSV·손상·암호 PDF)을 만든다. 사람·가게·거래는 모두 지어낸 값이다.
사용: python tests/make_intake.py            엑셀·CSV
      python tests/make_intake.py lock <원본.pdf> <pypdf 폴더>   암호 PDF·손상 PDF (pypdf 필요)
사진과 PDF는 tests/make_intake.cjs가 만든다."""
import datetime, sys
from pathlib import Path
D = Path(__file__).parent / "fixtures/intake"; D.mkdir(exist_ok=True)
if sys.argv[1:2] == ["lock"]:
    sys.path.insert(0, sys.argv[3]); from pypdf import PdfReader, PdfWriter
    w = PdfWriter(); [w.add_page(p) for p in PdfReader(sys.argv[2]).pages]; w.encrypt("1234", algorithm="RC4-128"); w.write(str(D / "암호.pdf")); (D / "손상.pdf").write_bytes(Path(sys.argv[2]).read_bytes()[:900]); sys.exit()
from openpyxl import Workbook
def book(name, sheets):
    wb = Workbook(); wb.remove(wb.active)
    for title, rows, merges in sheets:
        ws = wb.create_sheet(title); [ws.append(list(r)) for r in rows]; [ws.merge_cells(m) for m in merges]
    wb.properties.created = wb.properties.modified = datetime.datetime(2026, 12, 26); wb.save(D / name)
N = None; d = datetime.datetime
book("거래명세서_병합.xlsx", [("12월 거래", [["가나청과 거래명세서"] + [N] * 7, ["작성일: 2026-12-20", N, N, "공급자: 가나농산", N, N, N, N], [], ["일자", "품목", N, "수량", "단가", "공급가액", "세액", "합계"], [N, "품명", "규격", N, N, N, N, N],
    [d(2026, 12, 20), "사과", "10kg상", 5, 30000, 150000, 0, 150000], [N, "딸기", "2kg특34개", 10, 20000, 200000, 0, 200000], ["소계", N, N, 15, N, 350000, 0, 350000], [], [d(2026, 12, 21), "사과", "10kg상", 2, 31000, 62000, 0, 62000], ["총합계", N, N, 17, N, 412000, 0, 412000]], ["A1:H1", "A4:A5", "B4:C4", "D4:D5", "E4:E5", "F4:F5", "G4:G5", "H4:H5", "A6:A7"])])
book("여러시트.xlsx", [("표지", [["2026년 12월 매입 정리"], ["담당: 시험"]], []), ("매입", [["매입일자", "매입처", "상품명", "포장규격", "박스수", "매입단가", "매입금액"], ["2026-12-20", "다라상회", "사과", "10kg", 3, "28,000원", "84,000원"], ["2026-12-20", "다라상회", "딸기(설향)", "500g", 20, 6000, 120000]], []), ("판매", [["판매일자", "판매처", "상품명", "판매수량", "판매단가", "판매금액"], ["2026-12-21", "마바마트", "사과", 2, 35000, 70000]], [])])
cs = "거래일시,거래처,품명,중량(kg),입수량,공급단가,공급가액,비고\r\n2026-12-20 09:10,다라상회,사과,10,5,\"30,000\",\"150,000\",\"쉼표, 있는 메모\"\r\n2026-12-20 09:12,다라상회,배,15,2,\"41,000\",\"82,000\",\"줄이\n바뀐 메모\"\r\n2026-12-21 10:00,마바유통,사과,10,\"1,200\",\"29,500\",\"35,400,000\",\r\n합계,,,,\"1,207\",,\"35,632,000\",\r\n"
(D / "매입_CP949.csv").write_bytes(cs.encode("cp949")); (D / "매입_UTF8BOM.csv").write_bytes(b"\xef\xbb\xbf" + cs.encode())
nh = [["실시간 경매현황"] + [N] * 6, ["검색조건: 일자[2026-12-11], 공판장[가락공판장(8808990000855)], 품목(품종)[딸기(설향)]"] + [N] * 6, [], [], ["경매시간", "산지", "품종", "규격/등급/과수", "수량", "경락가", "경매사"]] + [["2026-12-11 02:%02d:%02d" % (i // 6, i * 7 % 60), ["전라남도 담양군", "경상남도 거창군"][i % 2], "설향", ["2kg특34개", "2kg특35개", "1kg기형없음", "0.5kg특없음"][i % 4], i % 13 + 1, 5000 + i % 9 * 1000, "가*나"] for i in range(60)]
book("농협_실시간_익명.xlsx", [("실시간 경매현황", nh, ["A1:G1", "A2:G2"])])
print(*sorted(p.name for p in D.iterdir()), sep="\n")
