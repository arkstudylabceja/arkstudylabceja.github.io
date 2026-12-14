-- ============================================================================
-- 029_workbook_stages.sql
--
-- 목적: 정답률 표기장을 '문제집 → 대단원 → 소단원 → 단계'로 나눔
--       (쎄하 요청 2026-12-14, 예: 고쟁이 / 1단원 지수함수와 로그함수 / 소단원 1 지수와 로그 / 단계)
--   - workbook_units 한 줄 = 단계 하나 (문항 수·맞은 개수·다시 풀어 맞은 수)
--   - chapter: 대단원, name: 소단원(기존 칸 그대로), stage: 단계
--   - 기존 줄은 대단원·단계가 빈칸으로 남아 그대로 보임
--
-- 지우는 것 없음 (drop 없음). 다시 실행해도 안전함. 실행 전: 027
-- ============================================================================

alter table public.workbook_units add column if not exists chapter text not null default ''
  check (char_length(chapter) <= 60);
alter table public.workbook_units add column if not exists stage text not null default ''
  check (char_length(stage) <= 40);

do $$
begin
  if to_regclass('public._migrations_applied') is not null then
    insert into public._migrations_applied (filename)
    values ('029_workbook_stages.sql')
    on conflict (filename) do nothing;
  end if;
end $$;
