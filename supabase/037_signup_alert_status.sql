-- ============================================================================
-- 037_signup_alert_status.sql  알림 메일이 나갔는지 관리자 화면에 표시 (036 다음에 실행)
--   apps-script/signup-alert.gs 가 확인할 때마다 "확인한 시각"을 남기고,
--   메일을 보낸 뒤에는 "어느 신청까지 보냈는지"를 알려 준다.
-- ============================================================================

create table if not exists public.signup_alert_state (
  id boolean primary key default true check (id),   -- 한 줄만
  last_checked_at timestamptz,
  mailed_until timestamptz
);
alter table public.signup_alert_state enable row level security;
revoke all on public.signup_alert_state from anon, authenticated;
grant select on public.signup_alert_state to authenticated;
drop policy if exists "signup_alert_state_admin_select" on public.signup_alert_state;
create policy "signup_alert_state_admin_select" on public.signup_alert_state
  for select to authenticated using (public.is_admin(auth.uid()));
drop policy if exists "approved_only" on public.signup_alert_state;
create policy "approved_only" on public.signup_alert_state as restrictive for all to authenticated
  using (public.is_approved(auth.uid())) with check (public.is_approved(auth.uid()));

drop function if exists public.signup_alert_info();
create or replace function public.signup_alert_info(p_mailed_until timestamptz default null)
returns table (pending_count integer, latest_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.signup_alert_state as s (id, last_checked_at, mailed_until)
  values (true, now(), case when p_mailed_until is not null then least(p_mailed_until, now()) end)  -- least 는 NULL 을 건너뛰므로 따로 확인
  on conflict (id) do update set
    last_checked_at = excluded.last_checked_at,
    mailed_until = greatest(s.mailed_until, excluded.mailed_until);   -- greatest 는 NULL 을 무시한다
  return query
    select count(*)::integer, max(p.created_at) from public.profiles p where p.account_status = 'pending';
end;
$$;
revoke all on function public.signup_alert_info(timestamptz) from public;
grant execute on function public.signup_alert_info(timestamptz) to anon, authenticated;

do $$
begin
  if to_regclass('public._migrations_applied') is not null then
    insert into public._migrations_applied (filename) values ('037_signup_alert_status.sql') on conflict (filename) do nothing;
  end if;
end $$;
