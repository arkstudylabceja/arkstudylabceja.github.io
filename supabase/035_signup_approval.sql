-- ============================================================================
-- 035_signup_approval.sql  가입 승인제
--   새로 가입한 계정은 'pending'(승인 대기). 관리자가 승인해야 이용할 수 있다.
--   이미 있던 계정은 그대로 둔다.
--   ※ 앞으로 새 테이블을 만들면 아래 "approved_only" 정책도 함께 붙일 것.
-- ============================================================================

alter table public.profiles drop constraint if exists profiles_account_status_check;
alter table public.profiles add constraint profiles_account_status_check
  check (account_status in ('active', 'suspended', 'pending', 'rejected'));

-- 새 가입자는 승인 대기 (자녀 계정은 create-child-account 함수가 바로 active 로 바꾼다)
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, name, role, parent_email, account_status)
  values (
    new.id,
    new.email,
    coalesce(nullif(new.raw_user_meta_data ->> 'name', ''), split_part(new.email, '@', 1)),
    case when new.raw_user_meta_data ->> 'role' in ('parent', 'student')
      then new.raw_user_meta_data ->> 'role' else 'student' end,
    nullif(new.raw_user_meta_data ->> 'parent_email', ''),
    'pending'
  )
  on conflict (id) do update set
    email = excluded.email,
    name = excluded.name,
    parent_email = excluded.parent_email,
    updated_at = now();
  return new;
end;
$$;

-- 승인 대기·거절이 아닌 계정인가 (정지 계정은 지금처럼 지난 기록을 볼 수 있다)
create or replace function public.is_approved(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select account_status not in ('pending', 'rejected') from public.profiles where id = uid), false);
$$;
revoke all on function public.is_approved(uuid) from public;
grant execute on function public.is_approved(uuid) to authenticated;

-- 모든 표와 사진 저장소: 승인 전에는 읽기·쓰기 모두 불가 (기존 정책에 추가로 거는 제한)
do $$
declare t text;
begin
  for t in select tablename from pg_tables
    where schemaname = 'public' and tablename not in ('profiles', 'account_deletion_requests', '_migrations_applied')
  loop
    execute format('drop policy if exists "approved_only" on public.%I', t);
    execute format('create policy "approved_only" on public.%I as restrictive for all to authenticated using (public.is_approved(auth.uid())) with check (public.is_approved(auth.uid()))', t);
  end loop;
end $$;

drop policy if exists "approved_only" on storage.objects;
create policy "approved_only" on storage.objects as restrictive for all to authenticated
  using (public.is_approved(auth.uid())) with check (public.is_approved(auth.uid()));

-- 프로필: 승인 전에는 본인 것만 읽고, 아무것도 고치지 못한다
drop policy if exists "approved_only_select" on public.profiles;
create policy "approved_only_select" on public.profiles as restrictive for select to authenticated
  using (id = auth.uid() or public.is_approved(auth.uid()));
drop policy if exists "approved_only_insert" on public.profiles;
create policy "approved_only_insert" on public.profiles as restrictive for insert to authenticated
  with check (public.is_approved(auth.uid()));
drop policy if exists "approved_only_update" on public.profiles;
create policy "approved_only_update" on public.profiles as restrictive for update to authenticated
  using (public.is_approved(auth.uid())) with check (public.is_approved(auth.uid()));

-- 학부모-자녀 연결은 이메일로 하므로, 이메일은 본인이 바꾸지 못하게 한다
create or replace function public.prevent_profile_email_change()
returns trigger
language plpgsql
as $$
begin
  if (new.email is distinct from old.email or new.parent_email is distinct from old.parent_email)
     and auth.uid() is not null and not public.is_admin(auth.uid()) then
    raise exception '이메일 변경은 관리자만 할 수 있습니다';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_prevent_profile_email_change on public.profiles;
create trigger trg_prevent_profile_email_change
  before update on public.profiles
  for each row execute function public.prevent_profile_email_change();

-- 표 정책을 거치지 않는 함수들도 승인·이용 중인 계정만
create or replace function public.approve_child_consent(target_child_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare approved_at timestamptz := now();
begin
  if not public.is_active(auth.uid()) or not public.is_parent_of(auth.uid(), target_child_id) then
    raise exception '연결된 학부모만 승인할 수 있습니다';
  end if;
  update public.profiles set guardian_consent_at = approved_at, guardian_consent_by = auth.uid(), updated_at = approved_at
    where id = target_child_id and role = 'student';
  return approved_at;
end;
$$;

create or replace function public.get_my_children_consent()
returns table (child_id uuid, child_name text, child_email text, guardian_consent_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select s.id, s.name, s.email, s.guardian_consent_at
  from public.profiles s join public.profiles p on p.email = s.parent_email and p.role = 'parent'
  where p.id = auth.uid() and s.role = 'student' and public.is_approved(auth.uid())
  order by s.created_at
$$;

do $$
begin
  if to_regclass('public._migrations_applied') is not null then
    insert into public._migrations_applied (filename) values ('035_signup_approval.sql') on conflict (filename) do nothing;
  end if;
end $$;
