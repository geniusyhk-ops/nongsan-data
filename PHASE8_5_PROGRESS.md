# 8.5단계 진행 기록 — 무인 운영 준비

2026-12-26. 브랜치 `phase2-origin`, 커밋·푸시·배포·예약 등록 없음. 시작할 때의 사본은 `~/nongsan-storage/checkpoints/phase8.5-start/`(diff 기준).

## 한 일
1. 기존 인프라 조사(바꾼 것 없음), 자료 크기 측정, 구조 비교 → GitHub Actions + R2 + Cloudflare Pages
2. `scripts/cloud.py`·`r2.py`: 상태 내려받기 → 수집 → 올리기 → 공개, 되돌리기, 되살리기, 감시
3. `.github/workflows/origin.yml`·`watch.yml`·`site.yml`: 저장소 변수가 true가 되기 전에는 돌지 않는다
4. `scripts/build_site.py`: 화면만 모은 배포 묶음(맨 위 주소가 시세 홈). `precise/source.js`가 자료 주소를 정한다
5. 8단계 보완: 사이트맵, '비교 어려움' 원인, 거래일 문구, 관심 30개, 360px 넘침
6. 문서 18개, `research/nongsan-phase8.5-review.zip`

## 다음
`research/phase8.5-development/16_MANUAL_ACTIONS_REQUIRED.md`의 1~6번을 사용자가 마치면 7번부터 이어서 한다. 첫 올리기(`python ops/cloud_local.py seed`)는 1년치 백필이 끝난 뒤에 한다.

## 허락을 기다리는 것
커밋·푸시·배포, 실제 저장소에 올리기, 자동 작업 켜기, 맨 위 주소 옮기기, 공개 날짜 범위(`SINCE`) 넓히기, 2026-06-19~12-07 원천 더 받기, `~/nongsan-storage-시험자료_20261226/` 지우기.
