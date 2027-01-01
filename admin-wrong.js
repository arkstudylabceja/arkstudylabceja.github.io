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
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin:8px 0;">${ARKWrong.allPhotos(a).map((p, i) => `<button type="button" data-pick="${i}" aria-label="풀이 사진 ${i + 1} 고르기" style="padding:0;border:3px solid #e2e5ee;border-radius:10px;background:none;cursor:pointer;line-height:0;"><img data-wimg="${esc(p.path)}" data-bucket="${p.bucket}" alt="풀이 사진 ${i + 1}" style="width:84px;height:84px;object-fit:cover;border-radius:7px;"></button>`).join('')}</div>
        ${ARKWrong.allPhotos(a).length ? `<div data-f="stage" style="position:relative;max-width:460px;user-select:none;"><img data-f="big" alt="고른 풀이 사진" draggable="false" style="display:block;width:100%;height:auto;border:1px solid #e2e5ee;"><div data-f="rect" style="position:absolute;display:none;border:3px solid #d93025;background:rgba(217,48,37,.08);pointer-events:none;box-sizing:border-box;"></div></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:8px 0;"><button type="button" class="btn-small" data-f="mark">문제 부분 그리기</button><button type="button" class="btn-small" data-f="clear">표시 지우기</button><a data-f="full" href="#" target="_blank" rel="noopener">사진 크게 보기</a></div>
        <p class="muted" style="font-size:13px;margin:0 0 10px;">"문제만 PDF"에 나올 부분이에요. 인쇄된 문제만 네모로 감싸고, 아이의 풀이와 채점 표시는 빼 주세요.</p>` : ''}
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
      const crop = setupCrop(box, a);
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
        Object.assign(changes, crop.value());
        save(changes, `✓ ${esc(nameOf(a.student_id))}의 오답노트로 보냈어요.`);
      });
      $('drop').addEventListener('click', () => {
        if ($('drop').dataset.ok !== '1') { $('drop').dataset.ok = '1'; $('drop').textContent = '한 번 더 누르면 버려요'; return; }
        save({ status: 'discarded' }, '버렸어요.');
      });
    });
    ARKWrong.loadPhotos(root);
  }

  // 사진 위에 네모를 그려 "문제 부분"을 정한다. value() → 저장할 {photo_no, problem_box}
  function setupCrop(box, a) {
    const $ = k => box.querySelector(`[data-f="${k}"]`);
    const list = ARKWrong.allPhotos(a), stage = $('stage');
    let shown = Math.max(0, Math.min(list.length - 1, (a.photo_no || 1) - 1));
    let area = a.problem_box || null, areaPhoto = shown, drawing = false, start = null;
    if (!stage) return { value: () => ({}) };
    const rect = $('rect'), big = $('big');
    const paint = () => {
      const on = area && areaPhoto === shown;
      rect.style.display = on ? 'block' : 'none';
      if (on) Object.assign(rect.style, { left: area.x * 100 + '%', top: area.y * 100 + '%', width: area.w * 100 + '%', height: area.h * 100 + '%' });
    };
    const show = i => {
      shown = i;
      box.querySelectorAll('[data-pick]').forEach(b => { b.style.borderColor = +b.dataset.pick === i ? '#0e1730' : '#e2e5ee'; });
      const p = list[i];
      [big, $('full')].forEach(n => { n.dataset.wimg = p.path; n.dataset.bucket = p.bucket; });
      big.removeAttribute('src');
      ARKWrong.loadPhotos(stage);
      ARKWrong.loadPhotos($('full').parentElement);
      paint();
    };
    const setDrawing = on => {
      drawing = on;
      stage.style.touchAction = on ? 'none' : '';
      stage.style.cursor = on ? 'crosshair' : '';
      $('mark').textContent = on ? '사진 위에서 끌어 주세요' : '문제 부분 그리기';
    };
    const point = e => {
      const r = big.getBoundingClientRect(), clamp = v => Math.min(1, Math.max(0, v));
      return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) };
    };
    const round = v => Math.round(v * 10000) / 10000;
    let before = null;
    stage.addEventListener('pointerdown', e => {
      if (!drawing) return;
      e.preventDefault();
      stage.setPointerCapture?.(e.pointerId);
      before = [area, areaPhoto];
      start = point(e);
    });
    stage.addEventListener('pointermove', e => {
      if (!start) return;
      const p = point(e);
      area = { x: round(Math.min(p.x, start.x)), y: round(Math.min(p.y, start.y)), w: round(Math.abs(p.x - start.x)), h: round(Math.abs(p.y - start.y)) };
      areaPhoto = shown;
      paint();
    });
    const finish = () => {
      if (!start) return;
      start = null;
      if (!area || area.w < 0.03 || area.h < 0.03) [area, areaPhoto] = before;   // 너무 작으면 이전 표시 유지
      else setDrawing(false);
      paint();
    };
    stage.addEventListener('pointerup', finish);
    stage.addEventListener('pointercancel', finish);
    $('mark').addEventListener('click', () => setDrawing(!drawing));
    $('clear').addEventListener('click', () => { area = null; paint(); });
    box.querySelectorAll('[data-pick]').forEach(b => b.addEventListener('click', () => show(+b.dataset.pick)));
    show(shown);
    return { value: () => area ? { problem_box: area, photo_no: areaPhoto + 1 } : { problem_box: null } };
  }

  window.mountWrongReview = mount;
})();
