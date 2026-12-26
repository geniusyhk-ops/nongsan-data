# 9단계 진행 기록 — 검색엔진이 읽는 쪽

2026-12-26. 가지 `phase9-seo`. 시작할 때의 사본은 `~/nongsan-storage/checkpoints/phase9-start/`. 자세한 문서는 `research/phase9-development/`(저장소에는 올리지 않음).

## 한 일
1. `scripts/build_pages.cjs`: 화면 코드를 Node에서 그대로 돌려 품목·품종·시장·랭킹·안내 쪽 747개와 사이트맵을 만든다. 쪽을 내는 조건은 `RULE`
2. 주소는 품목코드(`/item/08-04/variety/13/`). 예전 `?item=…` 주소도 계속 열린다
3. '시세 풀이' 글, 쪽끼리의 연결, 안내 7쪽(`info/`), 공유 그림
4. `.github/workflows/site.yml`: 자료 공개가 끝나면 판을 견줘 다르면 다시 만들어 올린다. `watch.yml`은 3시간 넘게 뒤처지면 알린다
5. 미리보기 https://preview.nongsan-3kr.pages.dev 에 올려 744개 주소를 확인

## 남은 일
- `main`에 합치기(승인 필요). 합쳐야 새 자료 뒤의 자동 재배포를 확인할 수 있다
- 12-27 02:47 첫 예약 수집: 시간, 호출 수, 법인 29곳, R2 용량 확인
- 운영자 이름과 연락처 → `info/operator.json`. 채우면 세 쪽의 초안 표시가 풀린다
- 공식 도메인 이전과 검색엔진 등록(승인 필요, 문서 14·08번). 옮기기 전에 antspring.com의 Cloudflare 방문 분석 자동 넣기를 끈다
