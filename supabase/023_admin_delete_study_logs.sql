-- ============================================================================
-- 023_admin_delete_study_logs.sql
--
-- 목적: 관리자 화면(admin.html)에서 학습 기록을 지울 수 있게 함.
--   - 지금까지는 학생 본인만 기록을 지울 수 있었음 (002의 study_logs_delete_own)
--   - 관리자(정지되지 않은 계정)에게 삭제 권한 추가
--   - 기록을 지우면 연결된 사진 목록(study_log_images), 코칭(study_log_feedback),
--     AI 초안(study_log_ai_drafts)은 on delete cascade로 함께 지워짐
--   - 사진 파일 자체는 관리자 화면이 Storage에서 지움
--     (Storage 삭제 권한은 006의 study_log_images_delete_own에 이미 관리자 포함)
--
-- 실행 방법: Supabase 대시보드 → SQL Editor → 전체 붙여넣기 → Run
-- ============================================================================

drop policy if exists "study_logs_delete_admin" on public.study_logs;
create policy "study_logs_delete_admin" on public.study_logs
  for delete using (
    public.is_admin(auth.uid())
    and public.is_active(auth.uid())
  );

do $$
begin
  if to_regclass('public._migrations_applied') is not null then
    insert into public._migrations_applied (filename)
    values ('023_admin_delete_study_logs.sql')
    on conflict (filename) do nothing;
  end if;
end $$;
