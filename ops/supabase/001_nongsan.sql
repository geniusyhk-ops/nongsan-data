-- 농산물 서비스용 표. 지금은 적용하지 않는다(정적 파일로 충분하다). 실제 DB에서 시험하지 않았다.
-- 기존 개미들의봄날의 public 표·함수·사용자는 하나도 건드리지 않는다. 모두 nongsan 스키마 안에만 만든다.
-- 필요해지는 때: 여러 해·여러 품목을 한 번에 견주는 조회가 생겨 파일 여러 개를 받는 것보다 서버 계산이 나을 때
begin;
create schema nongsan;

create table nongsan.item_day (          -- 품목·시장·하루의 경매 요약. 개인·원표 정보는 넣지 않는다
  day date not null, item text not null, market text not null,
  trades int not null check (trades > 0), kg numeric(14,1) not null, amount numeric(16,0) not null,
  release text not null,                  -- 어느 공개 판에서 왔는지
  primary key (item, day, market)
);
create table nongsan.runs (               -- 수집 기록. 운영자만 본다
  at timestamptz primary key default now(), exit_code int not null, release text, note jsonb not null default '{}'
);
alter table nongsan.item_day enable row level security;
alter table nongsan.runs enable row level security;
create policy "누구나 읽기" on nongsan.item_day for select to anon, authenticated using (true);
-- runs에는 정책을 만들지 않는다: 브라우저 키로는 한 줄도 보이지 않는다

revoke all on schema nongsan from public;
grant usage on schema nongsan to anon, authenticated, service_role;
grant select on nongsan.item_day to anon, authenticated;
grant select, insert, update, delete on nongsan.item_day, nongsan.runs to service_role;   -- 쓰기는 서버 전용 키만
commit;
