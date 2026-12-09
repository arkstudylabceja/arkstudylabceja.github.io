-- ============================================================================
-- 026_parent_edit_study_logs.sql
--
-- 목적: 학부모가 "자기가 올린" 자녀 공부 기록을 수정할 수 있게 함.
--   - 학부모가 고칠 수 있는 기록: 학부모 본인이 올린 기록 (uploaded_by = 본인)
--       + 본인 계정이 정지되지 않았고, 연결된 자녀가 학부모 승인을 마친 경우
--   - 자녀가 올린 기록은 학부모가 고칠 수 없음 (지우는 규칙과 같은 기준)
--   - 사진 목록·사진 파일 규칙은 024에서 이미 "학부모가 올린 기록"을 기준으로 열려 있어 그대로 사용
--
-- 함께 넣는 안전장치:
--   기록의 주인(student_id), 올린 사람(uploaded_by), 올린 시간(created_at)은
--   관리자 말고는 수정으로 바꿀 수 없게 막음.
--   (이게 없으면 수정 권한을 가진 사람이 기록을 다른 자녀·다른 사람 이름으로 옮길 수 있음)
--
-- 실행 방법: Supabase 대시보드 → SQL Editor → 전체 붙여넣기 → Run
-- 실행 전: 024가 먼저 실행되어 있어야 함 (can_parent_post_for 함수 필요)
-- ============================================================================

create or replace function public.protect_study_log_owner_fields()
returns trigger
language plpgsql
as $$
begin
  if auth.uid() is not null and not public.is_admin(auth.uid()) then
    if new.student_id is distinct from old.student_id
       or new.uploaded_by is distinct from old.uploaded_by
       or new.created_at is distinct from old.created_at then
      raise exception '기록의 주인, 올린 사람, 올린 시간은 바꿀 수 없습니다';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_study_log_owner_fields on public.study_logs;
create trigger trg_protect_study_log_owner_fields
  before update on public.study_logs
  for each row execute function public.protect_study_log_owner_fields();

drop policy if exists "study_logs_update_parent" on public.study_logs;
create policy "study_logs_update_parent" on public.study_logs
  for update
  using (
    uploaded_by = auth.uid()
    and public.can_parent_post_for(auth.uid(), student_id)
  )
  with check (
    uploaded_by = auth.uid()
    and public.can_parent_post_for(auth.uid(), student_id)
  );

do $$
begin
  if to_regclass('public._migrations_applied') is not null then
    insert into public._migrations_applied (filename)
    values ('026_parent_edit_study_logs.sql')
    on conflict (filename) do nothing;
  end if;
end $$;
