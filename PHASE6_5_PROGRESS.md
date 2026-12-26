# 6.5단계 진행 기록 — 출하전표·경매 문자·공공데이터 자동 대조

시작 2026-12-26. 브랜치 `phase2-origin`, 커밋·푸시·배포 없음. 시작할 때의 코드는 `~/nongsan-storage/checkpoints/phase65-start/`에 한 벌 있다(diff 기준).

## 정한 것
- 자료 구조 2판(`Journal.V=2`, IndexedDB 2). 옛 기록에는 칸만 더하고 값은 고치지 않는다.
- 대조는 브라우저 안에서 한다(`journal/match.js`). 이 컴퓨터의 `ops/serve.py`가 `GET /local/trades?day&market&corp&item`으로 그날 거래를 임의 번호로 바꿔 준다. 내 가격·상자 수는 주소에도 서버로도 보내지 않는다.
- GitHub Pages에는 이 주소가 없으므로 '자료 대기'로 보인다. 원표 묶음은 공개 파일에 넣지 않는다.
- 선별등급(`pgrade`)과 경매등급(`grade`)은 다른 칸이다.

## 한 일
- [완료] 모델 2판(model.js), 저장소 2(store.js), 문자 읽기(parse.js), 대조 엔진(match.js), 이 컴퓨터용 거래 꺼내기(ops/match_source.py, serve.py), 실시간 시험 수집기(scripts/collect_realtime.py)
- [완료] 시험: tests/match.test.cjs, tests/test_local_match.py, tests/fixtures/real_case.json. 검증 실험 research/phase6-5-development/validate.cjs → data/matching_validation.csv
- [완료] 화면: slip.js(내 규격·전표·인쇄·규격별 성적), match-ui.js(대조·정정·경매 대기·네 단계 비교), bring.js(문자 세 칸), 상세 표
- [사고와 복구 2026-12-26 02:32] 새 파이썬 시험이 실제 저장소 위치를 먼저 읽어, 뒤따른 기존 시험이 지어낸 자료(2020~2022년 날짜) 149개 파일을 실제 저장소에 썼고 표준코드표 8개를 덮었다. 1년치 받기도 이때 끊겼다. 조치: `tests/tmp_storage.py`로 모든 시험이 빈 임시 저장소에서만 돌게 막음 → 가짜 파일은 `~/nongsan-storage-시험자료_20261226/`로 옮김(지우지 않음) → 진짜 원본 2,755개 도장 모두 일치 확인 → 코드표 다시 받음 → 받기를 이어서 켬(year2.py, 같은 로그)
- [완료] 시험: 파이썬 93, 계산 90, 화면 47·27·30·22·13, 화면 크기 304. 실제 원천과 새 실행 파일로 12-11 사례 확인
- [완료] 고친 결함: 함께 도는 수집기의 호출 수를 지우던 `collect_origin.py`, 1만 건에서 1.3초 걸리던 백업 파일 확인(0.3초)
- [완료] 실시간 시험 수집 3번 호출. 예약 등록 없음
- [완료] 보고서 21개, 캡처 15장, `research/nongsan-phase6-5-review.zip`

## 승인 필요
커밋·푸시·배포, 매일 자동 수집 등록, 백업 폴더, 2026-06-19 이전 추가 수집, `~/nongsan-storage-시험자료_20261226/` 삭제.

## 다음에 이어 할 때
`research/phase6-5-development/19_NEXT_PHASE_HANDOFF.md`와 `RUN.md`.
