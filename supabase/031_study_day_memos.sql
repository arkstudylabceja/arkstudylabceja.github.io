-- ============================================================================
-- 031_study_day_memos.sql
--
-- 목적: 집수학 기록장에 "이날 메모"를 남길 수 있게 함. (쎄하 요청 2026-12-17)
--   - 날짜마다 아이와 학부모님이 각자 메모 한 개씩 (예: 오늘 컨디션, 엄마가 본 것, 다음에 할 것)
--   - 같은 가정(아이 본인, 승인된 학부모)과 관리자가 볼 수 있음
--   - 쓰고 고치고 지우는 건 쓴 사람 본인만
--
-- drop 문 없음. 여러 번 실행해도 안전. 027의 can_read_student_data / can_write_student_data 재사용.
-- ============================================================================

create table if not exists public.study_day_memos (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  memo_date date not null,
  author_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (student_id, memo_date, author_id)
);
create index if not exists study_day_memos_student_date_idx on public.study_day_memos (student_id, memo_date);

alter table public.study_day_memos enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='study_day_memos' and policyname='study_day_memos_select') then
    create policy study_day_memos_select on public.study_day_memos
      for select using (public.can_read_student_data(auth.uid(), student_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='study_day_memos' and policyname='study_day_memos_insert') then
    create policy study_day_memos_insert on public.study_day_memos
      for insert with check (author_id = auth.uid() and public.can_write_student_data(auth.uid(), student_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='study_day_memos' and policyname='study_day_memos_update') then
    create policy study_day_memos_update on public.study_day_memos
      for update using (author_id = auth.uid() and public.can_write_student_data(auth.uid(), student_id))
      with check (author_id = auth.uid() and public.can_write_student_data(auth.uid(), student_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='study_day_memos' and policyname='study_day_memos_delete') then
    create policy study_day_memos_delete on public.study_day_memos
      for delete using (author_id = auth.uid() and public.can_write_student_data(auth.uid(), student_id));
  end if;
end $$;

grant select, insert, update, delete on public.study_day_memos to authenticated;

do $$
begin
  if to_regclass('public._migrations_applied') is not null then
    insert into public._migrations_applied (filename)
    values ('031_study_day_memos.sql')
    on conflict (filename) do nothing;
  end if;
end $$;
