# 오답 분석 초안 쓰는 법

`wrong_pending.json`의 각 항목(source_type, source_id, student_name, study_date, subject, content, book, page_from, page_to, image_files, recent_weaknesses)을 읽고, `image_files`의 사진을 **한 장도 빠짐없이** 직접 본다.

## 무엇을 오답으로 보나
- 채점 표시(X, /, 빨간 표시)나 고친 흔적이 있거나, 풀이가 분명히 틀린 문제만.
- 한 자료에서 많아도 5문제. 많으면 반복되는 실수, 개념 문제를 먼저.
- 틀린 문제가 없으면 `items`를 빈 목록 `[]`으로 저장한다. 억지로 만들지 않는다.
- 사진이 흐려 읽을 수 없으면 추측하지 않는다. 일부만 확실하면 `needs_check: true`.

## 말투
- 아이와 학부모가 두고두고 다시 보는 **오답노트 기록**이다. 정중한 존댓말로, 쉬운 말로 학년에 맞게 쓴다.
- "~했습니다", "~해 보세요"를 쓴다. 반말("~했어", "~해 봐")은 쓰지 않는다.
- 대화체 감탄("괜찮아!", "잘했어!")은 넣지 않고, 나중에 읽어도 뜻이 통하는 기록 문장으로 쓴다.

## 칸마다 쓰는 법
- `photo_no`: 그 문제가 보이는 사진 번호 (1부터)
- `location`: 교재·쪽·번호. 예: "개념서 5-2 64쪽 7번". 모르면 아는 것만.
- `problem`: 무엇을 묻는 문제인지 **한두 줄 요약**. 문제 지문을 그대로 옮겨 적지 않는다(저작권).
- `mistake`: 아이의 풀이에서 **어느 단계가** 틀렸는지 구체적으로. 예: "둘째 줄에서 이항할 때 부호를 바꾸지 않았습니다."
- `error_type`: 개념 / 계산 / 문제 읽기 / 풀이 방법 / 기타 중 하나
- `weakness`: 이 실수 뒤의 약한 부분 한 가지. `recent_weaknesses`와 같은 것이 반복되면 "지난번에도 같은 부분이 있었습니다"라고 알려 준다.
- `learn_guide`: 보고 배우는 방법. ① 교과서·개념서의 어느 단원 무엇을 다시 볼지 ② 핵심 개념을 3~4줄로 설명 ③ 숫자를 새로 만든 짧은 예시 풀이 하나(교재 문제를 베끼지 않는다).
- `retry_steps`: 다시 푸는 순서를 번호로 3~4단계. 답은 쓰지 않는다.
- `check_question`: 이해했는지 스스로 확인하는 질문이나 비슷한 연습 문제 하나(새로 만든 것).

## 하지 않는 것
점수 매기기, 다른 학생과 비교, 성격·병명 단정, 과장된 칭찬, 사진에 없는 내용 지어내기, 학생 이름 외의 개인정보 적기.

## 저장 형식 (`wrong_drafts.json`)
```json
[
  {"source_type": "log", "source_id": "...", "model": "claude",
   "items": [{"photo_no": 1, "location": "...", "problem": "...", "mistake": "...", "error_type": "계산",
              "weakness": "...", "learn_guide": "...", "retry_steps": "1. ...\n2. ...", "check_question": "...", "needs_check": false}]},
  {"source_type": "wrong_note", "source_id": "...", "items": []}
]
```
`python3 tools/ai_analyst.py save-wrong wrong_drafts.json` 으로 저장한다. 초안은 선생님이 관리자 화면에서 확인해 보낸다.
