-- ============================================================================
-- 033_wrong_analysis.sql
--
-- 목적: 오답노트에 "선생님 오답 분석"을 붙임.
--   AI가 공부 사진에서 틀린 문제를 분석해 초안(draft)을 만들고,
--   선생님이 확인해 보낸 것(published)만 아이와 학부모가 봄.
--   AI 분석에 동의한 학생(032)만 대상.
--
-- 실행 방법: Supabase 대시보드 → SQL Editor → 전체 붙여넣기 → Run
-- 실행 전: 011, 024, 027, 032가 먼저 실행되어 있어야 함
-- ============================================================================

create table if not exists public.wrong_analyses (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  log_id uuid references public.study_logs(id) on delete cascade,
  wrong_note_id uuid references public.wrong_notes(id) on delete cascade,
  status text not null default 'draft' check (status in ('draft', 'published', 'discarded', 'none')),
  photo_no integer check (photo_no is null or photo_no between 1 and 10),
  location text not null default '' check (char_length(location) <= 80),
  problem text not null default '' check (char_length(problem) <= 500),
  mistake text not null default '' check (char_length(mistake) <= 800),
  error_type text not null default '기타' check (error_type in ('개념', '계산', '문제 읽기', '풀이 방법', '기타')),
  weakness text not null default '' check (char_length(weakness) <= 500),
  learn_guide text not null default '' check (char_length(learn_guide) <= 1500),
  retry_steps text not null default '' check (char_length(retry_steps) <= 1000),
  check_question text not null default '' check (char_length(check_question) <= 500),
  needs_check boolean not null default false,
  model text,
  created_at timestamptz not null default now(),
  published_at timestamptz,
  fixed_at timestamptz,
  check (num_nonnulls(log_id, wrong_note_id) = 1)
);
create index if not exists wrong_analyses_student_idx on public.wrong_analyses (student_id, status, published_at desc);
create index if not exists wrong_analyses_log_idx on public.wrong_analyses (log_id);
create index if not exists wrong_analyses_note_idx on public.wrong_analyses (wrong_note_id);

alter table public.wrong_analyses enable row level security;
revoke all on public.wrong_analyses from anon, authenticated;
grant select, update, delete on public.wrong_analyses to authenticated;

drop policy if exists "wrong_analyses_select" on public.wrong_analyses;
create policy "wrong_analyses_select" on public.wrong_analyses
  for select using (
    public.is_admin(auth.uid())
    or (status = 'published' and public.can_read_student_data(auth.uid(), student_id))
  );
drop policy if exists "wrong_analyses_admin_update" on public.wrong_analyses;
create policy "wrong_analyses_admin_update" on public.wrong_analyses
  for update using (public.is_admin(auth.uid()) and public.is_active(auth.uid()))
  with check (public.is_admin(auth.uid()) and public.is_active(auth.uid()));
drop policy if exists "wrong_analyses_admin_delete" on public.wrong_analyses;
create policy "wrong_analyses_admin_delete" on public.wrong_analyses
  for delete using (public.is_admin(auth.uid()) and public.is_active(auth.uid()));

-- 보낼 때: 핵심 칸이 비어 있으면 막고, 보낸 시각을 기록
create or replace function public.wrong_analyses_before_publish()
returns trigger
language plpgsql
as $$
begin
  if new.status = 'published' and old.status is distinct from 'published' then
    if btrim(new.mistake) = '' or btrim(new.weakness) = '' or btrim(new.learn_guide) = '' then
      raise exception '"틀린 부분과 원인", "보완할 점", "개념 다시 보기"는 채워야 보낼 수 있어요';
    end if;
    new.published_at := now();
    new.needs_check := false;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_wrong_analyses_before_publish on public.wrong_analyses;
create trigger trg_wrong_analyses_before_publish
  before update on public.wrong_analyses
  for each row execute function public.wrong_analyses_before_publish();

-- 아이·학부모: "다시 풀었어요" 표시만 가능 (내용은 못 고침)
create or replace function public.mark_wrong_analysis(target_id uuid, done boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare sid uuid;
begin
  select student_id into sid from public.wrong_analyses where id = target_id and status = 'published';
  if sid is null or not public.can_write_student_data(auth.uid(), sid) then
    raise exception '표시할 수 없는 오답이에요';
  end if;
  update public.wrong_analyses set fixed_at = case when done then now() else null end where id = target_id;
end;
$$;
revoke all on function public.mark_wrong_analysis(uuid, boolean) from public;
grant execute on function public.mark_wrong_analysis(uuid, boolean) to authenticated;

-- 분석 계정: 아직 분석하지 않은 사진 목록 (동의한 학생만)
create or replace function public.get_items_needing_wrong_analysis(max_days integer default 7, max_rows integer default 20)
returns table (
  source_type text, source_id uuid, student_id uuid, student_name text, study_date date,
  subject text, content text, book text, page_from integer, page_to integer,
  bucket text, image_paths text[], recent_weaknesses jsonb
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
  with items as (
    select 'log'::text as st, l.id as sid_, l.student_id as stu, l.study_date as d, l.subject::text as subj,
           l.content::text as body, l.book::text as bk, l.page_from::integer as pf, l.page_to::integer as pt,
           'study-log-images'::text as bkt,
           coalesce(
             (select array_agg(i.image_path order by i.sort_order, i.created_at)
              from public.study_log_images i where i.log_id = l.id),
             case when l.image_path is not null then array[l.image_path] else array[]::text[] end
           ) as imgs,
           l.created_at as made
    from public.study_logs l
    where l.created_at > now() - make_interval(days => greatest(max_days, 1))
      and not exists (select 1 from public.wrong_analyses a where a.log_id = l.id)
    union all
    select 'wrong_note', w.id, w.student_id, w.study_date, null,
           concat_ws(E'\n', w.conditions, w.solution_plan), w.location::text, null, null,
           'wrong-note-images', w.image_paths, w.created_at
    from public.wrong_notes w
    where w.created_at > now() - make_interval(days => greatest(max_days, 1))
      and not exists (select 1 from public.wrong_analyses a where a.wrong_note_id = w.id)
  )
  select i.st, i.sid_, i.stu, p.name::text, i.d, i.subj, i.body, i.bk, i.pf, i.pt, i.bkt, i.imgs,
    coalesce((
      select jsonb_agg(jsonb_build_object('error_type', x.error_type, 'weakness', x.weakness))
      from (
        select a.error_type, a.weakness from public.wrong_analyses a
        where a.student_id = i.stu and a.status = 'published'
        order by a.published_at desc limit 5
      ) x
    ), '[]'::jsonb)
  from items i
  join public.profiles p on p.id = i.stu
  where public.has_ai_consent(i.stu) and cardinality(i.imgs) > 0
  order by i.made
  limit greatest(least(max_rows, 50), 1);
end;
$$;
revoke all on function public.get_items_needing_wrong_analysis(integer, integer) from public;
grant execute on function public.get_items_needing_wrong_analysis(integer, integer) to authenticated;

-- 분석 계정: 초안 저장 (틀린 문제가 없으면 빈 목록 → "분석함, 없음"으로 표시)
create or replace function public.save_wrong_analyses(p_source_type text, p_source_id uuid, p_items jsonb, p_model text default 'claude')
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  sid uuid;
  it jsonb;
  saved integer := 0;
begin
  if not public.is_analyst(auth.uid()) then
    raise exception '분석 계정만 사용할 수 있습니다';
  end if;
  if p_source_type = 'log' then
    select student_id into sid from public.study_logs where id = p_source_id for update;
  elsif p_source_type = 'wrong_note' then
    select student_id into sid from public.wrong_notes where id = p_source_id for update;
  else
    raise exception '알 수 없는 자료 종류입니다';
  end if;
  if sid is null then raise exception '자료를 찾을 수 없습니다'; end if;
  if not public.has_ai_consent(sid) then raise exception 'AI 분석에 동의하지 않은 학생입니다'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' then raise exception '목록 형식이 아닙니다'; end if;

  -- 같은 자료를 두 번 저장하지 않음
  if exists (select 1 from public.wrong_analyses
             where (p_source_type = 'log' and log_id = p_source_id)
                or (p_source_type = 'wrong_note' and wrong_note_id = p_source_id)) then
    return 0;
  end if;

  if jsonb_array_length(p_items) = 0 then
    insert into public.wrong_analyses (student_id, log_id, wrong_note_id, status, model)
    values (sid, case when p_source_type = 'log' then p_source_id end,
            case when p_source_type = 'wrong_note' then p_source_id end, 'none', p_model);
    return 0;
  end if;

  for it in select value from jsonb_array_elements(p_items) limit 5 loop
    insert into public.wrong_analyses (
      student_id, log_id, wrong_note_id, photo_no, location, problem, mistake, error_type,
      weakness, learn_guide, retry_steps, check_question, needs_check, model)
    values (
      sid,
      case when p_source_type = 'log' then p_source_id end,
      case when p_source_type = 'wrong_note' then p_source_id end,
      case when (it->>'photo_no') ~ '^([1-9]|10)$' then (it->>'photo_no')::integer end,
      left(coalesce(it->>'location', ''), 80),
      left(coalesce(it->>'problem', ''), 500),
      left(coalesce(it->>'mistake', ''), 800),
      case when it->>'error_type' in ('개념', '계산', '문제 읽기', '풀이 방법') then it->>'error_type' else '기타' end,
      left(coalesce(it->>'weakness', ''), 500),
      left(coalesce(it->>'learn_guide', ''), 1500),
      left(coalesce(it->>'retry_steps', ''), 1000),
      left(coalesce(it->>'check_question', ''), 500),
      coalesce(it->>'needs_check', '') = 'true',
      p_model);
    saved := saved + 1;
  end loop;
  return saved;
end;
$$;
revoke all on function public.save_wrong_analyses(text, uuid, jsonb, text) from public;
grant execute on function public.save_wrong_analyses(text, uuid, jsonb, text) to authenticated;

-- 분석 계정: 동의한 학생의 오답노트 사진 읽기 (사진 폴더 이름 = 학생 id)
create or replace function public.has_ai_consent_folder(folder text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.ai_consents where student_id::text = folder and agreed);
$$;
revoke all on function public.has_ai_consent_folder(text) from public;
grant execute on function public.has_ai_consent_folder(text) to authenticated;

drop policy if exists "wrong_note_images_select_analyst" on storage.objects;
create policy "wrong_note_images_select_analyst" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'wrong-note-images'
    and public.is_analyst(auth.uid())
    and public.has_ai_consent_folder((storage.foldername(name))[1])
  );

do $$
begin
  if to_regclass('public._migrations_applied') is not null then
    insert into public._migrations_applied (filename)
    values ('033_wrong_analysis.sql')
    on conflict (filename) do nothing;
  end if;
end $$;
