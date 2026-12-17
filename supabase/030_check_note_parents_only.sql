-- ============================================================================
-- 030_check_note_parents_only.sql
--
-- 목적: 숙제 검사의 "한 줄 메모"를 학부모님(과 관리자)만 보게 함. (쎄하 결정 2026-12-17)
--   - 검사 결과(잘했어요/확인했어요/다시 해 봐요)는 지금처럼 아이와 학부모님이 봄
--   - 메모(note)는 아이 계정으로는 읽을 수 없음 (화면뿐 아니라 DB 권한으로 막음)
--   - 메모는 study_log_check_notes 보기(view)로만 읽음: 관리자, 또는 유료 가정의 학부모
--   - 메모 저장 위치는 그대로(study_log_checks.note). AI 초안 함수들도 그대로 동작
--
-- drop 문 없음. 여러 번 실행해도 같은 결과.
-- 되돌리기: grant select on public.study_log_checks to authenticated;
-- ============================================================================

-- 1) 표 전체 읽기 권한을 빼고, 메모를 뺀 칸만 읽게
revoke select on public.study_log_checks from anon, authenticated;
grant select (log_id, status, checked_by, checked_at) on public.study_log_checks to authenticated;

-- 2) 메모 읽기 전용 보기: 관리자, 또는 이 기록 아이의 학부모(유료 가정)만 줄이 보임
create or replace view public.study_log_check_notes
with (security_barrier = true) as
select c.log_id, c.note
from public.study_log_checks c
where public.is_admin(auth.uid())
   or (public.is_parent_of_study_log(c.log_id, auth.uid())
       and public.can_read_log_comment(c.log_id, auth.uid()));

revoke all on public.study_log_check_notes from anon, authenticated;
grant select on public.study_log_check_notes to authenticated;

do $$
begin
  if to_regclass('public._migrations_applied') is not null then
    insert into public._migrations_applied (filename)
    values ('030_check_note_parents_only.sql')
    on conflict (filename) do nothing;
  end if;
end $$;
