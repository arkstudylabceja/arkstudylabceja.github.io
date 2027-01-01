// ARK STUDY LAB - 관리자 화면의 "계정 영구 삭제" 확인 칸
// 필요: supabase-client.js(sb)
//   openDeletePanel(root, { target, children, onDone })
//     target: { id, name, email, role }, children: 학부모일 때 연결된 학생 목록
function openDeletePanel(root, { target, children = [], onDone }) {
  const esc = s => { const d = document.createElement('div'); d.textContent = s || ''; return d.innerHTML; };
  root.innerHTML = `
    <div class="lesson-box" style="border:2px solid var(--red);">
      <h3>⚠️ 계정 영구 삭제</h3>
      <p><strong>${esc(target.name)}</strong> (${esc(target.email)}) 계정과 학습 기록·사진·게시글을 삭제합니다. <strong>되돌릴 수 없어요.</strong></p>
      ${children.length ? `<label style="display:flex;gap:8px;align-items:flex-start;margin:10px 0;"><input type="checkbox" data-d="children" checked style="width:auto;margin-top:3px;"> <span>연결된 자녀 계정 ${children.length}개(${children.map(c => esc(c.name)).join(', ')})도 함께 삭제</span></label>` : ''}
      <div class="form-group"><label>확인을 위해 계정 이름 <b>${esc(target.name)}</b> 을(를) 그대로 입력하세요</label><input type="text" data-d="name" autocomplete="off"></div>
      <div class="msg" data-d="msg"></div>
      <button type="button" class="btn-small" data-d="go" disabled style="color:var(--red);">영구 삭제</button>
      <button type="button" class="btn-small" data-d="cancel">취소</button>
    </div>`;
  const $ = k => root.querySelector(`[data-d="${k}"]`);
  const show = (text, type) => { $('msg').textContent = text; $('msg').className = 'msg show ' + type; };
  const matches = () => $('name').value.trim() === String(target.name).trim();
  $('name').addEventListener('input', () => { $('go').disabled = !matches(); });
  $('cancel').addEventListener('click', () => { root.innerHTML = ''; });
  $('go').addEventListener('click', async () => {
    if (!matches()) return;
    $('go').disabled = true;
    $('cancel').disabled = true;
    $('go').textContent = '삭제 중...';
    const body = { userId: target.id, confirmName: $('name').value.trim() };
    if (children.length) body.includeChildren = $('children').checked;
    const { data, error } = await sb.functions.invoke('delete-account', { body });
    if (error) {
      let text = '삭제하지 못했습니다. 잠시 후 다시 시도해주세요.';
      try { const res = await error.context.json(); if (res && res.error) text = res.error; } catch (e) { /* 기본 문구 사용 */ }
      show(text, 'error');
      $('go').textContent = '영구 삭제';
      $('go').disabled = false;
      $('cancel').disabled = false;
      return;
    }
    root.innerHTML = `
      <div class="lesson-box">
        <h3>삭제를 마쳤어요 (계정 ${data.accounts}개, 사진 ${data.files}개)</h3>
        <p>홈페이지 밖에 남은 자료도 지워 주세요: 노션 상담 기록, 구글폼 응답, 이메일·카카오톡으로 받은 사진, AI 분석용으로 내려받은 사본. 입금·현금영수증 기록은 법에 따라 5년 보관해요.</p>
        <button type="button" class="btn-small" data-d="done">확인</button>
      </div>`;
    root.querySelector('[data-d="done"]').addEventListener('click', () => { if (onDone) onDone(); });
  });
  if (root.scrollIntoView) root.scrollIntoView({ block: 'center' });
}
