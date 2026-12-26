# 8.5단계 진행 기록 — 무인 운영 준비

2026-12-26. 브랜치 `phase2-origin`, 로컬 준비 뒤 같은 날 클라우드까지 켰다. 시작할 때의 사본은 `~/nongsan-storage/checkpoints/phase8.5-start/`(diff 기준).

## 한 일
1. 기존 인프라 조사(바꾼 것 없음), 자료 크기 측정, 구조 비교 → GitHub Actions + R2 + Cloudflare Pages
2. `scripts/cloud.py`·`r2.py`: 상태 내려받기 → 수집 → 올리기 → 공개, 되돌리기, 되살리기, 감시
3. `.github/workflows/origin.yml`·`watch.yml`·`site.yml`: 저장소 변수가 true가 되기 전에는 돌지 않는다
4. `scripts/build_site.py`: 화면만 모은 배포 묶음(맨 위 주소가 시세 홈). `precise/source.js`가 자료 주소를 정한다
5. 8단계 보완: 사이트맵, '비교 어려움' 원인, 거래일 문구, 관심 30개, 360px 넘침
6. 문서 18개, `research/nongsan-phase8.5-review.zip`

## 클라우드 켬 (2026-12-26)
- 커밋·푸시 끝(main). 시험 주소 https://nongsan-3kr.pages.dev (`nongsan.pages.dev`는 남의 이름), 자료 주소 https://data.antspring.com
- 첫 실제 수집: Actions 51890597728, 성공, 53분(받기 38분), 원천 호출 373회, 최신 거래일 12-25. 하루치를 GitHub에서 받는 데 약 230초
- 확인함: 되살린 자료로 다시 계산한 996개 값과 화면 자료 일치, 되살리기 6,363개 체크섬 일치, PC와 390px 화면 오류 0
- 아직 확인 못 함: 예약이 스스로 도는 것, 실제 클라우드에서 수집이 실패한 날(시험에서만 확인), 일요일 30일치 실행
- 1년치 나머지는 이 컴퓨터가 12-27 새벽에 받은 뒤 `cloud.py add`로 더한다. 안 됐으면 빈 폴더를 `NONGSAN_STORAGE`로 두고 `add ~/nongsan-storage`
- 남은 승인: 맨 위 주소 옮기기(시험 주소에서 이틀 확인한 뒤), Render 멈추기, 공개 날짜 범위 넓히기
