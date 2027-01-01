-- 오답 문제만 뽑기: 사진에서 문제 부분의 위치를 저장 (033 다음에 실행)
-- problem_box = {"x":0~1, "y":0~1, "w":0~1, "h":0~1}  (photo_no 사진 안에서의 비율)

create or replace function public.is_valid_problem_box(b jsonb)
returns boolean
language sql
immutable
as $$
  select case
    when b is null then true
    when jsonb_typeof(b) <> 'object' then false
    when jsonb_typeof(b->'x') is distinct from 'number' or jsonb_typeof(b->'y') is distinct from 'number'
      or jsonb_typeof(b->'w') is distinct from 'number' or jsonb_typeof(b->'h') is distinct from 'number' then false
    else (b->>'x')::numeric >= 0 and (b->>'y')::numeric >= 0
      and (b->>'w')::numeric >= 0.03 and (b->>'h')::numeric >= 0.03
      and (b->>'x')::numeric + (b->>'w')::numeric <= 1.001
      and (b->>'y')::numeric + (b->>'h')::numeric <= 1.001
  end;
$$;

alter table public.wrong_analyses add column if not exists problem_box jsonb;
alter table public.wrong_analyses drop constraint if exists wrong_analyses_problem_box_check;
alter table public.wrong_analyses add constraint wrong_analyses_problem_box_check
  check (public.is_valid_problem_box(problem_box));

-- AI 초안에도 문제 위치를 담을 수 있게 (잘못된 값은 버림)
create or replace function public.save_wrong_analyses(p_source_type text, p_source_id uuid, p_items jsonb, p_model text default 'claude')
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare sid uuid; it jsonb; pno integer; saved integer := 0;
begin
  if not public.is_analyst(auth.uid()) then raise exception '분석 계정만 사용할 수 있습니다'; end if;
  if p_source_type = 'log' then select student_id into sid from public.study_logs where id = p_source_id for update;
  elsif p_source_type = 'wrong_note' then select student_id into sid from public.wrong_notes where id = p_source_id for update;
  else raise exception '알 수 없는 자료 종류입니다'; end if;
  if sid is null then raise exception '자료를 찾을 수 없습니다'; end if;
  if not public.has_ai_consent(sid) then raise exception 'AI 분석에 동의하지 않은 학생입니다'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' then raise exception '목록 형식이 아닙니다'; end if;
  if exists (select 1 from public.wrong_analyses where (p_source_type = 'log' and log_id = p_source_id) or (p_source_type = 'wrong_note' and wrong_note_id = p_source_id)) then return 0; end if;
  if jsonb_array_length(p_items) = 0 then
    insert into public.wrong_analyses (student_id, log_id, wrong_note_id, status, model)
    values (sid, case when p_source_type = 'log' then p_source_id end, case when p_source_type = 'wrong_note' then p_source_id end, 'none', p_model);
    return 0;
  end if;
  for it in select value from jsonb_array_elements(p_items) limit 5 loop
    pno := case when (it->>'photo_no') ~ '^([1-9]|10)$' then (it->>'photo_no')::integer end;
    insert into public.wrong_analyses (student_id, log_id, wrong_note_id, photo_no, problem_box, location, problem, mistake, error_type, weakness, learn_guide, retry_steps, check_question, needs_check, model)
    values (sid, case when p_source_type = 'log' then p_source_id end, case when p_source_type = 'wrong_note' then p_source_id end,
      pno,
      case when pno is not null and public.is_valid_problem_box(it->'problem_box') then it->'problem_box' end,
      left(coalesce(it->>'location', ''), 80), left(coalesce(it->>'problem', ''), 500), left(coalesce(it->>'mistake', ''), 800),
      case when it->>'error_type' in ('개념', '계산', '문제 읽기', '풀이 방법') then it->>'error_type' else '기타' end,
      left(coalesce(it->>'weakness', ''), 500), left(coalesce(it->>'learn_guide', ''), 1500), left(coalesce(it->>'retry_steps', ''), 1000),
      left(coalesce(it->>'check_question', ''), 500), coalesce(it->>'needs_check', '') = 'true', p_model);
    saved := saved + 1;
  end loop;
  return saved;
end;
$$;
revoke all on function public.save_wrong_analyses(text, uuid, jsonb, text) from public;
grant execute on function public.save_wrong_analyses(text, uuid, jsonb, text) to authenticated;

do $$
begin
  if to_regclass('public._migrations_applied') is not null then
    insert into public._migrations_applied (filename) values ('034_wrong_problem_box.sql') on conflict (filename) do nothing;
  end if;
end $$;
