-- ============================================================================
-- 032_ai_consent.sql
--
-- 목적: AI 분석은 법정대리인(학부모)이 자녀별로 동의한 경우에만 하도록 함.
--   - ai_consents: 자녀별 동의/미동의 기록 (누가, 언제). 행이 없으면 "아직 답 없음" = AI 분석 안 함
--   - 동의·철회는 set_ai_consent() 로만 가능: 연결된 학부모 (관리자는 "끄기"만)
--   - 동의하지 않은 학생의 기록·사진은 분석 계정이 읽을 수 없고, AI 초안도 저장할 수 없음
--
-- 실행 방법: Supabase 대시보드 → SQL Editor → 전체 붙여넣기 → Run
-- 실행 전: 001, 011, 020, 025, 030까지 먼저 실행되어 있어야 함
-- ============================================================================

create table if not exists public.ai_consents (
  student_id uuid primary key references public.profiles(id) on delete cascade,
  agreed boolean not null,
  decided_by uuid references public.profiles(id) on delete set null,
  decided_at timestamptz not null default now()
);

alter table public.ai_consents enable row level security;
revoke all on public.ai_consents from anon, authenticated;
grant select on public.ai_consents to authenticated;

drop policy if exists "ai_consents_select" on public.ai_consents;
create policy "ai_consents_select" on public.ai_consents
  for select using (
    student_id = auth.uid()
    or public.is_parent_of(auth.uid(), student_id)
    or public.is_admin(auth.uid())
  );

create or replace function public.has_ai_consent(target_student_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select agreed from public.ai_consents where student_id = target_student_id), false);
$$;
revoke all on function public.has_ai_consent(uuid) from public;
grant execute on function public.has_ai_consent(uuid) to authenticated;

create or replace function public.set_ai_consent(target_child_id uuid, agreed boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_active(auth.uid()) then
    raise exception '로그인이 필요합니다';
  end if;
  if not exists (select 1 from public.profiles where id = target_child_id and role = 'student') then
    raise exception '학생 계정이 아닙니다';
  end if;
  -- 동의는 연결된 학부모만. 관리자는 학부모 대신 "동의"를 만들 수 없고, 끄는 것만 가능.
  if not (public.is_parent_of(auth.uid(), target_child_id)
          or (public.is_admin(auth.uid()) and agreed = false)) then
    raise exception 'AI 분석 동의는 연결된 학부모만 할 수 있습니다';
  end if;
  insert into public.ai_consents as c (student_id, agreed, decided_by, decided_at)
  values (target_child_id, set_ai_consent.agreed, auth.uid(), now())
  on conflict (student_id) do update
    set agreed = excluded.agreed, decided_by = excluded.decided_by, decided_at = excluded.decided_at;
end;
$$;
revoke all on function public.set_ai_consent(uuid, boolean) from public;
grant execute on function public.set_ai_consent(uuid, boolean) to authenticated;

-- 초안 저장도 동의한 학생만
create or replace function public.require_ai_consent_for_draft()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare sid uuid;
begin
  if tg_table_name = 'study_log_ai_drafts' then
    select student_id into sid from public.study_logs where id = new.log_id;
  else
    sid := new.student_id;
  end if;
  if not public.has_ai_consent(sid) then
    raise exception 'AI 분석에 동의하지 않은 학생입니다';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_ai_consent_log_draft on public.study_log_ai_drafts;
create trigger trg_ai_consent_log_draft
  before insert or update on public.study_log_ai_drafts
  for each row execute function public.require_ai_consent_for_draft();

drop trigger if exists trg_ai_consent_weekly_draft on public.weekly_briefing_ai_drafts;
create trigger trg_ai_consent_weekly_draft
  before insert or update on public.weekly_briefing_ai_drafts
  for each row execute function public.require_ai_consent_for_draft();

-- 사진 열람: 분석 계정은 동의한 학생의 사진만
create or replace function public.can_access_study_log_image(object_name text, uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.study_logs log
    where (
        log.image_path = object_name
        or exists (select 1 from public.study_log_images i where i.log_id = log.id and i.image_path = object_name)
      )
      and (
        log.student_id = uid
        or public.is_parent_of(uid, log.student_id)
        or public.is_admin(uid)
        or (public.is_analyst(uid) and public.has_ai_consent(log.student_id))
      )
  );
$$;

drop policy if exists "study_log_images_rows_select" on public.study_log_images;
create policy "study_log_images_rows_select" on public.study_log_images
  for select using (
    public.owns_study_log(log_id, auth.uid())
    or public.is_admin(auth.uid())
    or exists (
      select 1 from public.study_logs l
      where l.id = log_id
        and (
          public.is_parent_of(auth.uid(), l.student_id)
          or (public.is_analyst(auth.uid()) and public.has_ai_consent(l.student_id))
        )
    )
  );

-- 분석 대상 목록: 동의한 학생만 (기존 함수에 조건 한 줄 추가)
do $$
declare def text;
begin
  select pg_get_functiondef('public.get_logs_needing_ai_draft(integer,integer)'::regprocedure) into def;
  if def not like '%has_ai_consent%' then
    if def not like '%where l.created_at > now()%' then
      raise exception 'get_logs_needing_ai_draft 모양이 예상과 다릅니다';
    end if;
    execute replace(def, 'where l.created_at > now()',
      'where public.has_ai_consent(l.student_id) and l.created_at > now()');
  end if;

  select pg_get_functiondef('public.get_students_needing_weekly_draft(date)'::regprocedure) into def;
  if def not like '%has_ai_consent%' then
    if def not like '%where p.role = ''student''%' then
      raise exception 'get_students_needing_weekly_draft 모양이 예상과 다릅니다';
    end if;
    execute replace(def, 'where p.role = ''student''',
      'where p.role = ''student'' and public.has_ai_consent(p.id)');
  end if;
end $$;

do $$
begin
  if to_regclass('public._migrations_applied') is not null then
    insert into public._migrations_applied (filename)
    values ('032_ai_consent.sql')
    on conflict (filename) do nothing;
  end if;
end $$;
