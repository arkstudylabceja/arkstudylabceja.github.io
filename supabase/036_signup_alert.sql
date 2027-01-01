-- ============================================================================
-- 036_signup_alert.sql  새 가입 알림용 (035 다음에 실행)
--   apps-script/signup-alert.gs 가 10분마다 불러 새 가입 신청이 있는지 확인한다.
--   로그인 없이 부르므로 "대기 인원수"와 "마지막 신청 시각"만 돌려준다.
--   이름·이메일은 절대 넣지 않는다.
-- ============================================================================

create or replace function public.signup_alert_info()
returns table (pending_count integer, latest_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::integer, max(created_at) from public.profiles where account_status = 'pending';
$$;

revoke all on function public.signup_alert_info() from public;
grant execute on function public.signup_alert_info() to anon, authenticated;

do $$
begin
  if to_regclass('public._migrations_applied') is not null then
    insert into public._migrations_applied (filename) values ('036_signup_alert.sql') on conflict (filename) do nothing;
  end if;
end $$;
