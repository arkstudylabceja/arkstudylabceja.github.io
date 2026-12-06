-- ============================================================================
-- 025_daily_check_weekly_briefing.sql
--
-- 목적: 코칭 방식을 "매일 숙제 검사 + 주 1회 브리핑"으로 바꿈.
--   1) study_log_checks: 기록마다 선생님의 숙제 검사 (상태 + 한 줄 메모)
--        - 아이(본인)와 학부모 모두 볼 수 있음
--   2) weekly_briefings: 한 주를 정리한 브리핑. 학부모용과 아이용을 따로 씀
--        - 학부모용은 학부모만, 아이용은 아이만 볼 수 있음 (보낸 것만)
--   3) weekly_briefing_ai_drafts: AI가 쓴 주간 브리핑 초안 (관리자만 봄)
--   4) 분석 계정용 함수
--        - get_logs_needing_ai_draft: 이미 검사한 기록은 빼도록 수정
--        - get_students_needing_weekly_draft / save_weekly_ai_draft: 주간 초안
--   예전 기록별 코칭(study_log_feedback)은 그대로 두어, 이미 보낸 코칭은 계속 보임
--
-- 주(週) 기준: 월요일~일요일, 기록의 공부 날짜(study_date) 기준
--
-- 실행 방법: Supabase 대시보드 → SQL Editor → 전체 붙여넣기 → Run
-- 실행 전: 024가 먼저 실행되어 있어야 함
-- ============================================================================

-- 1) 매일 숙제 검사 ------------------------------------------------------------
create table if not exists public.study_log_checks (
  log_id uuid primary key references public.study_logs(id) on delete cascade,
  status text not null check (status in ('good', 'ok', 'redo')),  -- 잘했어요 / 확인했어요 / 다시 해 봐요
  note text not null default '',
  checked_by uuid,
  checked_at timestamptz not null default now()
);

alter table public.study_log_checks enable row level security;

drop policy if exists "study_log_checks_select" on public.study_log_checks;
create policy "study_log_checks_select" on public.study_log_checks
  for select using (
    public.is_admin(auth.uid())
    or public.can_view_study_log(log_id, auth.uid())   -- 아이 본인 또는 학부모
  );

drop policy if exists "study_log_checks_admin_insert" on public.study_log_checks;
create policy "study_log_checks_admin_insert" on public.study_log_checks
  for insert with check (public.is_admin(auth.uid()) and public.is_active(auth.uid()));

drop policy if exists "study_log_checks_admin_update" on public.study_log_checks;
create policy "study_log_checks_admin_update" on public.study_log_checks
  for update using (public.is_admin(auth.uid()) and public.is_active(auth.uid()))
  with check (public.is_admin(auth.uid()) and public.is_active(auth.uid()));

drop policy if exists "study_log_checks_admin_delete" on public.study_log_checks;
create policy "study_log_checks_admin_delete" on public.study_log_checks
  for delete using (public.is_admin(auth.uid()));

grant select, insert, update, delete on public.study_log_checks to authenticated;

-- 2) 주간 브리핑 (학부모용 / 아이용) -------------------------------------------
create table if not exists public.weekly_briefings (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  week_start date not null,  -- 그 주 월요일
  audience text not null check (audience in ('parent', 'student')),
  body text not null default '',
  status text not null default 'draft' check (status in ('draft', 'published')),
  updated_by uuid,
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  unique (student_id, week_start, audience)
);

create index if not exists weekly_briefings_student_week_idx
  on public.weekly_briefings (student_id, week_start desc);

alter table public.weekly_briefings enable row level security;

drop policy if exists "weekly_briefings_admin_select" on public.weekly_briefings;
create policy "weekly_briefings_admin_select" on public.weekly_briefings
  for select using (public.is_admin(auth.uid()));

drop policy if exists "weekly_briefings_student_select" on public.weekly_briefings;
create policy "weekly_briefings_student_select" on public.weekly_briefings
  for select using (
    audience = 'student' and status = 'published' and student_id = auth.uid()
  );

drop policy if exists "weekly_briefings_parent_select" on public.weekly_briefings;
create policy "weekly_briefings_parent_select" on public.weekly_briefings
  for select using (
    audience = 'parent' and status = 'published' and public.is_parent_of(auth.uid(), student_id)
  );

drop policy if exists "weekly_briefings_admin_insert" on public.weekly_briefings;
create policy "weekly_briefings_admin_insert" on public.weekly_briefings
  for insert with check (public.is_admin(auth.uid()) and public.is_active(auth.uid()));

drop policy if exists "weekly_briefings_admin_update" on public.weekly_briefings;
create policy "weekly_briefings_admin_update" on public.weekly_briefings
  for update using (public.is_admin(auth.uid()) and public.is_active(auth.uid()))
  with check (public.is_admin(auth.uid()) and public.is_active(auth.uid()));

drop policy if exists "weekly_briefings_admin_delete" on public.weekly_briefings;
create policy "weekly_briefings_admin_delete" on public.weekly_briefings
  for delete using (public.is_admin(auth.uid()));

grant select, insert, update, delete on public.weekly_briefings to authenticated;

-- 3) AI 주간 브리핑 초안 (관리자만) -------------------------------------------
create table if not exists public.weekly_briefing_ai_drafts (
  student_id uuid not null references public.profiles(id) on delete cascade,
  week_start date not null,
  draft_parent text not null,
  draft_student text not null,
  teacher_notes text,
  model text,
  created_at timestamptz not null default now(),
  primary key (student_id, week_start)
);

alter table public.weekly_briefing_ai_drafts enable row level security;

drop policy if exists "weekly_briefing_ai_drafts_admin_select" on public.weekly_briefing_ai_drafts;
create policy "weekly_briefing_ai_drafts_admin_select" on public.weekly_briefing_ai_drafts
  for select using (public.is_admin(auth.uid()));

drop policy if exists "weekly_briefing_ai_drafts_admin_delete" on public.weekly_briefing_ai_drafts;
create policy "weekly_briefing_ai_drafts_admin_delete" on public.weekly_briefing_ai_drafts
  for delete using (public.is_admin(auth.uid()));

grant select, delete on public.weekly_briefing_ai_drafts to authenticated;

-- 4) 분석 계정 함수 ------------------------------------------------------------

-- 4-1) 매일: 아직 검사하지 않은 기록만 (024의 함수에 조건 하나 추가)
drop function if exists public.get_logs_needing_ai_draft(integer, integer);

create or replace function public.get_logs_needing_ai_draft(max_days integer default 7, max_rows integer default 30)
returns table (
  log_id uuid,
  student_name text,
  study_date date,
  subject text,
  content text,
  minutes_spent integer,
  image_path text,
  image_paths text[],
  uploaded_by_role text,
  created_at timestamptz,
  previous_logs jsonb,
  previous_feedback jsonb
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_analyst(auth.uid()) then
    raise exception '분석 계정만 사용할 수 있습니다';
  end if;

  return query
  select
    l.id,
    p.name,
    l.study_date,
    l.subject,
    l.content,
    l.minutes_spent,
    l.image_path,
    coalesce(
      (select array_agg(i.image_path order by i.sort_order, i.created_at)
       from public.study_log_images i where i.log_id = l.id),
      case when l.image_path is not null then array[l.image_path] else array[]::text[] end
    ),
    case when l.uploaded_by is not null and l.uploaded_by <> l.student_id then 'parent' else 'student' end,
    l.created_at,
    coalesce((
      select jsonb_agg(jsonb_build_object(
               'study_date', x.study_date, 'subject', x.subject,
               'content', x.content, 'minutes_spent', x.minutes_spent,
               'check_status', x.check_status, 'check_note', x.check_note)
             order by x.study_date desc)
      from (
        select pl.study_date, pl.subject, pl.content, pl.minutes_spent,
               c.status as check_status, c.note as check_note
        from public.study_logs pl
        left join public.study_log_checks c on c.log_id = pl.id
        where pl.student_id = l.student_id and pl.created_at < l.created_at
        order by pl.created_at desc
        limit 5
      ) x
    ), '[]'::jsonb),
    coalesce((
      select jsonb_agg(jsonb_build_object('week_start', y.week_start, 'body', y.body)
             order by y.week_start desc)
      from (
        select b.week_start, b.body
        from public.weekly_briefings b
        where b.student_id = l.student_id and b.audience = 'parent' and b.status = 'published'
        order by b.week_start desc
        limit 2
      ) y
    ), '[]'::jsonb)
  from public.study_logs l
  join public.profiles p on p.id = l.student_id
  where l.created_at > now() - make_interval(days => greatest(max_days, 1))
    and not exists (select 1 from public.study_log_ai_drafts d where d.log_id = l.id)
    and not exists (select 1 from public.study_log_checks c where c.log_id = l.id)
    and not exists (select 1 from public.study_log_feedback f where f.log_id = l.id and f.status = 'published')
  order by l.created_at asc
  limit greatest(least(max_rows, 100), 1);
end;
$$;

revoke all on function public.get_logs_needing_ai_draft(integer, integer) from public;
grant execute on function public.get_logs_needing_ai_draft(integer, integer) to authenticated;

-- 4-2) 매주: 지난주(월~일) 기록이 있고, 주간 초안·보낸 학부모용 브리핑이 없는 학생
--      target_week를 비우면 한국 시간 기준 "지난주 월요일"
create or replace function public.get_students_needing_weekly_draft(target_week date default null)
returns table (
  student_id uuid,
  student_name text,
  week_start date,
  week_logs jsonb,
  previous_briefings jsonb
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  wk date := coalesce(
    target_week,
    (date_trunc('week', (now() at time zone 'Asia/Seoul')::date) - interval '7 days')::date
  );
begin
  if not public.is_analyst(auth.uid()) then
    raise exception '분석 계정만 사용할 수 있습니다';
  end if;
  wk := date_trunc('week', wk)::date;

  return query
  select
    p.id,
    p.name,
    wk,
    (
      select jsonb_agg(jsonb_build_object(
               'study_date', l.study_date, 'subject', l.subject, 'content', l.content,
               'minutes_spent', l.minutes_spent,
               'uploaded_by_role', case when l.uploaded_by is not null and l.uploaded_by <> l.student_id then 'parent' else 'student' end,
               'photo_count', (select count(*) from public.study_log_images i where i.log_id = l.id),
               'check_status', c.status, 'check_note', c.note,
               'ai_teacher_notes', d.teacher_notes)
             order by l.study_date, l.created_at)
      from public.study_logs l
      left join public.study_log_checks c on c.log_id = l.id
      left join public.study_log_ai_drafts d on d.log_id = l.id
      where l.student_id = p.id and l.study_date between wk and wk + 6
    ),
    coalesce((
      select jsonb_agg(jsonb_build_object('week_start', y.week_start, 'audience', y.audience, 'body', y.body)
             order by y.week_start desc)
      from (
        select b.week_start, b.audience, b.body
        from public.weekly_briefings b
        where b.student_id = p.id and b.status = 'published' and b.week_start < wk
        order by b.week_start desc
        limit 4
      ) y
    ), '[]'::jsonb)
  from public.profiles p
  where p.role = 'student'
    and exists (select 1 from public.study_logs l where l.student_id = p.id and l.study_date between wk and wk + 6)
    and not exists (select 1 from public.weekly_briefing_ai_drafts d where d.student_id = p.id and d.week_start = wk)
    and not exists (
      select 1 from public.weekly_briefings b
      where b.student_id = p.id and b.week_start = wk and b.audience = 'parent' and b.status = 'published'
    )
  order by p.name;
end;
$$;

revoke all on function public.get_students_needing_weekly_draft(date) from public;
grant execute on function public.get_students_needing_weekly_draft(date) to authenticated;

-- 4-3) 매주: AI 주간 초안 저장
create or replace function public.save_weekly_ai_draft(
  target_student_id uuid,
  target_week date,
  parent_draft text,
  student_draft text,
  notes text default null,
  model_name text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_analyst(auth.uid()) then
    raise exception '분석 계정만 사용할 수 있습니다';
  end if;
  if coalesce(trim(parent_draft), '') = '' or coalesce(trim(student_draft), '') = '' then
    raise exception '학부모용과 아이용 초안이 모두 있어야 합니다';
  end if;

  insert into public.weekly_briefing_ai_drafts
    (student_id, week_start, draft_parent, draft_student, teacher_notes, model, created_at)
  values
    (target_student_id, date_trunc('week', target_week)::date,
     left(parent_draft, 6000), left(student_draft, 4000), left(notes, 4000), left(model_name, 100), now())
  on conflict (student_id, week_start) do update set
    draft_parent = excluded.draft_parent,
    draft_student = excluded.draft_student,
    teacher_notes = excluded.teacher_notes,
    model = excluded.model,
    created_at = now();
end;
$$;

revoke all on function public.save_weekly_ai_draft(uuid, date, text, text, text, text) from public;
grant execute on function public.save_weekly_ai_draft(uuid, date, text, text, text, text) to authenticated;

do $$
begin
  if to_regclass('public._migrations_applied') is not null then
    insert into public._migrations_applied (filename)
    values ('025_daily_check_weekly_briefing.sql')
    on conflict (filename) do nothing;
  end if;
end $$;
