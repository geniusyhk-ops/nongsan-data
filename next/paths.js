// 따로 쪽이 있는 주소와 {분류 코드: 이름}. 배포할 때 scripts/build_pages.cjs가 채운다. 비어 있으면(개발 화면) 예전처럼 ?item=… 주소만 쓴다
const PAGES = new Set(), CATS = {};
