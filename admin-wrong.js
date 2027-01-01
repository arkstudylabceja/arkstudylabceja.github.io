// ARK STUDY LAB - 관리자 화면: 오답 분석 초안 확인·수정·보내기
// 필요: supabase-client.js(sb), wrong-analysis.js(ARKWrong)
(function () {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const FIELDS = [['location', '교재·문제', 80, 1], ['problem', '문제 요약', 500, 2], ['mistake', '틀린 부분과 원인', 800, 3],
    ['weakness', '보완할 점', 500, 2], ['learn_guide', '개념 다시 보기', 1500, 7], ['retry_steps', '다시 푸는 순서', 1000, 4], ['check_question', '확인 문제', 500, 2]];
  const TYPES = ['개념', '계산', '문제 읽기', '풀이 방법', '기타'];

  async function mount(root, { nameOf }) {
    root.innerHTML = '<div class="loading" style="padding:24px 0;">불러오는 중...</div>';
    const { data, error } = await sb.from('wrong_analyses')
      .select('*, study_logs(study_date, subject, image_path, study_log_images(image_path, sort_order)), wrong_notes(study_date, location, image_paths)')
      .eq('status', 'draft').order('created_at').limit(50);
    if (error) { root.innerHTML = `<p class="empty-note">오답 분석을 불러오지 못했어요: ${esc(error.message)}</p>`; return; }
    if (!data || !data.length) { root.innerHTML = '<p class="empty-note">확인할 오답 분석 초안이 없어요.</p>'; return; }

    root.innerHTML = data.map(a => {
      const src = a.study_logs || a.wrong_notes || {};
      return `<div class="lesson-box" data-draft="${esc(a.id)}">
        <h3>${esc(nameOf(a.student_id))} · ${esc(src.study_date || '')} ${esc(src.subject || (a.wrong_notes ? '오답노트' : ''))}</h3>
        ${a.needs_check ? '<p style="color:var(--red);font-weight:700;">⚠️ AI가 확실하지 않다고 표시했어요. 사진과 꼭 대조해 주세요.</p>' : ''}
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin:8px 0;">${ARKWrong.photos(a).map((p, i) => `<a data-wimg="${esc(p.path)}" data-bucket="${p.bucket}" href="#" target="_blank" rel="noopener"><img data-wimg="${esc(p.path)}" data-bucket="${p.bucket}" alt="풀이 사진 ${i + 1}" style="width:110px;height:110px;object-fit:cover;border-radius:8px;border:1px solid #e2e5ee;"></a>`).join('')}</div>
        <div class="form-group"><label>오답 유형</label><select data-f="error_type">${TYPES.map(t => `<option ${t === a.error_type ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        ${FIELDS.map(([k, label, max, rows]) => `<div class="form-group"><label>${label}</label>${rows === 1
          ? `<input type="text" data-f="${k}" maxlength="${max}">`
          : `<textarea data-f="${k}" maxlength="${max}" rows="${rows}"></textarea>`}</div>`).join('')}
        <div class="msg" data-f="msg"></div>
        <button type="button" class="btn" data-f="send" style="width:auto;padding:10px 20px;">아이에게 보내기</button>
        <button type="button" class="btn-small" data-f="drop">버리기</button>
      </div>`;
    }).join('');

    data.forEach(a => {
      const box = root.querySelector(`[data-draft="${CSS.escape(a.id)}"]`);
      const $ = k => box.querySelector(`[data-f="${k}"]`);
      FIELDS.forEach(([k]) => { $(k).value = a[k] || ''; });
      const save = async (changes, doneText) => {
        $('send').disabled = $('drop').disabled = true;
        const { data: rows, error: saveError } = await sb.from('wrong_analyses').update(changes).eq('id', a.id).eq('status', 'draft').select('id');
        if (saveError || !rows || !rows.length) {
          $('send').disabled = $('drop').disabled = false;
          $('msg').textContent = '저장하지 못했어요' + (saveError ? ': ' + saveError.message : '. 새로고침해 주세요.');
          $('msg').className = 'msg show error';
          return;
        }
        box.innerHTML = `<p class="empty-note">${doneText}</p>`;
      };
      $('send').addEventListener('click', () => {
        const changes = { status: 'published', error_type: $('error_type').value };
        FIELDS.forEach(([k]) => { changes[k] = $(k).value.trim(); });
        save(changes, `✓ ${esc(nameOf(a.student_id))}의 오답노트로 보냈어요.`);
      });
      $('drop').addEventListener('click', () => {
        if ($('drop').dataset.ok !== '1') { $('drop').dataset.ok = '1'; $('drop').textContent = '한 번 더 누르면 버려요'; return; }
        save({ status: 'discarded' }, '버렸어요.');
      });
    });
    ARKWrong.loadPhotos(root);
  }

  window.mountWrongReview = mount;
})();
