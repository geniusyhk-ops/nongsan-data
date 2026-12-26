-- 001_nongsan.sql을 되돌린다. nongsan 스키마의 두 표만 지운다. 다른 것이 들어 있으면 스키마 삭제가 멈춘다(restrict).
begin;
drop table if exists nongsan.item_day, nongsan.runs;
drop schema if exists nongsan restrict;
commit;
