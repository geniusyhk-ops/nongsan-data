# 11단계: 거래자료 가져오기 (문자·표·엑셀·사진·PDF)

2026-12-26 로컬 개발과 시험 완료. 배포(푸시)는 사용자 승인 전이라 하지 않음.

- 구조: `journal/intake.js`(공통 인식, 화면과 무관) · `journal/scan.js`(사진·PDF, 필요할 때만 받음) · `journal/bring.js`(화면) · `journal/lib/ocr`, `journal/lib/pdf`(직접 올린 모듈)
- 출하가 아닌 거래는 `batches` 칸에 `kind: "거래자료"`로 저장. 저장소 판 번호는 올리지 않음
- 배포 묶음: `scripts/build_site.py`에 확장자 셋과 `'wasm-unsafe-eval'` 추가
- 시험: `tests/intake.test.cjs`, `tests/intake.cjs`(실제 브라우저), `tests/intake_ocr.cjs`(정확도), `tests/intake_real.cjs`(실제 파일이 있을 때만). 시험 자료는 `tests/make_intake.py`·`make_intake.cjs`가 만듦
- `tests/journal.cjs` 68행의 기대값을 바꿈: 1년치 엑셀의 "합계" 줄을 전에는 오류 줄로 셌고 이제는 합계 줄로 따로 셈. 저장되는 출하·상자·금액 기대값은 그대로

남은 일
- 사용자가 승인하면 푸시(곧 배포). 배포 뒤 실제 주소에서 사진·PDF 한 번씩 확인
- 실제 종이 명세서 사진으로 정확도 재기(사용자 자료 필요)
- `tests/live.cjs`의 폰 390 홈·시장 화면 흔들림(0.108, 기준 0.1)은 이 작업 전 코드에서도 같음. 고치지 않음
