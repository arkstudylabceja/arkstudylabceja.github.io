-- ============================================================================
-- 028_paid_comments.sql
--
-- 목적: 쎄하쌤 기록 코멘트(매일 숙제 검사 결과·메모, 예전 코칭 피드백)를
--       '유료 가정'만 볼 수 있게 함. (쎄하 결정 2026-12-14: 기록 코멘트만 유료,
--       주간 브리핑·1:1 상담은 지금처럼 모두 이용)
--   - family_memberships: 관리자가 학부모 계정마다 '유료 이용 기간(언제까지)'을 적음
--   - 학부모가 유료면 그 집 아이(학생 계정)도 유료로 봄
--   - 기간이 지나면 자동으로 무료 (한국 날짜 기준)
--   - study_log_checks / study_log_feedback 에 RESTRICTIVE 조회 정책을 더해서
--     무료 가정은 코멘트 행을 아예 읽을 수 없음 (관리자는 그대로)
--
-- 기존 정책은 지우지 않음 (drop 없음). 다시 실행해도 안전함.
-- 실행 전: 001(is_admin·is_parent_of), 011(is_active), 015, 025가 먼저 있어야 함
-- ============================================================================

create table if not exists public.family_memberships (
  parent_id uuid primary key references public.profiles(id) on delete cascade,
  paid_until date not null,
  note text not null default '' check (char_length(note) <= 200),
  updated_by uuid default auth.uid(),
  updated_at timestamptz not null default now()
);

alter table public.family_memberships enable row level security;
grant select, insert, update, delete on public.family_memberships to authenticated;

-- 유료 표시는 학부모 계정에만
create or replace function public.family_memberships_check_parent()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.profiles where id = new.parent_id and role = 'parent') then
    raise exception '유료 표시는 학부모 계정에만 할 수 있어요';
  end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

create or replace trigger family_memberships_check_parent
  before insert or update on public.family_memberships
  for each row execute function public.family_memberships_check_parent();

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'family_memberships' and policyname = 'family_memberships_select') then
    create policy "family_memberships_select" on public.family_memberships
      for select using (public.is_admin(auth.uid()) or parent_id = auth.uid());
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'family_memberships' and policyname = 'family_memberships_admin_insert') then
    create policy "family_memberships_admin_insert" on public.family_memberships
      for insert with check (public.is_admin(auth.uid()) and public.is_active(auth.uid()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'family_memberships' and policyname = 'family_memberships_admin_update') then
    create policy "family_memberships_admin_update" on public.family_memberships
      for update using (public.is_admin(auth.uid()) and public.is_active(auth.uid()))
      with check (public.is_admin(auth.uid()) and public.is_active(auth.uid()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'family_memberships' and policyname = 'family_memberships_admin_delete') then
    create policy "family_memberships_admin_delete" on public.family_memberships
      for delete using (public.is_admin(auth.uid()) and public.is_active(auth.uid()));
  end if;
end $$;

-- 이 학생의 가정이 오늘 유료인지
create or replace function public.student_has_paid_comments(student_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.family_memberships m
    where m.paid_until >= (now() at time zone 'Asia/Seoul')::date
      and public.is_parent_of(m.parent_id, student_uid)
  );
$$;

-- 이 기록의 코멘트를 uid가 읽어도 되는지 (관리자이거나, 기록 주인 가정이 유료)
-- 본인·학부모인지는 기존 정책이 따로 확인함
create or replace function public.can_read_log_comment(target_log_id uuid, uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admin(uid)
      or exists (
        select 1 from public.study_logs l
        where l.id = target_log_id
          and public.student_has_paid_comments(l.student_id)
      );
$$;

-- 내 가정의 유료 기간 (학부모: 내 것, 학생: 학부모 중 가장 늦은 날). 없으면 null
create or replace function public.my_comment_access()
returns date
language sql
stable
security definer
set search_path = public
as $$
  select max(m.paid_until)
  from public.family_memberships m
  where m.parent_id = auth.uid()
     or public.is_parent_of(m.parent_id, auth.uid());
$$;

revoke all on function public.student_has_paid_comments(uuid) from public;
revoke all on function public.can_read_log_comment(uuid, uuid) from public;
revoke all on function public.my_comment_access() from public;
grant execute on function public.student_has_paid_comments(uuid) to authenticated;
grant execute on function public.can_read_log_comment(uuid, uuid) to authenticated;
grant execute on function public.my_comment_access() to authenticated;

-- 코멘트 표: 무료 가정은 읽을 수 없게 (RESTRICTIVE = 기존 정책과 '그리고'로 묶임)
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'study_log_checks' and policyname = 'study_log_checks_paid_only') then
    create policy "study_log_checks_paid_only" on public.study_log_checks
      as restrictive for select using (public.can_read_log_comment(log_id, auth.uid()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'study_log_feedback' and policyname = 'study_log_feedback_paid_only') then
    create policy "study_log_feedback_paid_only" on public.study_log_feedback
      as restrictive for select using (public.can_read_log_comment(log_id, auth.uid()));
  end if;
end $$;

do $$
begin
  if to_regclass('public._migrations_applied') is not null then
    insert into public._migrations_applied (filename)
    values ('028_paid_comments.sql')
    on conflict (filename) do nothing;
  end if;
end $$;
