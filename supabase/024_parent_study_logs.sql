-- ============================================================================
-- 024_parent_study_logs.sql
--
-- 목적: 학부모도 자녀의 공부 기록을 올릴 수 있게 함.
--   - 기록은 언제나 "자녀의 기록"으로 저장됨 (student_id = 자녀)
--   - uploaded_by: 실제로 올린 사람 (학생 본인 또는 학부모). 예전 기록은 비어 있음 = 학생 본인
--   - 학부모가 할 수 있는 일
--       · 연결된 자녀(학부모 승인 완료)의 기록 올리기 (본인 계정이 정지되지 않았을 때)
--       · 자기가 올린 기록만 지우기
--   - 학부모가 올린 사진은 자녀 폴더(study-log-images/<자녀 id>/)에 저장
--     → 자녀가 기록을 지울 때도 사진이 함께 지워짐
--     → 학부모는 자녀가 올린 사진은 지울 수 없음
--   - 열람 권한(학생·학부모·관리자·분석 계정)은 그대로
--
-- 실행 방법: Supabase 대시보드 → SQL Editor → 전체 붙여넣기 → Run
-- 실행 전: 020이 먼저 실행되어 있어야 함
-- ============================================================================

-- 1) 올린 사람 칸
alter table public.study_logs
  add column if not exists uploaded_by uuid references public.profiles(id) on delete set null;

-- 올린 사람은 항상 로그인한 본인으로 저장 (다른 사람인 척 못 하게)
create or replace function public.set_study_log_uploader()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null then
    new.uploaded_by := auth.uid();
  end if;
  return new;
end;
$$;

drop trigger if exists trg_set_study_log_uploader on public.study_logs;
create trigger trg_set_study_log_uploader
  before insert on public.study_logs
  for each row execute function public.set_study_log_uploader();

-- 2) 헬퍼: uid가 이 학생의 학부모이고, 학부모 승인이 끝났는지
create or replace function public.can_parent_post_for(parent_uid uuid, student_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_parent_of(parent_uid, student_uid)
    and public.is_active(parent_uid)
    and exists (
      select 1 from public.profiles s
      where s.id = student_uid and s.role = 'student' and s.guardian_consent_at is not null
    );
$$;

revoke all on function public.can_parent_post_for(uuid, uuid) from public;
grant execute on function public.can_parent_post_for(uuid, uuid) to authenticated;

-- 사진 폴더 이름(글자)으로 확인하는 버전
create or replace function public.can_parent_post_for_folder(parent_uid uuid, folder text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles s
    where s.id::text = folder and public.can_parent_post_for(parent_uid, s.id)
  );
$$;

revoke all on function public.can_parent_post_for_folder(uuid, text) from public;
grant execute on function public.can_parent_post_for_folder(uuid, text) to authenticated;

-- 학부모가 지울 수 있는 사진: 자녀 폴더 안에서, 다른 사람이 올린 기록에 붙어 있지 않은 사진
create or replace function public.can_parent_delete_image(parent_uid uuid, object_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.can_parent_post_for_folder(parent_uid, split_part(object_name, '/', 1))
    and not exists (
      select 1 from public.study_logs l
      where (l.image_path = object_name
             or exists (select 1 from public.study_log_images i where i.log_id = l.id and i.image_path = object_name))
        and l.uploaded_by is distinct from parent_uid
    );
$$;

revoke all on function public.can_parent_delete_image(uuid, text) from public;
grant execute on function public.can_parent_delete_image(uuid, text) to authenticated;

-- 3) study_logs: 학부모 올리기 / 자기가 올린 기록 지우기
drop policy if exists "study_logs_insert_parent" on public.study_logs;
create policy "study_logs_insert_parent" on public.study_logs
  for insert with check (public.can_parent_post_for(auth.uid(), student_id));

drop policy if exists "study_logs_delete_parent" on public.study_logs;
create policy "study_logs_delete_parent" on public.study_logs
  for delete using (
    uploaded_by = auth.uid()
    and public.is_parent_of(auth.uid(), student_id)
  );

-- 4) study_log_images: 사진 목록 추가 (본인 기록 또는 학부모가 올린 기록, 사진은 자녀 폴더)
drop policy if exists "study_log_images_rows_insert" on public.study_log_images;
create policy "study_log_images_rows_insert" on public.study_log_images
  for insert with check (
    public.is_active(auth.uid())
    and exists (
      select 1 from public.study_logs l
      where l.id = study_log_images.log_id
        and split_part(study_log_images.image_path, '/', 1) = l.student_id::text
        and (
          l.student_id = auth.uid()
          or (l.uploaded_by = auth.uid() and public.can_parent_post_for(auth.uid(), l.student_id))
        )
    )
  );

drop policy if exists "study_log_images_rows_delete" on public.study_log_images;
create policy "study_log_images_rows_delete" on public.study_log_images
  for delete using (
    public.owns_study_log(log_id, auth.uid())
    or public.is_admin(auth.uid())
    or exists (
      select 1 from public.study_logs l
      where l.id = study_log_images.log_id and l.uploaded_by = auth.uid() and public.is_parent_of(auth.uid(), l.student_id)
    )
  );

-- 5) 사진 파일(Storage): 학부모는 자녀 폴더에 올리고, 자녀 폴더의 사진을 지울 수 있음
drop policy if exists "study_log_images_insert_own" on storage.objects;
create policy "study_log_images_insert_own" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'study-log-images'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.can_parent_post_for_folder(auth.uid(), (storage.foldername(name))[1])
    )
  );

drop policy if exists "study_log_images_delete_own" on storage.objects;
create policy "study_log_images_delete_own" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'study-log-images'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.is_admin(auth.uid())
      or public.can_parent_delete_image(auth.uid(), name)
    )
  );

-- 6) 자동 분석 함수: 누가 올렸는지(uploaded_by_role: 'student' 또는 'parent') 추가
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
               'content', x.content, 'minutes_spent', x.minutes_spent)
             order by x.study_date desc)
      from (
        select pl.study_date, pl.subject, pl.content, pl.minutes_spent
        from public.study_logs pl
        where pl.student_id = l.student_id and pl.created_at < l.created_at
        order by pl.created_at desc
        limit 5
      ) x
    ), '[]'::jsonb),
    coalesce((
      select jsonb_agg(jsonb_build_object('published_at', y.published_at, 'body', y.body)
             order by y.published_at desc)
      from (
        select f.published_at, f.body
        from public.study_log_feedback f
        join public.study_logs fl on fl.id = f.log_id
        where fl.student_id = l.student_id and f.status = 'published'
        order by f.published_at desc
        limit 3
      ) y
    ), '[]'::jsonb)
  from public.study_logs l
  join public.profiles p on p.id = l.student_id
  where l.created_at > now() - make_interval(days => greatest(max_days, 1))
    and not exists (select 1 from public.study_log_ai_drafts d where d.log_id = l.id)
    and not exists (select 1 from public.study_log_feedback f where f.log_id = l.id and f.status = 'published')
  order by l.created_at asc
  limit greatest(least(max_rows, 100), 1);
end;
$$;

revoke all on function public.get_logs_needing_ai_draft(integer, integer) from public;
grant execute on function public.get_logs_needing_ai_draft(integer, integer) to authenticated;

do $$
begin
  if to_regclass('public._migrations_applied') is not null then
    insert into public._migrations_applied (filename)
    values ('024_parent_study_logs.sql')
    on conflict (filename) do nothing;
  end if;
end $$;
