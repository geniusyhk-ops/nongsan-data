# 7.5·8단계 진행 기록 — 운영 점검과 전국 시세 중심 개편

2026-12-26. 브랜치 `phase2-origin`, 커밋·푸시·배포·예약 등록 없음. 시작할 때의 사본은 `~/nongsan-storage/checkpoints/phase8-start/`(diff 기준).

## 한 일 (끝)
1. 기능·자료 흐름 점검, 장애 시험 15개(`tests/test_pipeline_faults.py`)
2. 1년치 원천이 공개 자료에 섞이지 않게 `build_public.py`에 `SINCE`·`ALSO`
3. `home.json`에 전국 요약·시장별·7거래일 통계 추가, 독립 검산(`tests/home_check.py`)
4. `next/views.js` 새로 만듦: 홈, 목록, 랭킹, 시장별, 분석, 6개월 흐름, 관련 품목
5. 자료 받기: 동시 8개, 겹침 없음, 떠나면 취소, 뒤로 갈 때 자리 유지
6. 시나리오 A~T(`tests/phase8.cjs`), 화면 7개 크기, 속도 전후, 문서, `research/nongsan-phase8-review.zip`
7. 글꼴 줄이기(사용자 승인, `~/nongsan-storage/venv`에 `fonttools[woff]` 설치): `scripts/build_fonts.py`, `tests/fonts.cjs`

## 정한 것
- 순위 기준(RULE, COVER)은 그대로. 새 통계도 같은 기준을 쓴다.
- 정산자료는 6개월 흐름에만 쓰고 정밀 자료와 섞지 않는다.
- 지난 거래일 값을 '오늘'이라고 적지 않는다.

## 허락을 기다리는 것
커밋·푸시·배포, 원천 매일 수집 등록, 백업 폴더, 공개 날짜 범위(`SINCE`) 넓히기, 2026-06-19~12-07 원천 더 받기, `~/nongsan-storage-시험자료_20261226/` 지우기.

자세한 것은 `research/phase8-development/00_EXECUTIVE_SUMMARY.md`, 실행과 시험은 같은 폴더의 `RUN.md`.
