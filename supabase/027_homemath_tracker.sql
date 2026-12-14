-- ============================================================================
-- 027_homemath_tracker.sql
--
-- 목적: "집수학 기록장"(tracker.html)에 필요한 칸과 표를 만든다.
--   1) study_logs 에 교재 이름·쪽수 칸 추가 (달력·분량 통계용)
--   2) study_plans       : 교재별 하루 목표(분·쪽)와 요일 계획
--   3) workbooks / workbook_units : 정답률 표기장 (문제집 한 권 × 소단원)
--   4) wrong_notes       : 오답 노트 (문제 위치, 조건 정리, 풀이 설계, 사진)
--   5) wrong-note-images : 오답 사진 전용 비공개 저장소
--
-- 권한: 아이 본인은 자기 것 전부, 승인된 학부모(can_parent_post_for)는 자녀 것 전부,
--       관리자는 조회만. 기존 024의 can_parent_post_for / is_parent_of / is_admin 재사용.
--
-- 실행 방법: Supabase 대시보드 → SQL Editor → 전체 붙여넣기 → Run (여러 번 실행해도 안전)
-- ============================================================================

-- 1) 공부 기록에 교재·쪽수 -----------------------------------------------------
alter table public.study_logs add column if not exists book text;
alter table public.study_logs add column if not exists page_from integer;
alter table public.study_logs add column if not exists page_to integer;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'study_logs_pages_check') then
    alter table public.study_logs add constraint study_logs_pages_check check (
      (page_from is null or page_from between 0 and 5000)
      and (page_to is null or page_to between 0 and 5000)
      and (page_from is null or page_to is null or page_to >= page_from)
    );
  end if;
  if not exists (select 1 from pg_constraint where conname = 'study_logs_book_len') then
    alter table public.study_logs add constraint study_logs_book_len check (book is null or char_length(book) <= 60);
  end if;
end $$;

-- 공통: 이 아이의 기록을 쓸 수 있는 사람인가 (본인 또는 승인된 학부모)
create or replace function public.can_write_student_data(uid uuid, student_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select (uid = student_uid and public.is_active(uid))
      or public.can_parent_post_for(uid, student_uid);
$$;
revoke all on function public.can_write_student_data(uuid, uuid) from public;
grant execute on function public.can_write_student_data(uuid, uuid) to authenticated;

-- 공통: 볼 수 있는 사람인가 (본인, 학부모, 관리자)
create or replace function public.can_read_student_data(uid uuid, student_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select uid = student_uid
      or public.is_parent_of(uid, student_uid)
      or public.is_admin(uid);
$$;
revoke all on function public.can_read_student_data(uuid, uuid) from public;
grant execute on function public.can_read_student_data(uuid, uuid) to authenticated;

-- 2) 공부 계획 ---------------------------------------------------------------
create table if not exists public.study_plans (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  book text not null check (char_length(book) between 1 and 60),
  daily_minutes integer not null default 0 check (daily_minutes between 0 and 1440),
  daily_pages integer not null default 0 check (daily_pages between 0 and 500),
  weekdays smallint[] not null default '{0,1,2,3,4}',  -- 0=월 … 6=일
  created_at timestamptz not null default now(),
  check (weekdays <@ array[0,1,2,3,4,5,6]::smallint[] and cardinality(weekdays) between 1 and 7)
);
create index if not exists study_plans_student_idx on public.study_plans (student_id);

-- 3) 정답률 표기장 -----------------------------------------------------------
create table if not exists public.workbooks (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 60),
  created_at timestamptz not null default now()
);
create index if not exists workbooks_student_idx on public.workbooks (student_id);

create table if not exists public.workbook_units (
  id uuid primary key default gen_random_uuid(),
  workbook_id uuid not null references public.workbooks(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  total integer not null check (total between 1 and 500),
  correct_first integer not null check (correct_first >= 0),
  correct_retry integer check (correct_retry is null or correct_retry >= 0),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  check (correct_first <= total and (correct_retry is null or correct_retry <= total))
);
create index if not exists workbook_units_book_idx on public.workbook_units (workbook_id, sort_order);

-- 단원의 student_id 는 문제집 주인과 항상 같게
create or replace function public.workbook_units_match_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  select w.student_id into new.student_id from public.workbooks w where w.id = new.workbook_id;
  if new.student_id is null then
    raise exception '문제집을 찾을 수 없어요';
  end if;
  return new;
end;
$$;
create or replace trigger trg_workbook_units_owner
  before insert or update of workbook_id on public.workbook_units
  for each row execute function public.workbook_units_match_owner();

-- 4) 오답 노트 ---------------------------------------------------------------
create table if not exists public.wrong_notes (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  study_date date not null default current_date,
  location text not null check (char_length(location) between 1 and 80),
  conditions text check (conditions is null or char_length(conditions) <= 1000),
  solution_plan text check (solution_plan is null or char_length(solution_plan) <= 1000),
  image_paths text[] not null default '{}',
  fixed_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  check (cardinality(image_paths) <= 10)
);
create index if not exists wrong_notes_student_date_idx on public.wrong_notes (student_id, study_date desc);

-- 권한 (네 표 모두 같은 규칙) ---------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['study_plans','workbooks','workbook_units','wrong_notes'] loop
    execute format('alter table public.%I enable row level security', t);
    -- 이미 있으면 건너뜀 (기존 규칙을 지우지 않음)
    if not exists (select 1 from pg_policies where schemaname='public' and tablename=t and policyname=t||'_select') then
      execute format('create policy %I on public.%I for select using (public.can_read_student_data(auth.uid(), student_id))', t||'_select', t);
    end if;
    if t <> 'workbook_units' and not exists (select 1 from pg_policies where schemaname='public' and tablename=t and policyname=t||'_insert') then
      execute format('create policy %I on public.%I for insert with check (public.can_write_student_data(auth.uid(), student_id))', t||'_insert', t);
    end if;
    if not exists (select 1 from pg_policies where schemaname='public' and tablename=t and policyname=t||'_update') then
      execute format('create policy %I on public.%I for update using (public.can_write_student_data(auth.uid(), student_id)) with check (public.can_write_student_data(auth.uid(), student_id))', t||'_update', t);
    end if;
    if not exists (select 1 from pg_policies where schemaname='public' and tablename=t and policyname=t||'_delete') then
      execute format('create policy %I on public.%I for delete using (public.can_write_student_data(auth.uid(), student_id))', t||'_delete', t);
    end if;
  end loop;
end $$;

-- workbook_units: 단원을 넣을 때 student_id 는 트리거가 채우지만, 권한 검사는 문제집 기준으로도 한 번 더
do $$
begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='workbook_units' and policyname='workbook_units_insert') then
    create policy workbook_units_insert on public.workbook_units
      for insert with check (
        exists (select 1 from public.workbooks w
                where w.id = workbook_id and public.can_write_student_data(auth.uid(), w.student_id))
      );
  end if;
end $$;

-- 5) 오답 사진 저장소 (비공개, 폴더 = 아이 id) ------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('wrong-note-images', 'wrong-note-images', false, 5242880,
        array['image/jpeg','image/png','image/webp','image/gif'])
on conflict (id) do nothing;

-- 폴더 이름(아이 id)으로 권한 확인. 정책 안에서 profiles.name 과 objects.name 이 헷갈리지 않게 함수로 분리
create or replace function public.can_read_student_folder(uid uuid, folder text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles s
                 where s.id::text = folder and public.can_read_student_data(uid, s.id));
$$;
revoke all on function public.can_read_student_folder(uuid, text) from public;
grant execute on function public.can_read_student_folder(uuid, text) to authenticated;

create or replace function public.can_write_student_folder(uid uuid, folder text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles s
                 where s.id::text = folder and public.can_write_student_data(uid, s.id));
$$;
revoke all on function public.can_write_student_folder(uuid, text) from public;
grant execute on function public.can_write_student_folder(uuid, text) to authenticated;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='wrong_note_images_select') then
    create policy "wrong_note_images_select" on storage.objects
  for select to authenticated
  using (bucket_id = 'wrong-note-images'
         and public.can_read_student_folder(auth.uid(), (storage.foldername(name))[1]));
  end if;
end $$;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='wrong_note_images_insert') then
    create policy "wrong_note_images_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'wrong-note-images'
              and public.can_write_student_folder(auth.uid(), (storage.foldername(name))[1]));
  end if;
end $$;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='wrong_note_images_delete') then
    create policy "wrong_note_images_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'wrong-note-images'
         and public.can_write_student_folder(auth.uid(), (storage.foldername(name))[1]));
  end if;
end $$;

do $$
begin
  if to_regclass('public._migrations_applied') is not null then
    insert into public._migrations_applied (filename)
    values ('027_homemath_tracker.sql')
    on conflict (filename) do nothing;
  end if;
end $$;
